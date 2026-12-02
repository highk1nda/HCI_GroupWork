# Claude bridge

A tiny local server that lets the editor ask **Claude** through **your own Claude Code login**
(your subscription, no API credits). Only sentences the premade commands can't handle reach it.

```
editor (localhost:5173) --POST /ai--> bridge.py (127.0.0.1:8787) --stdin--> claude -p ... --output-format json
```

**Personal and local only.** Each person runs it on their own laptop with their own login.
Never deploy it (Netlify etc.) and never share one login across the team. Every sentence that
reaches Claude counts toward your plan's limits. The scene description and the sentence are
sent to Anthropic; for a fully offline demo pick Ollama or LM Studio in the chat's AI switch.

## One-time setup (Windows)

1. Install Claude Code (PowerShell):

   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```

2. Log in once: run `claude` in a terminal and follow the login, then exit.
   (Or use a token from `claude setup-token` in the `CLAUDE_CODE_OAUTH_TOKEN` environment
   variable. Keep that token secret: never put it in a file in this repo.)
3. Check it works: `claude -p "say hi"`.

If `ANTHROPIC_API_KEY` is set, Claude Code uses that key (paid per use) instead of your plan.

## Start it

From the project folder, in its own terminal (keep it open while you use the editor):

```powershell
cd bridge
python bridge.py
```

It prints which `claude` it found and logs every sentence with its time, e.g.
`[14:02:11]   4.2s  'put a red cone on top of the cylinder' -> 1 action(s)`.
In the editor, the Claude dot in the chat's AI switch turns green.

If it says it can't find claude, set the full path (from `where.exe claude`):

```powershell
$env:CLAUDE_PATH = "C:\Users\you\.local\bin\claude.exe"; python bridge.py
```

The model is picked in the editor (AI switch → gear → Model: `haiku`, `sonnet` or `opus`; nothing else is accepted).
Other options: `$env:BRIDGE_MODEL = "sonnet"` (the default when the page doesn't say),
`$env:BRIDGE_PORT`, `$env:BRIDGE_ORIGINS` (pages allowed to call it; default localhost:5173).

## What it runs

```
claude -p --output-format json --json-schema <schema.json> --system-prompt-file editor_prompt.txt
       --model haiku --tools "" --disallowedTools "mcp__*" --strict-mcp-config --no-session-persistence
```

No tools, no MCP servers, no saved sessions, started in an empty temp folder: Claude only turns
the sentence into JSON. Not `--bare`, since bare mode skips your login and needs an API key.

## Files

| File | What it is |
| --- | --- |
| `bridge.py` | The server (Python standard library only). Only answers pages from `BRIDGE_ORIGINS`. |
| `editor_prompt.txt` | Claude's instructions: shapes, colors, ops, targets, examples. |
| `schema.json` | The JSON answer format. Must equal `REPLY_SCHEMA` in `src/ai/prompt.js`; a unit test checks it. |
