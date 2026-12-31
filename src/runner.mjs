// varastiq — the single credentialed runner for the Varastiq Claude plugin.
//
// Claude skills FILL a command against the Varastiq Insights contract; this runner
// validates it locally, attaches the member's scoped credential, submits it to the API
// (which re-validates, authorizes and logs it) and prints the JSON envelope. The model
// never holds a credential or a connection. Every output is JSON on stdout.
//
//   varastiq login [--api <origin>] [--name <client name>]   start pairing; prints URL + code
//   varastiq login --wait [--timeout <s>]                     finish pairing after approval
//   varastiq status                                            connection + contract check
//   varastiq ops | describe <op>                               the contract
//   varastiq run '<json>' | run -   (JSON on stdin)            submit one command
//   varastiq logout                                            revoke + delete local credential
//
// Exit codes: 0 ok · 1 command returned ok:false · 2 usage/contract error · 3 not connected.
import { createHash, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { open, rm, stat } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { Command, CONTRACT_HASH, CONTRACT_VERSION, OPERATIONS, OPS, contractDocument } from './contract.mjs'
import { paths, readPrivate, removePrivate, writePrivate } from './credentials.mjs'
import { z } from 'zod'

export const RUNNER_VERSION = '1.1.0'
const DEFAULT_API = 'https://api.varastiq.com'
const PREFIX = '/claude/v1'
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]']
const sleep = ms => new Promise(r => setTimeout(r, ms))

class RunnerError extends Error {
  constructor(code, message, exitCode = 2, extra = {}) { super(message); this.code = code; this.exitCode = exitCode; Object.assign(this, extra) }
}

export function apiOrigin(value) {
  let url
  try { url = new URL(value) } catch { throw new RunnerError('INVALID_API', 'The API origin must be a URL like https://api.varastiq.com.') }
  const loopback = url.protocol === 'http:' && LOOPBACK.includes(url.hostname)
  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new RunnerError('INVALID_API', 'The API origin must be HTTPS (or http on localhost for development), with no path.')
  }
  return url.origin
}

async function http(origin, route, { method = 'POST', body, token } = {}) {
  let response
  try {
    response = await fetch(origin + PREFIX + '/' + route, {
      method, redirect: 'error', signal: AbortSignal.timeout(60_000),
      headers: { accept: 'application/json', 'user-agent': `varastiq-claude-plugin/${RUNNER_VERSION}`, ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new RunnerError('NETWORK', `Could not reach Varastiq at ${origin}. Check the network and try again.`, 1)
  }
  let data = null
  try { data = await response.json() } catch { /* non-JSON */ }
  return { status: response.status, data, contractHeader: response.headers.get('x-varastiq-contract') }
}

// ---- lock: one refresh at a time (parallel refreshes would trip reuse detection) ----
async function withLock(file, fn) {
  const lock = file + '.lock'
  const deadline = Date.now() + 15_000
  for (;;) {
    try { const h = await open(lock, 'wx', 0o600); await h.close(); break } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try { if (Date.now() - (await stat(lock)).mtimeMs > 30_000) { await rm(lock, { force: true }); continue } } catch { continue }
      if (Date.now() > deadline) throw new RunnerError('LOCKED', 'Another Varastiq command is refreshing the connection. Try again.', 1)
      await sleep(100 + Math.random() * 150)
    }
  }
  try { return await fn() } finally { await rm(lock, { force: true }) }
}

async function accessToken(p, { force = false } = {}) {
  const creds = await readPrivate(p.credentials)
  if (!creds) throw new RunnerError('UNAUTHENTICATED', 'Not connected to Varastiq. Run `varastiq login`.', 3)
  if (!force && Date.parse(creds.expiresAt) - Date.now() > 60_000) return creds
  return withLock(p.credentials, async () => {
    const current = await readPrivate(p.credentials) // another process may have refreshed
    if (!current) throw new RunnerError('UNAUTHENTICATED', 'Not connected to Varastiq. Run `varastiq login`.', 3)
    if (current.accessToken !== creds.accessToken || (!force && Date.parse(current.expiresAt) - Date.now() > 60_000)) return current
    const r = await http(current.apiOrigin, 'refresh', { body: { refreshToken: current.refreshToken } })
    if (r.status !== 200 || !r.data?.accessToken) {
      await removePrivate(p.credentials)
      throw new RunnerError('UNAUTHENTICATED', `${r.data?.error?.message ?? 'The Varastiq connection ended.'} Run \`varastiq login\` to reconnect.`, 3)
    }
    const next = { ...current, accessToken: r.data.accessToken, refreshToken: r.data.refreshToken, expiresAt: r.data.expiresAt, grantExpiresAt: r.data.grantExpiresAt }
    await writePrivate(p.credentials, next)
    return next
  })
}

function contractWarning(header) {
  if (!header) return undefined
  const [, hash] = header.split('+')
  return hash && hash !== CONTRACT_HASH ? `This plugin uses contract ${CONTRACT_VERSION} (${CONTRACT_HASH}) but Varastiq serves ${header}. Update the Varastiq plugin.` : undefined
}

// ---- commands ----------------------------------------------------------------------
async function login(args, p) {
  if (args.wait) return loginWait(args, p)
  const existing = await readPrivate(p.credentials)
  if (existing && !args.force) {
    return { status: 'already_connected', apiOrigin: existing.apiOrigin, grantExpiresAt: existing.grantExpiresAt, note: 'Already connected. Use `varastiq logout` first, or `login --force` to start a new connection.' }
  }
  const origin = apiOrigin(args.api ?? process.env.VARASTIQ_API_ORIGIN ?? DEFAULT_API)
  const name = (args.name ?? `Claude on ${hostname()}`).slice(0, 80)
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const r = await http(origin, 'pair', { body: { clientName: name, challenge } })
  if (r.status !== 200 || !r.data?.userCode) throw new RunnerError(r.data?.error?.code ?? 'PAIRING_FAILED', r.data?.error?.message ?? 'Varastiq could not start a connection.', 1)
  const approval = new URL(r.data.verificationUrl)
  if (approval.protocol !== 'https:' && !LOOPBACK.includes(approval.hostname)) throw new RunnerError('PAIRING_FAILED', 'Varastiq returned an unexpected approval address.', 1)
  await writePrivate(p.pending, { apiOrigin: origin, id: r.data.id, verifier, userCode: r.data.userCode, expiresAt: r.data.expiresAt, interval: r.data.interval })
  return {
    status: 'awaiting_approval',
    verificationUrl: r.data.verificationUrl,
    userCode: r.data.userCode,
    expiresAt: r.data.expiresAt,
    instructions: `Open ${r.data.verificationUrl}, sign in to Varastiq, enter the code ${r.data.userCode}, choose locations and approve. Then run \`varastiq login --wait\`.`,
  }
}

async function loginWait(args, p) {
  const pending = await readPrivate(p.pending)
  if (!pending) throw new RunnerError('NO_PENDING_LOGIN', 'No connection is waiting for approval. Run `varastiq login` first.', 2)
  const deadline = Math.min(Date.now() + Number(args.timeout ?? 180) * 1000, Date.parse(pending.expiresAt) + 5_000)
  while (Date.now() < deadline) {
    const r = await http(pending.apiOrigin, 'redeem', { body: { id: pending.id, verifier: pending.verifier } })
    const status = r.data?.status
    if (r.status === 200 && status === 'active') {
      const creds = { apiOrigin: pending.apiOrigin, accessToken: r.data.accessToken, refreshToken: r.data.refreshToken, expiresAt: r.data.expiresAt, grantExpiresAt: r.data.grantExpiresAt, connectedAt: new Date().toISOString() }
      await writePrivate(p.credentials, creds)
      await removePrivate(p.pending)
      const locations = await submit({ op: 'listLocations' }, p).catch(() => null)
      return { status: 'connected', apiOrigin: creds.apiOrigin, grantExpiresAt: creds.grantExpiresAt, locations: locations?.result?.locations ?? [] }
    }
    if (r.status === 200 && (status === 'denied' || status === 'expired')) {
      await removePrivate(p.pending)
      return { status, note: status === 'denied' ? 'The connection was declined in Varastiq.' : 'The code expired. Run `varastiq login` again.' }
    }
    if (r.status !== 200 || status !== 'pending') {
      await removePrivate(p.pending)
      throw new RunnerError(r.data?.error?.code ?? 'PAIRING_FAILED', r.data?.error?.message ?? 'The connection request is no longer valid. Run `varastiq login` again.', 1)
    }
    await sleep(Math.max(1, Number(pending.interval) || 3) * 1000)
  }
  return { status: 'still_waiting', userCode: pending.userCode, note: 'Not approved yet. Approve in Varastiq, then run `varastiq login --wait` again.' }
}

async function submit(command, p) {
  let creds = await accessToken(p)
  let r = await http(creds.apiOrigin, 'run', { body: command, token: creds.accessToken })
  if (r.status === 401) { // revoked access token mid-life, or clock skew: one forced refresh
    creds = await accessToken(p, { force: true })
    r = await http(creds.apiOrigin, 'run', { body: command, token: creds.accessToken })
  }
  if (r.status === 401) { await removePrivate(p.credentials); throw new RunnerError('UNAUTHENTICATED', 'The Varastiq connection ended. Run `varastiq login` to reconnect.', 3) }
  if (r.status !== 200 || !r.data || typeof r.data.ok !== 'boolean') throw new RunnerError(r.data?.error?.code ?? 'UNAVAILABLE', r.data?.error?.message ?? `Varastiq returned HTTP ${r.status}.`, 1)
  const warning = contractWarning(r.contractHeader)
  return warning ? { ...r.data, warning } : r.data
}

async function run(positional, p) {
  const text = positional[0] === '-' || positional.length === 0 ? await readStdin() : positional.join(' ')
  let raw
  try { raw = JSON.parse(text) } catch { throw new RunnerError('INVALID_COMMAND', 'The command must be one JSON object, e.g. {"op":"listLocations"}.') }
  const parsed = Command.safeParse(raw)
  if (!parsed.success) {
    throw new RunnerError('INVALID_COMMAND', 'The command does not match the Varastiq contract. Run `varastiq describe <op>` for its parameters.', 2, {
      issues: parsed.error.issues.slice(0, 10).map(i => ({ path: i.path.join('.') || '(root)', message: i.message })),
      ops: OPS,
    })
  }
  return submit(parsed.data, p)
}

async function status(p) {
  const creds = await readPrivate(p.credentials)
  const pending = await readPrivate(p.pending)
  const out = { runner: RUNNER_VERSION, contract: { version: CONTRACT_VERSION, hash: CONTRACT_HASH }, connected: !!creds }
  if (pending) out.pendingLogin = { userCode: pending.userCode, expiresAt: pending.expiresAt }
  if (!creds) return { ...out, note: 'Not connected. Run `varastiq login`.' }
  out.apiOrigin = creds.apiOrigin
  out.grantExpiresAt = creds.grantExpiresAt
  const r = await http(creds.apiOrigin, 'contract', { method: 'GET' }).catch(() => null)
  if (r?.status === 200) {
    out.server = { version: r.data.version, hash: r.data.hash, compatible: r.data.hash === CONTRACT_HASH }
    if (!out.server.compatible) out.warning = 'The plugin and Varastiq use different contract versions. Update the Varastiq plugin.'
  }
  return out
}

async function logout(p) {
  const creds = await readPrivate(p.credentials)
  if (creds) {
    for (const token of [creds.refreshToken, creds.accessToken]) await http(creds.apiOrigin, 'revoke', { body: { token } }).catch(() => null)
  }
  await removePrivate(p.credentials)
  await removePrivate(p.pending)
  return { status: 'logged_out', note: creds ? 'The connection was revoked and removed from this computer.' : 'No connection was stored on this computer.' }
}

function describe(op) {
  if (!OPERATIONS[op]) throw new RunnerError('UNKNOWN_OP', `Unknown operation "${op}".`, 2, { ops: OPS })
  const o = OPERATIONS[op]
  return { op, tier: o.tier, title: o.title, summary: o.summary, input: z.toJSONSchema(o.input, { io: 'input' }), output: z.toJSONSchema(o.output) }
}

async function readStdin() {
  const chunks = []
  for await (const c of process.stdin) chunks.push(c)
  return Buffer.concat(chunks).toString('utf8')
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { values: args, positionals } = parseArgs({
    args: argv, allowPositionals: true, strict: true,
    options: { api: { type: 'string' }, name: { type: 'string' }, wait: { type: 'boolean' }, force: { type: 'boolean' }, timeout: { type: 'string' } },
  })
  const [cmd, ...rest] = positionals
  const p = paths(env)
  switch (cmd) {
    case 'login': return login(args, p)
    case 'status': return status(p)
    case 'logout': return logout(p)
    case 'ops': return { contract: { name: contractDocument().name, version: CONTRACT_VERSION, hash: CONTRACT_HASH }, operations: OPS.map(op => ({ op, tier: OPERATIONS[op].tier, title: OPERATIONS[op].title, summary: OPERATIONS[op].summary })) }
    case 'describe': return describe(rest[0])
    case 'run': return run(rest, p)
    default: throw new RunnerError('USAGE', 'Usage: varastiq login [--wait] | status | ops | describe <op> | run <json> | run - | logout')
  }
}

export async function cli() {
  try {
    const out = await main()
    process.stdout.write(JSON.stringify(out, null, 2) + '\n')
    process.exitCode = out && out.ok === false ? 1 : 0
  } catch (error) {
    const known = error instanceof RunnerError
    const { code = 'ERROR', exitCode = 2, message, issues, ops } = known ? error : { message: error?.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? error.message : 'Unexpected runner error. Set VARASTIQ_DEBUG=1 for details.' }
    // Details only on request: unexpected errors can quote paths or values.
    const detail = !known && process.env.VARASTIQ_DEBUG === '1' ? { detail: String(error?.stack ?? error) } : {}
    process.stdout.write(JSON.stringify({ ok: false, error: { code, message, ...(issues ? { issues } : {}), ...(ops ? { ops } : {}), ...detail } }, null, 2) + '\n')
    process.exitCode = known ? exitCode : 2
  }
}
