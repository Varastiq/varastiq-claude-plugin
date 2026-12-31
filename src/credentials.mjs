// Credential storage for the runner. Only this module reads or writes tokens, and the
// runner never prints them. Files live in a private per-user directory:
//   ~/.varastiq/claude-plugin/credentials.json   access + refresh token (rotating)
//   ~/.varastiq/claude-plugin/pending.json       in-flight pairing (id + verifier)
// Permissions: 0700 dir / 0600 files on POSIX; on Windows inherited ACLs are removed and
// only the current user's SID is granted. Writes are atomic (temp file + rename).
//
// The plugin's guard hook blocks the model from reading this directory or calling the
// API directly, but that is a guardrail, not a boundary: the real protections are
// server-side (1h read-only tokens, refresh rotation with reuse revocation, instant
// revoke in the portal, per-call audit).
import { mkdir, lstat, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

export const CREDENTIAL_DIR_MARKER = '.varastiq/claude-plugin'
export const homeDir = (env = process.env) => env.VARASTIQ_CLAUDE_HOME || join(homedir(), '.varastiq', 'claude-plugin')
export const paths = (env = process.env) => {
  const dir = homeDir(env)
  return { dir, credentials: join(dir, 'credentials.json'), pending: join(dir, 'pending.json') }
}

// Absolute System32 paths: under Git Bash (how Claude Code runs Bash on Windows) a bare
// `whoami` resolves to GNU coreutils, which rejects the Windows flags.
const system32 = exe => join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', exe)
let windowsSid
function restrictToCurrentUser(file) {
  if (process.platform !== 'win32') return
  windowsSid ??= /S-1-\d+(?:-\d+)+/.exec(execFileSync(system32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }))?.[0]
  if (!windowsSid) throw Error('Could not determine the current Windows user to protect the credential file.')
  execFileSync(system32('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${windowsSid}:F`], { stdio: 'ignore', windowsHide: true })
}

async function ensureDir(dir) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if ((await lstat(dir)).isSymbolicLink()) throw Error(`Refusing to use ${dir}: it is a symbolic link.`)
}

/** Atomically replace `file` with JSON `value`, private to the current user. */
export async function writePrivate(file, value) {
  await ensureDir(dirname(file))
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  const handle = await open(tmp, 'wx', 0o600)
  try {
    try {
      restrictToCurrentUser(tmp) // lock down BEFORE any secret is written
      await handle.writeFile(JSON.stringify(value) + '\n')
    } finally { await handle.close() }
    await rename(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

export async function readPrivate(file) {
  try {
    const info = await stat(file)
    if (process.platform !== 'win32' && (info.mode & 0o077)) throw Error(`${file} is readable by other users. Run \`varastiq logout\` and log in again.`)
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

export const removePrivate = file => rm(file, { force: true })
