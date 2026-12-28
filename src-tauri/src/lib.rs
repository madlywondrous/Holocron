use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

struct BackendProcess(Mutex<Option<Child>>);

fn is_backend_running(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().unwrap(),
        Duration::from_millis(200),
    )
    .is_ok()
}

fn find_python() -> String {
    for candidate in ["/opt/homebrew/bin/python3.12", "python3", "python"] {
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

fn locate_backend_entry() -> Option<PathBuf> {
    let cwd = std::env::current_dir().ok()?;
    let direct = cwd.join("backend").join("main.py");
    if direct.exists() {
        return Some(direct);
    }
    let parent = cwd.parent()?.join("backend").join("main.py");
    if parent.exists() {
        return Some(parent);
    }
    None
}

fn spawn_backend_if_needed() -> Option<Child> {
    let port: u16 = std::env::var("HOLOCRON_BACKEND_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8000);

    if is_backend_running(port) {
        return None;
    }

    let entry = locate_backend_entry()?;
    let workdir = entry.parent()?.parent()?.to_path_buf();
    let python = find_python();

    Command::new(python)
        .arg(entry)
        .current_dir(workdir)
        .env("HOLOCRON_BACKEND_PORT", port.to_string())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()
}

fn stop_backend(state: &BackendProcess) {
    if let Ok(mut guard) = state.0.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(BackendProcess(Mutex::new(None)))
        .setup(|app| {
            if let Some(child) = spawn_backend_if_needed() {
                if let Ok(mut guard) = app.state::<BackendProcess>().0.lock() {
                    *guard = Some(child);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let state = window.state::<BackendProcess>();
                stop_backend(&state);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Holocron desktop app");
}
