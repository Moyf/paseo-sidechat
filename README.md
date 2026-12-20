# paseo-sidechat

<img src="assets/icon.png" alt="Side Chat icon" width="128" height="128" />

Paseo plugin: `/btw <question>` — ask a side question from the context of the current agent session, answered in its own panel while the agent keeps working. Nothing is written to the main session.

## Usage

- In any agent composer, type `/btw <question>`. The panel opens and the answer streams in as markdown.
- Or open the btw panel from the Command Center (Ctrl+K) and ask from the input box at the bottom.
- The panel header shows the agent session it belongs to; press it to jump to that agent.
- New chats copy the main session's model settings and permission mode once. Use the model picker below the input to adjust them independently. Switching providers uses the new provider's defaults.
- Press Reply on any answer to lock follow-ups into that thread; the header shows the lock, and ✕ releases it.
- Clear wipes the panel's question history.

## How it works

The plugin reads recent messages from the main agent and creates a `[btw]`-prefixed temporary agent in the same workspace. Ask requests a text-only answer without tool use, regardless of the selected permission mode. The answer streams back to the panel. Follow-ups continue the same temporary agent and keep its permissions even when the main session changes. The main session and its transcript stay untouched.

## Development

```bash
npm install
npm run typecheck
paseo plugin install /absolute/path/to/paseo-sidechat
paseo plugin reload paseo-sidechat
paseo plugin logs paseo-sidechat
```

`scripts/smoke.mjs` runs an end-to-end server-side check against the local daemon (creates a test session, asks a context-dependent side question, verifies the answer, archives the temp agent, and asserts the main transcript is untouched).

## Requirements

- Paseo >= 0.14.0.
- Works with any provider configured in the daemon; no extra credentials.
