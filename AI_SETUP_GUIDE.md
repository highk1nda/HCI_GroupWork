# AI Setup Guide — HCI GroupWork 3D Editor

This guide explains how to activate **Ollama**, **Claude**, or **LM Studio** in the HCI GroupWork 3D Editor on **Windows**. Only **one AI provider** needs to run at a time.

These instructions match the project's `src/ai/providers.js`, `src/ui/providerSwitch.js`, `bridge/bridge.py`, and existing READMEs.

## 1. Start the 3D Editor (required for all providers)

1. Open the **HCI_GroupWork** folder (the folder containing `index.html`) in VS Code.
2. Open **Terminal → New Terminal** and run:

   ```powershell
   python -m http.server 5173
   ```

3. Open **http://localhost:5173** in **Google Chrome**.
4. Open the **AI/chat panel**. Across the top are **Claude**, **Ollama**, and **LM Studio**; click the provider you want.
5. Click the **gear icon** to check its **Address**, **Model**, and **Test connection** settings.

**Status indicators:** Green = server reachable; grey = offline; amber = answering. A green indicator confirms connectivity, but not necessarily that the model can generate a valid answer. Turn **fallback off** while testing a specific provider, so you know which one answered. The application stores these choices in your browser.

---

## 2. Ollama — local AI (no online account needed)

### Install and start

1. Install Ollama from **https://ollama.com/download** and open the Ollama application.
2. Open **PowerShell** and download the **same model configured in our project**:

   ```powershell
   ollama pull qwen3.5:4b
   ```

   The first download needs internet. Once the model is downloaded, local inference can run offline.
3. Check that the model exists:

   ```powershell
   ollama list
   ```

4. Keep Ollama running (typically its Windows tray application). Check that its server responds:

   ```powershell
   Invoke-RestMethod http://localhost:11434/api/tags
   ```

### Connect it in the 3D Editor

1. Click **Ollama** at the top of the chat.
2. Open the **gear icon** and use:

   | Setting | Value |
   | --- | --- |
   | Address | `http://localhost:11434` |
   | Model | `qwen3.5:4b` |

3. Click **Test connection**. It should report **Connected** and show the installed model.
4. Try an AI request in the chat, e.g. **“Line up three cubes in a row.”**

### If Ollama remains grey / browser cannot connect

Ollama may need explicit permission for the editor's browser origin. **Quit Ollama completely from the Windows system tray**; run this once in PowerShell:

```powershell
setx OLLAMA_ORIGINS "http://localhost:5173,http://127.0.0.1:5173"
```

Then **relaunch Ollama from the Start menu**, refresh Chrome with **Ctrl + Shift + R**, and click **Test connection** again. The `setx` change applies to **newly launched processes**, not Ollama processes already running.

If the model name is different from `qwen3.5:4b`, use the exact name reported by `ollama list` in the editor's **Model** field.

---

## 3. Claude — through the project's local Claude Code bridge

> **Important:** This is the project's **personal, local** bridge, not a hosted API. It requires a working Claude Code installation, suitable account access and internet. The bridge should not be deployed publicly or used to share one person's credentials with other users. Review Anthropic's usage and integration terms before distributing this functionality; a supported API integration is the appropriate approach for a publicly offered service.

### One-time installation

1. Open **Windows PowerShell** and install the Claude Code CLI using Anthropic's official Windows installer:

   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```

2. Open a **new terminal**, then check the installation:

   ```powershell
   claude --version
   ```

3. Sign in through Anthropic's own authentication flow:

   ```powershell
   claude
   ```

   Follow the login steps, then exit the interactive session.
4. Confirm the CLI can answer a simple request:

   ```powershell
   claude -p "say hi"
   ```

### Start the project's Claude bridge

1. Keep the 3D Editor server (`python -m http.server 5173`) running in **Terminal 1**.
2. In **Terminal 2**, from the **HCI_GroupWork** project root, run:

   ```powershell
   cd bridge
   python bridge.py
   ```

   If `python` is unavailable but the Python launcher is installed, use `py bridge.py`.
3. You should see a message similar to **`Bridge on http://127.0.0.1:8787`**. Keep this terminal open.
4. Optionally check the bridge endpoint from **Terminal 3**:

   ```powershell
   Invoke-RestMethod http://127.0.0.1:8787/health
   ```

   Check that the result includes `claude: True`. This only verifies that the bridge **found the Claude command**, not that authentication or a generation request will succeed.

### Connect it in the 3D Editor

1. Click **Claude** at the top of the chat.
2. Open the **gear icon** and use:

   | Setting | Value |
   | --- | --- |
   | Address | `http://localhost:8787` |
   | Model | `haiku` (or `sonnet` / `opus`) |

3. Click **Test connection**.
4. Type **“Line up three cubes in a row.”** in the editor's chat to verify an actual response.

**If the bridge cannot find Claude:** Run `where.exe claude` in PowerShell. You can point the bridge to a real Claude executable, for example:

```powershell
$env:CLAUDE_PATH = "C:\Users\YOUR_USERNAME\.local\bin\claude.exe"
python bridge.py
```

Replace `YOUR_USERNAME` with your own Windows username and use your actual executable path. **Never add account tokens or API keys to this repository.** Refer to [`bridge/README.md`](bridge/README.md) for additional bridge-specific configuration.

---

## 4. LM Studio — local AI (no online account needed)

### Install and start

1. Install **LM Studio** from **https://lmstudio.ai/**.
2. Open LM Studio and **download a chat/instruct model** that fits your computer. The project's default model field is `qwen3-4b`, but **that exact model may not be installed**, so the model ID must be checked.
3. **Load the downloaded model** in LM Studio.
4. Open the **Developer** tab.
5. **Start the local API server** (default port **1234**) and turn on **Enable CORS** in its server settings; the browser-based editor needs cross-origin access.
6. Keep LM Studio and its server running.

   Optional: if you use the LM Studio CLI instead of its GUI, start a local server with CORS:

   ```powershell
   lms server start --port 1234 --cors
   ```

7. To see the exact model IDs available on the server, run in PowerShell:

   ```powershell
   Invoke-RestMethod http://localhost:1234/v1/models
   ```

### Connect it in the 3D Editor

1. Click **LM Studio** at the top of the chat.
2. Open the **gear icon** and use:

   | Setting | Value |
   | --- | --- |
   | Address | `http://localhost:1234` |
   | Model | **Exact model ID** from LM Studio's server / model list |

3. Click **Test connection**. If it says the configured model is not installed, choose one of the model IDs offered in the **Model** list.
4. Send **“Line up three cubes in a row.”** to test a real AI response.

**Note:** Our current editor sends requests without an API token. If you enable **Require Authentication** in LM Studio, this project will need a code change to send its token. For the existing local-only demo, keep the server bound to localhost rather than exposing it on the network. Enable CORS only for trusted local development.

---

## 5. Quick reference

| Provider | Start/run | Address in editor | Model in editor |
| --- | --- | --- | --- |
| **Ollama** | Open Ollama; `ollama pull qwen3.5:4b` once | `http://localhost:11434` | `qwen3.5:4b` |
| **Claude** | `cd bridge` → `python bridge.py` (after installing/login to Claude Code) | `http://localhost:8787` | `haiku`, `sonnet`, or `opus` |
| **LM Studio** | Load model → **Developer → Start server** + **Enable CORS** | `http://localhost:1234` | Exact installed model ID |

All three use the same editor running at **http://localhost:5173**. You can switch providers from the **AI selector** without restarting the editor, provided each selected backend is already running.

## 6. Troubleshooting / what to expect

| Problem | What to check |
| --- | --- |
| **Grey status dot** | Start the selected backend; confirm the address and port; test its URL from PowerShell; check CORS for local browser access. |
| **Green dot, but AI fails** | Verify model is installed/loaded, authentication works (Claude), and the backend can actually answer requests. |
| **Model isn't installed** | Ollama: `ollama list`; LM Studio: query `/v1/models` or choose a model from its Developer tab. |
| **Claude command not found** | Try `claude --version`, `where.exe claude`, then configure `CLAUDE_PATH` if required. |
| **Changed settings not taking effect** | Save the Address/Model input (press Enter or click outside), refresh Chrome with **Ctrl + Shift + R**, then retest. |
| **Different AI answers instead** | Turn **fallback off** in the AI gear while testing; the project otherwise tries other available providers. |
| **Basic commands work without AI** | This is expected: the editor handles commands like `add a red cube`, `undo`, and `zoom in` without an LLM. Use a more complex command to test AI connectivity. |
| **Port already in use** | A backend may already be running. Do not start a duplicate server; check the current running app or process. |

**Recommended test:** Select **only one** provider, disable fallback, click **Test connection**, then send a complex modelling request and check the provider name displayed beneath its reply.

## 7. Files used by this integration

- `README.md` — main project overview and launch instructions.
- `src/ai/providers.js` — provider URLs, model defaults and API requests.
- `src/ui/providerSwitch.js` — selector, settings gear, status indicators and connection test.
- `bridge/bridge.py` / `bridge/README.md` — local Claude Code bridge and details.
- `src/ai/handle.js` — handles built-in commands and routes other requests to AI.

## 8. Official references

- [Ollama download](https://ollama.com/download), [Qwen 3.5 4B model](https://ollama.com/library/qwen3.5:4b), [Ollama environment variables and origins](https://docs.ollama.com/faq)
- [Claude Code installation](https://code.claude.com/docs/en/overview), [Anthropic usage and legal guidance](https://code.claude.com/docs/en/legal-and-compliance)
- [LM Studio server setup](https://lmstudio.ai/docs/developer/core/server), [Enable CORS](https://lmstudio.ai/docs/developer/core/server/settings), [LM Studio CLI server](https://lmstudio.ai/docs/cli/serve/server-start)
