#!/usr/bin/env node
// Varastiq plugin guard — PreToolUse hook.
//
// The runner is the only thing allowed to hold Varastiq credentials or talk to the API.
// This hook inspects each proposed tool call and:
//   - DENIES anything that reads, lists, edits or redirects the runner's credential
//     directory (~/.varastiq/claude-plugin, or VARASTIQ_CLAUDE_HOME),
//   - DENIES direct HTTP calls to the runner API (/claude/v1/...) — go through the runner,
//   - ASKS the human before `varastiq logout` / `login --force` (they end a connection),
//   - leaves every other tool call alone (no output, exit 0).
// It never reads credentials itself. Hooks are guardrails, not a security boundary: the
// server enforces scope, expiry, revocation and audit regardless of what happens here.
import { readFileSync } from 'node:fs'

const CREDENTIAL_PATH = /\.varastiq[\\/]+claude-plugin|VARASTIQ_CLAUDE_HOME/i
const DIRECT_API = /\/claude\/v1\/(?:run|refresh|redeem|pair|revoke|contract)\b/i
const RUNNER = /varastiq\.mjs\b/
const CONSEQUENTIAL = /varastiq\.mjs["']?\s+(?:logout\b|login\b[^|;&]*--force)/

function decide(permissionDecision, reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason: reason } }))
  process.exit(0)
}

let input
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}') } catch { process.exit(0) }
const text = JSON.stringify(input.tool_input ?? {})

if (CREDENTIAL_PATH.test(text)) {
  decide('deny', 'Blocked by the Varastiq plugin: the Varastiq credential store is private to the runner. Use `node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs status` to check the connection.')
}
if (DIRECT_API.test(text) && !RUNNER.test(text)) {
  decide('deny', 'Blocked by the Varastiq plugin: call Varastiq only through the runner (`varastiq.mjs run \'{"op":...}\'`), never directly.')
}
if (CONSEQUENTIAL.test(text)) {
  decide('ask', 'This ends the Varastiq connection on this computer. Approve only if you asked to disconnect or reconnect Varastiq.')
}
process.exit(0)
