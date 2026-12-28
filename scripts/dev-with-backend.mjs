#!/usr/bin/env node
/**
 * scripts/dev-with-backend.mjs
 *
 * Launches the Holocron Python Backend (`backend/main.py` on port 8000)
 * alongside the Next.js development server (`next dev`), and forwards signals
 * cleanly on shutdown.
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')

function resolvePythonBin() {
  const candidates = [
    path.join(rootDir, '.venv', 'bin', 'python3'),
    path.join(rootDir, 'venv', 'bin', 'python3'),
    '/opt/homebrew/bin/python3.12',
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    'python3',
  ]

  for (const bin of candidates) {
    if (bin.startsWith('/') && !existsSync(bin)) continue
    const check = spawnSync(bin, ['--version'], { stdio: 'ignore' })
    if (check.status === 0) {
      return bin
    }
  }
  return null
}

const pythonBin = resolvePythonBin()
const backendPort = process.env.HOLOCRON_BACKEND_PORT || '8000'
let pyProc = null

if (pythonBin) {
  console.log(`[holocron] Starting Python backend with ${pythonBin} on port ${backendPort}...`)
  pyProc = spawn(pythonBin, [path.join(rootDir, 'backend', 'main.py')], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      HOLOCRON_BACKEND_PORT: backendPort,
      PYTHONUNBUFFERED: '1',
    },
  })

  pyProc.on('error', (err) => {
    console.warn(`[holocron] Python backend failed to start (${err.message}); continuing in Next.js standalone mode.`)
  })
} else {
  console.warn('[holocron] Python 3 not found; continuing in Next.js standalone mode.')
}

const nextBin = path.join(rootDir, 'node_modules', '.bin', 'next')
const nextArgs = ['dev', ...process.argv.slice(2)]

const nextProc = spawn(nextBin, nextArgs, {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PYTHON_BACKEND_URL: process.env.PYTHON_BACKEND_URL || `http://127.0.0.1:${backendPort}`,
  },
})

function shutdown(signal) {
  if (pyProc && !pyProc.killed) {
    pyProc.kill(signal || 'SIGTERM')
  }
  if (nextProc && !nextProc.killed) {
    nextProc.kill(signal || 'SIGTERM')
  }
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('exit', () => shutdown('SIGTERM'))

nextProc.on('exit', (code) => {
  shutdown('SIGTERM')
  process.exit(code ?? 0)
})
