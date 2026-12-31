# Varastiq Claude plugin

This is a Claude plugin marketplace with one plugin, **varastiq**. It lets restaurant owners and managers ask Claude about their Varastiq numbers, read-only, for the locations they choose:
- food cost and plate margin
- ingredient price changes
- inventory count variance
- vendor spend
- invoices
- live P&L, daily sales and labor

It does not use MCP. Skills fill commands against the versioned **Varastiq Insights contract**, and a single credentialed runner submits them. The Varastiq API re-validates every command, authorizes it, executes it and logs it.

## Install (Claude Code)

```
/plugin marketplace add Varastiq/varastiq-claude-plugin
/plugin install varastiq@varastiq
```

Then ask Claude to "connect Varastiq":
1. Claude shows a link and an 8-letter code.
2. Open the link, type the code, choose your locations and approve.
3. Claude finishes connecting on its own.

An owner must first turn on **Sharing → Claude** in the Varastiq portal.

Requirements: Node.js 20 or later, and Claude Code or Cowork. claude.ai Chat isn't supported, because its sandbox can't reach the Varastiq API. The first runner command asks for approval; choose "don't ask again". Organizations can pre-approve `Bash(node <plugin root>/scripts/varastiq.mjs:*)` in managed settings.

## What's inside

| Path | Purpose |
| --- | --- |
| `plugins/varastiq/skills/varastiq` | Core skill: connect, run commands, read results, handle errors. Includes `reference.md`, generated from the contract |
| `plugins/varastiq/skills/food-cost-review`, `price-watch`, `variance-investigation`, `spend-and-invoices` | Workflow skills over the contract |
| `plugins/varastiq/scripts/varastiq.mjs` | The runner (bundled; generated from `src/`) |
| `plugins/varastiq/hooks/guard.mjs` | PreToolUse guard: keeps the credential store and the API behind the runner, and confirms disconnects |
| `plugins/varastiq/contract/contract.json` | Vendored contract document (version, hash, JSON Schema per operation) |

Runner commands, each printing one JSON object:

```
login [--api <origin>] [--name <client>] · login --wait · status · ops · describe <op> · run '<json>' · run - · logout
```

Exit codes: 0 success, 1 the command returned `ok:false`, 2 usage or contract error, 3 not connected.

## Develop

```
npm ci
npm run build       # bundle src/ into plugins/varastiq/scripts/varastiq.mjs
npm test            # runner and guard
npm run validate    # marketplace and plugin manifests
```

`src/contract.mjs`, `contract.json` and `reference.md` are generated from the Varastiq API contract. Don't edit them by hand.
