// Runner behaviour against a scripted fake of the Varastiq plugin API.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTRACT_HASH, CONTRACT_VERSION } from '../src/contract.mjs'

const RUNNER = fileURLToPath(new URL('../plugins/varastiq/scripts/varastiq.mjs', import.meta.url))

function fakeApi(t, { contractHash = CONTRACT_HASH, accessLifetimeMs = 3_600_000, redeemStatuses = ['pending', 'active'] } = {}) {
  const calls = []
  let n = 0, live = new Set(), refreshable = new Set(), redeems = [...redeemStatuses]
  const token = kind => `${kind === 'a' ? 'vca1_' : 'vcr1_'}${String(++n).padStart(43, 'x')}`
  const issue = (lifetimeMs = 3_600_000) => {
    const accessToken = token('a'), refreshToken = token('r')
    live.add(accessToken); refreshable.add(refreshToken)
    return { accessToken, refreshToken, tokenType: 'Bearer', expiresAt: new Date(Date.now() + lifetimeMs).toISOString(), grantExpiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString() }
  }
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    const data = body ? JSON.parse(body) : null
    const route = req.url.replace('/claude/v1/', '')
    calls.push({ route, data, auth: req.headers.authorization ?? null })
    const send = (status, value, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(value)) }
    if (route === 'contract') return send(200, { version: CONTRACT_VERSION, hash: contractHash })
    if (route === 'pair') return send(200, { id: '00000000-0000-4000-8000-000000000001', userCode: 'BCDF-GHJK', verificationUrl: 'https://portal.varastiq.com/connect/claude', expiresAt: new Date(Date.now() + 600_000).toISOString(), interval: 1 })
    if (route === 'redeem') {
      const status = redeems.shift() ?? 'pending'
      return send(200, status === 'active' ? { status, ...issue(accessLifetimeMs) } : { status })
    }
    if (route === 'refresh') {
      await new Promise(r => setTimeout(r, 150)) // widen the race window
      if (!refreshable.delete(data.refreshToken)) return send(401, { ok: false, error: { code: 'INVALID_GRANT', message: 'Refresh token reuse detected; the connection was revoked.' } })
      return send(200, issue())
    }
    if (route === 'revoke') { live.delete(data.token); refreshable.delete(data.token); return send(200, { ok: true }) }
    if (route === 'run') {
      const bearer = (req.headers.authorization ?? '').slice(7)
      if (!live.has(bearer)) return send(401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'No valid Varastiq connection.' } })
      return send(200, { ok: true, op: data.op, contractVersion: CONTRACT_VERSION, result: { locations: [{ locationId: 'l1', name: 'Downtown' }] } }, { 'x-varastiq-contract': `${CONTRACT_VERSION}+${contractHash}` })
    }
    send(404, { error: 'not_found' })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    t.after(() => new Promise(r => { server.closeAllConnections(); server.close(r) }))
    resolve({ origin: `http://127.0.0.1:${server.address().port}`, calls, revokeAll: () => { live.clear(); refreshable.clear() } })
  }))
}

async function home(t) {
  const dir = await mkdtemp(join(tmpdir(), 'vq-runner-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function runner(dir, args, input) {
  return new Promise(resolve => {
    const child = execFile(process.execPath, [RUNNER, ...args], { env: { ...process.env, VARASTIQ_CLAUDE_HOME: dir, VARASTIQ_API_ORIGIN: '' } }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, out: JSON.parse(stdout || 'null'), raw: stdout, stderr })
    })
    if (input !== undefined) child.stdin.end(input)
  })
}

async function connected(t, api, dir) {
  assert.equal((await runner(dir, ['login', '--api', api.origin, '--name', 'test'])).out.status, 'awaiting_approval')
  const done = await runner(dir, ['login', '--wait', '--timeout', '10'])
  assert.equal(done.out.status, 'connected', done.raw)
  return done
}

test('login shows the code, waits for approval, stores a private credential, never prints tokens', async t => {
  const api = await fakeApi(t), dir = await home(t)
  const start = await runner(dir, ['login', '--api', api.origin, '--name', 'Claude test'])
  assert.deepEqual([start.code, start.out.status, start.out.userCode], [0, 'awaiting_approval', 'BCDF-GHJK'])
  const pair = api.calls.find(c => c.route === 'pair').data
  assert.equal(pair.clientName, 'Claude test')
  assert.match(pair.challenge, /^[A-Za-z0-9_-]{43}$/)
  const done = await runner(dir, ['login', '--wait', '--timeout', '10'])
  assert.equal(done.out.status, 'connected')
  assert.deepEqual(done.out.locations, [{ locationId: 'l1', name: 'Downtown' }])
  assert.ok(api.calls.filter(c => c.route === 'redeem').length >= 2, 'polled while pending')
  assert.deepEqual(await readdir(dir), ['credentials.json'], 'pending pairing removed, no temp files')
  for (const r of [start, done]) assert.ok(!/vc[ar]1_/.test(r.raw) && !r.raw.includes(pair.challenge))
  assert.equal((await runner(dir, ['login', '--api', api.origin])).out.status, 'already_connected')
})

test('commands are validated locally: nothing invalid reaches the network', async t => {
  const api = await fakeApi(t), dir = await home(t)
  await connected(t, api, dir)
  const before = api.calls.length
  for (const command of ['{"op":"runSql","q":"select 1"}', '{"op":"getVendorSpend","sql":"x"}', '{"op":"getVendorSpend","startDate":"2026-02-31"}', 'not json', '[]']) {
    const r = await runner(dir, ['run', command])
    assert.equal(r.code, 2, command)
    assert.equal(r.out.error.code, 'INVALID_COMMAND')
  }
  assert.equal(api.calls.length, before, 'no request was sent')
  const ok = await runner(dir, ['run', '-'], '{"op":"listLocations"}')
  assert.deepEqual([ok.code, ok.out.ok, ok.out.op], [0, true, 'listLocations'])
  assert.equal(api.calls.at(-1).auth?.startsWith('Bearer vca1_'), true)
})

test('parallel commands with an expired token refresh exactly once (no reuse-revocation)', async t => {
  const api = await fakeApi(t, { accessLifetimeMs: 30_000 }), dir = await home(t) // inside the 60s refresh margin
  await connected(t, api, dir)
  const results = await Promise.all(Array.from({ length: 6 }, () => runner(dir, ['run', '{"op":"listLocations"}'])))
  assert.ok(results.every(r => r.code === 0 && r.out.ok), JSON.stringify(results.map(r => r.out)))
  assert.equal(api.calls.filter(c => c.route === 'refresh').length, 1, 'one refresh for six parallel commands')
  assert.equal(api.calls.filter(c => c.route === 'refresh' && c.data).length, new Set(api.calls.filter(c => c.route === 'refresh').map(c => c.data.refreshToken)).size, 'each refresh token used once')
})

test('a revoked connection is cleared locally and reported as not connected', async t => {
  const api = await fakeApi(t), dir = await home(t)
  await connected(t, api, dir)
  api.revokeAll() // e.g. revoked in the portal
  const calls = api.calls.length
  const r = await runner(dir, ['run', '{"op":"listLocations"}'])
  assert.deepEqual([r.code, r.out.error.code], [3, 'UNAUTHENTICATED'])
  assert.match(r.out.error.message, /varastiq login/)
  assert.ok(api.calls.slice(calls).some(c => c.route === 'refresh'), 'tried one refresh first')
  assert.deepEqual(await readdir(dir), [])
})

test('contract drift is surfaced, logout revokes and removes the credential', async t => {
  const api = await fakeApi(t, { contractHash: 'ffffffffffffffff' }), dir = await home(t)
  await connected(t, api, dir)
  assert.match((await runner(dir, ['run', '{"op":"listLocations"}'])).out.warning, /Update the Varastiq plugin/)
  const status = await runner(dir, ['status'])
  assert.deepEqual([status.out.connected, status.out.server.compatible], [true, false])
  const out = await runner(dir, ['logout'])
  assert.equal(out.out.status, 'logged_out')
  assert.equal(api.calls.filter(c => c.route === 'revoke').length, 2, 'refresh and access tokens revoked')
  assert.deepEqual(await readdir(dir), [])
  assert.equal((await runner(dir, ['run', '{"op":"listLocations"}'])).code, 3)
})

test('denied and expired pairings end cleanly; bad API origins are refused', async t => {
  for (const status of ['denied', 'expired']) {
    const api = await fakeApi(t, { redeemStatuses: [status] }), dir = await home(t)
    await runner(dir, ['login', '--api', api.origin])
    const r = await runner(dir, ['login', '--wait', '--timeout', '5'])
    assert.equal(r.out.status, status)
    assert.deepEqual(await readdir(dir), [])
  }
  const dir = await home(t)
  for (const api of ['http://evil.example', 'https://api.varastiq.com/path', 'ftp://x']) assert.equal((await runner(dir, ['login', '--api', api])).out.error.code, 'INVALID_API', api)
  assert.equal((await runner(dir, ['login', '--wait'])).out.error.code, 'NO_PENDING_LOGIN')
  assert.equal((await runner(dir, ['describe', 'nope'])).out.error.code, 'UNKNOWN_OP')
  assert.equal((await runner(dir, ['describe', 'getVendorSpend'])).out.input.properties.vendor.type, 'string')
})
