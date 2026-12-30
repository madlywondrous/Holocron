import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const rootDir = process.cwd()
const apiDir = path.join(rootDir, 'app', 'api')
const backupDir = path.join(rootDir, '.api-backup-desktop')
const outDir = path.join(rootDir, 'out')
const desktopDistDir = path.join(rootDir, '.next-desktop')

function restoreApiDir() {
  if (fs.existsSync(backupDir) && !fs.existsSync(apiDir)) {
    fs.renameSync(backupDir, apiDir)
  }
}

function run(cmd, args, extraEnv = {}) {
  const res = spawnSync(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  })
  if (res.status !== 0) {
    throw new Error(`Command failed (${cmd} ${args.join(' ')}) with exit code ${res.status ?? 1}`)
  }
}

process.on('SIGINT', () => {
  restoreApiDir()
  process.exit(130)
})
process.on('SIGTERM', () => {
  restoreApiDir()
  process.exit(143)
})

let moved = false
try {
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true })
  }
  if (fs.existsSync(desktopDistDir)) {
    fs.rmSync(desktopDistDir, { recursive: true, force: true })
  }
  if (fs.existsSync(backupDir)) {
    throw new Error(`Leftover ${backupDir} exists. Please restore app/api manually before retrying.`)
  }
  if (fs.existsSync(apiDir)) {
    fs.renameSync(apiDir, backupDir)
    moved = true
  }

  console.log('[build:dmg] Exporting static frontend to ./out ...')
  run('npx', ['next', 'build'], { NEXT_PUBLIC_DESKTOP_EXPORT: '1' })
  if (fs.existsSync(desktopDistDir)) {
    fs.renameSync(desktopDistDir, outDir)
  }
} finally {
  if (moved) {
    restoreApiDir()
  }
}

console.log('[build:dmg] Building macOS .app and .dmg with Tauri v2 ...')
run('npx', ['tauri', 'build', '--bundles', 'dmg'])
console.log('[build:dmg] Done! Check src-tauri/target/release/bundle/dmg/')
