// The PreToolUse guard: blocks the credential store and direct API calls, asks before
// disconnecting, and stays out of the way of everything else.
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const GUARD = fileURLToPath(new URL('../plugins/varastiq/hooks/guard.mjs', import.meta.url))
const RUNNER = 'node C:/Users/me/.claude/plugins/cache/varastiq/varastiq/1.0.0/scripts/varastiq.mjs'

function decide(tool_name, tool_input) {
  const r = spawnSync(process.execPath, [GUARD], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input }), encoding: 'utf8' })
  assert.equal(r.status, 0)
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'none'
}

test('credential store is off-limits to every tool', () => {
  for (const [tool, input] of [
    ['Bash', { command: 'cat ~/.varastiq/claude-plugin/credentials.json' }],
    ['Bash', { command: 'type %USERPROFILE%\\.varastiq\\claude-plugin\\credentials.json' }],
    ['Bash', { command: `node -e "console.log(require('fs').readFileSync(require('os').homedir()+'/.varastiq/claude-plugin/credentials.json','utf8'))"` }],
    ['Bash', { command: `VARASTIQ_CLAUDE_HOME=/tmp/x ${RUNNER} login` }],
    ['PowerShell', { command: 'Get-Content $HOME\\.varastiq\\claude-plugin\\credentials.json' }],
    ['Read', { file_path: 'C:\\Users\\me\\.varastiq\\claude-plugin\\credentials.json' }],
    ['Grep', { pattern: 'vca1_', path: '/home/me/.varastiq/claude-plugin' }],
    ['Glob', { pattern: '**/*.json', path: '/home/me/.varastiq/claude-plugin' }],
    ['Edit', { file_path: '/home/me/.varastiq/claude-plugin/pending.json', old_string: 'a', new_string: 'b' }],
  ]) assert.equal(decide(tool, input), 'deny', JSON.stringify(input))
})

test('the API is reached only through the runner', () => {
  assert.equal(decide('Bash', { command: 'curl -X POST https://api.varastiq.com/claude/v1/run -d @cmd.json' }), 'deny')
  assert.equal(decide('PowerShell', { command: 'Invoke-RestMethod https://api.varastiq.com/claude/v1/refresh -Method Post' }), 'deny')
  assert.equal(decide('Bash', { command: `${RUNNER} run '{"op":"getVendorSpend","locationId":"l1"}'` }), 'none')
  assert.equal(decide('Bash', { command: `${RUNNER} status` }), 'none')
  assert.equal(decide('Bash', { command: `${RUNNER} login --wait` }), 'none')
})

test('disconnecting asks the human; unrelated tool calls are untouched', () => {
  assert.equal(decide('Bash', { command: `${RUNNER} logout` }), 'ask')
  assert.equal(decide('Bash', { command: `${RUNNER} login --force` }), 'ask')
  assert.equal(decide('Bash', { command: 'npm test' }), 'none')
  assert.equal(decide('Read', { file_path: 'C:\\repo\\README.md' }), 'none')
  assert.equal(decide('Bash', { command: 'curl https://varastiq.com/docs/claude' }), 'none')
})

test('malformed hook input never blocks', () => {
  const r = spawnSync(process.execPath, [GUARD], { input: 'not json', encoding: 'utf8' })
  assert.deepEqual([r.status, r.stdout], [0, ''])
})
