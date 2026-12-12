# AI Team Studio

![AI Team Studio](assets/icon.png)

A Windows app for people who use **Claude Code**. It does three things:

1. **Shows how Claude works.** Every prompt, reply, reasoning step, tool call and subagent in your Claude Code sessions, on one live timeline.
2. **Gives Claude a team of other AI models.** It installs a small helper, the *ai-team server*, that lets Claude ask Gemini, Groq, OpenRouter and Meta's Muse for research and second opinions. You choose the models, prompts and keys.
3. **Helps you set up subagents.** A short guided tour, and a creator that writes the agent files for you.

## Download and install

1. Download **`AI-Team-Studio-Setup-x.y.z.exe`** from the [latest release](https://github.com/jjtjtyt6644/ai-team-studio/releases/latest).
2. Run it and click **Install**. It installs for your Windows user only, so no admin rights are needed.
3. Open the app. The **Get started** screen checks your PC and walks you through anything that's missing.

> **Windows SmartScreen:** the installer isn't code-signed yet, so Windows may say it "protected your PC". Click **More info**, then **Run anyway**.

### What Get started sets up

| Step | What it is | Needed for |
|---|---|---|
| Claude Code | Anthropic's coding assistant for the terminal. [Install guide](https://docs.anthropic.com/en/docs/claude-code/setup) | Everything |
| A first Claude session | Run `claude` in any project folder | Activity |
| Python 3.10+ | [python.org/downloads](https://www.python.org/downloads/). Tick *Add python.exe to PATH* | The ai-team server |
| The ai-team server | One click: the app copies it to `%USERPROFILE%\ai-team-mcp`, installs its packages and registers it with Claude Code | Tools, Providers, Call log |
| An API key | Free keys from [Gemini](https://aistudio.google.com/apikey), [Groq](https://console.groq.com/keys) or [OpenRouter](https://openrouter.ai/keys) | Using the tools |
| A subagent (optional) | Built in the Subagent guide | Delegating work |

Each step checks itself, so the list fills in as you go.

## What is the ai-team server?

An [MCP server](https://modelcontextprotocol.io): a small program that Claude Code starts and calls like any other tool. It is bundled inside this app (in [`server/`](server)), so you don't need anything else. It comes with five tools:

| Tool | Model | Claude uses it for |
|---|---|---|
| `research_with_gemini` | Gemini | Reading many large files or images without filling Claude's context |
| `consult_muse` | Meta Muse | Second-opinion code and design reviews, debugging ideas |
| `fast_task_groq` | Groq | Quick jobs: summaries, regex, log parsing |
| `ask_openrouter_free` | OpenRouter free models | Brainstorming, and as a fallback |
| `parallel_research` | All of the above | Independent opinions on a key decision |

Installing also adds a short guide to your `%USERPROFILE%\.claude\CLAUDE.md` (you can untick this) that tells Claude **when** to use these tools, for example: get a design review after building UI, or a second opinion before a big decision. You can change all of it on the **Tools** screen: models, backup models, prompts, inputs, or add your own tools. Any OpenAI-compatible provider works.

Your API keys are stored only in `%USERPROFILE%\ai-team-mcp\.env` on your PC, and the app only ever shows them masked.

## The screens

- **Get started:** setup checklist with one-click server install.
- **Activity:** every Claude Code session, newest first, live while Claude works.
  - Conversations that Claude compacted or continued appear as one entry with numbered parts.
  - A zoomable swimlane gives each agent a row and colours tool calls by type. Drag or scroll sideways to move, Ctrl + scroll to zoom.
  - The step-by-step history shows each turn, reply and tool call with its input and result. Long sessions load the newest 250 steps first, and earlier ones on request.
- **Agent:** a chat assistant that knows your Claude Code work.
  - Attach up to 4 sessions, and it reads them as context. Or click **Ask the Agent** on any session in Activity.
  - Talk to the general Assistant or to one of your own subagents, which then follows that subagent's instructions.
  - It uses your ai-team providers and keys (Gemini, Groq, OpenRouter or Meta Muse). Pick any model they offer.
  - It is **read-only**. It can read files, list folders and search inside the attached sessions' project folders. It can't edit files or run commands, never reads key files such as `.env`, and hides text that looks like a secret before sending.
  - Chats are saved only on your PC. Before first use you agree to the [Terms of Use](docs/TERMS.md) and [Privacy Policy](docs/PRIVACY.md), which explain what is sent to which provider.
- **Tools:** edit, add, duplicate, turn off and test-run your ai-team tools.
- **Providers & keys:** API providers and their keys.
- **Call log:** every request the ai-team server sent, with its result and timing.
- **Subagent guide:** what subagents are, where their files live, and a creator that writes them.
- **About:** version, changelog, updates, and your Agent data (delete chats, withdraw agreement).

## Updates and uninstalling

The app checks GitHub when it starts and every six hours. When a new version is out, a bar offers **Update and restart**:

1. It downloads the new installer.
2. It checks the file's SHA-256 checksum against the one published with the release.
3. It swaps the files and reopens the app.

To remove the app, use **Settings → Apps → Installed apps → AI Team Studio → Uninstall**. You can choose whether to also remove the ai-team server and your keys. Your Claude Code sessions are never touched.

## Limits

- Claude stores its reasoning encrypted in transcripts. The app shows *where* each reasoning step happened, not what it said.
- Some older subagents have no transcript of their own. For those, the app shows the call and its result only.
- Windows only for now.

## Build from source

You need [Node.js](https://nodejs.org) 20+.

```
git clone https://github.com/jjtjtyt6644/ai-team-studio.git
cd ai-team-studio
npm install
npm start           # run it
npm run dist        # build dist\AI-Team-Studio-Setup-<version>.exe
```

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

[MIT](LICENSE) © 2026 jjtjtyt6644. AI answers in the Agent come from third-party providers under their own terms.
