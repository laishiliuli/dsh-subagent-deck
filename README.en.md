# dsh-subagent-deck

A subagent deck for the right sidebar of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Start, inspect, continue and interrupt subagents of the current session without leaving the parent conversation, and open a child's full native conversation right in the sidebar.

![Subagent entry on the right-sidebar Start page](docs/images/deck-start.png)

## What it does

- **One place for the whole subagent tree**: direct children, nesting depth and live state for the current session.
- **Start a subagent inline**: type the first message and choose `spawn` (fresh context) or `fork` (inherit the parent's completed turns).
- **Stay in the parent conversation**: the parent stays in the middle; the child reuses the native message stream, attachments, directives and `@` references.
- **Continue or interrupt**: queue/steer another message, or stop the child's current turn.
- **Per-child model control**: switch that child's model and reasoning effort without touching the main session or global defaults.

## Usage

1. Open a session and expand the right sidebar, then click **Subagent** on the Start page.
2. Existing subagents of the session are listed; click **New subagent** for a blank composer.
3. Type the first message, choose **Fresh** (spawn) or **Inherit** (fork), and send.
4. The full child conversation opens in the sidebar; its name or ↗ also opens it.
5. Inside the child conversation, continue messaging, stop, or change model/effort.

> Children belong to the host: collapsing the panel or the sidebar does not interrupt them, and their results are kept in their own sessions.

## Install

The plugin follows DSH's bundle contract (`dsh.bundle` and `dsh.client` in `package.json`).

### Plugin market

Open **Plugins → Discover/Market** in DSH Desktop and search for `dsh-subagent-deck`. The entry is also available through the [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) index.

### GitHub Release tarball

```bash
dsh plugin --profile desktop add https://github.com/laishiliuli/dsh-subagent-deck/releases/latest/download/dsh-subagent-deck.tgz
```

### From source

```bash
git clone https://github.com/laishiliuli/dsh-subagent-deck.git
dsh plugin --profile desktop add ./dsh-subagent-deck
```

Restart DSH (or follow the reload prompt) after installation; the entry appears on the right-sidebar Start page.

## Compatibility

| Item | Value |
|---|---|
| DSH | `>=0.2.2-rc.5 <0.3.0` (verified on DSH Desktop 0.14.1 / DSH 0.2.2-rc.5) |
| Client | Web UI (shared by Desktop and Web) |
| Dependencies | None beyond DSH itself; no native modules |

The plugin uses the host's `webServer`, `subagents`, `agents` and `sessionQuery` services plus the right-sidebar slot. The per-child model control depends on the current `sessionController.agents` internal bridge and is version-bound: if a DSH upgrade changes it, the control reports an error instead of failing silently.

## Design and safety

- The host registers one local HTTP route, `/api/dsh-subagent-deck/*`, gated first by the DSH connection admission layer (`ctx.connection.requestRejection`; unauthenticated browser requests get 401/403), then by loopback host/peer and same-origin checks (`127.0.0.1` / `::1`).
- Every subagent operation is authorized by the host's direct parent/child checks. The plugin keeps no second copy of conversation history and only short-lived caches.
- No telemetry, no uploads, no access to API keys or credentials.
- Uninstall by removing `dsh-subagent-deck` from the plugin manager, or from the profile's dependency and bundle entries, then restarting.

## Limitations

- Only **continuable** subagents (local spawn/fork backends) can be continued; external one-shot subagents appear in the directory but cannot be resumed here.
- Children must belong directly to the current session; a session not loaded in the host asks you to send one message first.
- The right sidebar is a UI extension; it does not change DSH's subagent scheduling or permission model.

## Development

```bash
node --check index.js
node --check client.js
```

- `index.js`: host half — HTTP routes around `ctx.subagents` for listing, starting, continuing and interrupting.
- `client.js`: client half — right-sidebar tab and Start-page card.
- `cordis.patch.yml`: bundle patch that inserts the `subagent-deck` row.

Issues and PRs are welcome.

## License

The [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) © laishiliuli

> This repository is source-available under MITNC-1.0 (not an OSI-approved open source license). Anthropic, PBC and its affiliates receive no license or rights of any kind.
