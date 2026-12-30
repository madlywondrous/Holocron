use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager};

struct BackendProcess(Mutex<Option<Child>>);
struct DictationProcess(Mutex<Option<Child>>);
struct BackendToken(String);

fn generate_session_token() -> String {
    let mut buf = [0u8; 32];
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        use std::io::Read;
        if f.read_exact(&mut buf).is_ok() {
            return buf.iter().map(|b| format!("{b:02x}")).collect();
        }
    }
    // Fallback entropy if /dev/urandom is unavailable
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{nanos:x}{:x}", std::process::id())
}

fn is_backend_running(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().unwrap(),
        Duration::from_millis(200),
    )
    .is_ok()
}

fn find_python() -> String {
    for candidate in [
        "/opt/homebrew/bin/python3.12",
        "/opt/homebrew/bin/python3",
        "/usr/local/bin/python3",
        "python3",
        "python",
    ] {
        if Command::new(candidate)
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok()
        {
            return candidate.to_string();
        }
    }
    "python3".to_string()
}

fn locate_backend_entry(app: &AppHandle) -> Option<(PathBuf, PathBuf)> {
    // 1. Bundled .app / .dmg resource directory
    if let Ok(resource_dir) = app.path().resource_dir() {
        let bundled = resource_dir.join("_up_").join("backend").join("main.py");
        if bundled.exists() {
            let workdir = bundled.parent()?.parent()?.to_path_buf();
            return Some((bundled, workdir));
        }
        let bundled_flat = resource_dir.join("backend").join("main.py");
        if bundled_flat.exists() {
            let workdir = resource_dir.clone();
            return Some((bundled_flat, workdir));
        }
    }

    // 2. Local development workspace
    let cwd = std::env::current_dir().ok()?;
    let direct = cwd.join("backend").join("main.py");
    if direct.exists() {
        return Some((direct, cwd));
    }
    let parent = cwd.parent()?.join("backend").join("main.py");
    if parent.exists() {
        let workdir = parent.parent()?.parent()?.to_path_buf();
        return Some((parent, workdir));
    }
    None
}

fn locate_dictation_binary(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(resource_dir) = app.path().resource_dir() {
        let bundled = resource_dir.join("bin").join("holocron-dictation");
        if bundled.exists() {
            return Some(bundled);
        }
        let flat = resource_dir.join("holocron-dictation");
        if flat.exists() {
            return Some(flat);
        }
    }

    let cwd = std::env::current_dir().ok()?;
    let dev_path = cwd.join("src-tauri").join("bin").join("holocron-dictation");
    if dev_path.exists() {
        return Some(dev_path);
    }
    let direct = cwd.join("bin").join("holocron-dictation");
    if direct.exists() {
        return Some(direct);
    }
    None
}

fn spawn_backend_if_needed(app: &AppHandle, token: &str) -> Option<Child> {
    let port: u16 = std::env::var("HOLOCRON_BACKEND_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8000);

    if is_backend_running(port) {
        return None;
    }

    let (entry, workdir) = locate_backend_entry(app)?;
    let python = find_python();

    let mut cmd = Command::new(python);
    cmd.arg(&entry)
        .current_dir(&workdir)
        .env("HOLOCRON_BACKEND_PORT", port.to_string())
        .env("HOLOCRON_BACKEND_TOKEN", token)
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    // Store SQLite data in ~/Library/Application Support/dev.holocron.desktop when bundled
    // (one-time migration from legacy dev.holocron.app directory if present)
    if let Ok(data_dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&data_dir);
        if let Some(parent) = data_dir.parent() {
            let legacy_dir = parent.join("dev.holocron.app");
            let new_has_db = std::fs::read_dir(&data_dir)
                .map(|entries| {
                    entries
                        .flatten()
                        .any(|e| e.path().extension().and_then(|s| s.to_str()) == Some("db"))
                })
                .unwrap_or(false);
            if !new_has_db && legacy_dir.is_dir() && legacy_dir != data_dir {
                if let Ok(entries) = std::fs::read_dir(&legacy_dir) {
                    for entry in entries.flatten() {
                        let src = entry.path();
                        if src.is_file() {
                            let dst = data_dir.join(entry.file_name());
                            if !dst.exists() {
                                let _ = std::fs::copy(&src, &dst);
                            }
                        }
                    }
                }
            }
        }
        cmd.env("HOLOCRON_DATA_DIR", data_dir);
    }

    cmd.spawn().ok()
}

fn stop_child(state: &Mutex<Option<Child>>) {
    if let Ok(mut guard) = state.lock() {
        if let Some(mut child) = guard.take() {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(b"stop\n");
                let _ = stdin.flush();
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[tauri::command]
fn start_dictation(app: AppHandle) -> Result<(), String> {
    let state = app.state::<DictationProcess>();
    // Stop any previous session cleanly
    stop_child(&state.0);

    let bin = locate_dictation_binary(&app)
        .ok_or_else(|| "Native macOS dictation binary not found.".to_string())?;

    let mut child = Command::new(bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to start macOS dictation: {e}"))?;

    let stdout = child.stdout.take();
    if let Ok(mut guard) = state.0.lock() {
        *guard = Some(child);
    }

    if let Some(out) = stdout {
        let app_handle = app.clone();
        thread::spawn(move || {
            let reader = BufReader::new(out);
            for line in reader.lines().map_while(Result::ok) {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
                    let _ = app_handle.emit("dictation-event", value);
                }
            }
            let _ = app_handle.emit(
                "dictation-event",
                serde_json::json!({ "type": "ended" }),
            );
        });
    }

    Ok(())
}

#[tauri::command]
fn stop_dictation(app: AppHandle) -> Result<(), String> {
    let state = app.state::<DictationProcess>();
    if let Ok(mut guard) = state.0.lock() {
        if let Some(child) = guard.as_mut() {
            if let Some(stdin) = child.stdin.as_mut() {
                let _ = stdin.write_all(b"stop\n");
                let _ = stdin.flush();
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn show_main_window(window: tauri::Window) {
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
fn get_backend_token(state: tauri::State<'_, BackendToken>) -> String {
    state.0.clone()
}

const KEYCHAIN_SERVICE: &str = "dev.holocron.desktop";

fn validate_keychain_account(account: &str) -> Result<(), String> {
    if account.is_empty() || account.len() > 128 {
        return Err("Invalid keychain account identifier.".to_string());
    }
    if !account
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("Invalid characters in keychain account identifier.".to_string());
    }
    Ok(())
}

#[tauri::command]
fn keychain_set(account: String, secret: String) -> Result<(), String> {
    validate_keychain_account(&account)?;
    if secret.contains('\n') || secret.contains('\r') || secret.contains('\0') {
        return Err("Secret contains invalid control characters.".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let mut child = Command::new("/usr/bin/security")
            .arg("-i")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to invoke macOS security tool: {e}"))?;

        if let Some(mut stdin) = child.stdin.take() {
            // Secret is base64-encoded by the frontend, so it contains only safe ASCII chars.
            let line = format!(
                "add-generic-password -U -s {KEYCHAIN_SERVICE} -a {account} -w {secret}\n"
            );
            stdin
                .write_all(line.as_bytes())
                .map_err(|e| format!("Failed to write to security stdin: {e}"))?;
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Failed to wait for security tool: {e}"))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Keychain write failed: {}", err.trim()));
        }
        return Ok(());
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (account, secret);
        Err("Keychain storage is only available on macOS.".to_string())
    }
}

#[tauri::command]
fn keychain_get(account: String) -> Result<Option<String>, String> {
    validate_keychain_account(&account)?;

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .args([
                "find-generic-password",
                "-s",
                KEYCHAIN_SERVICE,
                "-a",
                &account,
                "-w",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output()
            .map_err(|e| format!("Failed to invoke macOS security tool: {e}"))?;

        if !output.status.success() {
            return Ok(None);
        }
        let val = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if val.is_empty() {
            return Ok(None);
        }
        return Ok(Some(val));
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = account;
        Ok(None)
    }
}

#[tauri::command]
fn keychain_delete(account: String) -> Result<(), String> {
    validate_keychain_account(&account)?;

    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("/usr/bin/security")
            .args([
                "delete-generic-password",
                "-s",
                KEYCHAIN_SERVICE,
                "-a",
                &account,
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        return Ok(());
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = account;
        Ok(())
    }
}

fn cleanup_all_children(app: &AppHandle) {
    let backend = app.state::<BackendProcess>();
    stop_child(&backend.0);
    let dictation = app.state::<DictationProcess>();
    stop_child(&dictation.0);
}

fn build_app_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let about = MenuItemBuilder::with_id("about", "About Holocron").build(app)?;
    let settings = MenuItemBuilder::with_id("settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;

    let app_menu = SubmenuBuilder::new(app, "Holocron")
        .item(&about)
        .separator()
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let new_chat = MenuItemBuilder::with_id("new_chat", "New Chat")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    let search_chats = MenuItemBuilder::with_id("search_chats", "Search Chats…")
        .accelerator("CmdOrCtrl+K")
        .build(app)?;
    let sessions = MenuItemBuilder::with_id("sessions", "Sessions…")
        .accelerator("CmdOrCtrl+/")
        .build(app)?;
    let export_chat =
        MenuItemBuilder::with_id("export_chat", "Export Chat as Markdown…").build(app)?;

    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&new_chat)
        .separator()
        .item(&search_chats)
        .item(&sessions)
        .separator()
        .item(&export_chat)
        .separator()
        .close_window()
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let toggle_sidebar = MenuItemBuilder::with_id("toggle_sidebar", "Toggle Sidebar")
        .accelerator("CmdOrCtrl+B")
        .build(app)?;
    let go_back = MenuItemBuilder::with_id("go_back", "Back")
        .accelerator("CmdOrCtrl+[")
        .build(app)?;
    let go_forward = MenuItemBuilder::with_id("go_forward", "Forward")
        .accelerator("CmdOrCtrl+]")
        .build(app)?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&toggle_sidebar)
        .separator()
        .item(&go_back)
        .item(&go_forward)
        .separator()
        .fullscreen()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    let shortcuts = MenuItemBuilder::with_id("shortcuts", "Keyboard Shortcuts").build(app)?;
    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&shortcuts)
        .build()?;

    MenuBuilder::new(app)
        .items(&[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ])
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let backend_token = generate_session_token();
    let app = tauri::Builder::default()
        .manage(BackendProcess(Mutex::new(None)))
        .manage(DictationProcess(Mutex::new(None)))
        .manage(BackendToken(backend_token.clone()))
        .invoke_handler(tauri::generate_handler![
            start_dictation,
            stop_dictation,
            show_main_window,
            get_backend_token,
            keychain_set,
            keychain_get,
            keychain_delete
        ])
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            let _ = app.emit("menu-action", id);
        })
        .setup(move |app| {
            if let Ok(menu) = build_app_menu(app.handle()) {
                let _ = app.set_menu(menu);
            }
            if let Some(child) = spawn_backend_if_needed(app.handle(), &backend_token) {
                if let Ok(mut guard) = app.state::<BackendProcess>().0.lock() {
                    *guard = Some(child);
                }
            }
            // Safety net: always reveal the window even if frontend takes longer than expected
            let app_handle = app.handle().clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(600));
                if let Some(win) = app_handle.get_webview_window("main") {
                    if !win.is_visible().unwrap_or(false) {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed = event {
                cleanup_all_children(window.app_handle());
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    window.app_handle().exit(0);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Holocron desktop app");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. } = event {
            cleanup_all_children(app_handle);
        }
    });
}
