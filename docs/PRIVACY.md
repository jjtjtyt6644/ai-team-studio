# Privacy Policy: AI Team Studio Agent

Last updated: 13 December 2026

This policy explains what data the **Agent** chat in AI Team Studio uses, where it goes, and how to delete it. The app is made by **jjtjtyt6644** ("the developer").

## The short version
- The developer collects **nothing**. There are no accounts, analytics or tracking, and no developer servers.
- When you send a message, it goes **directly from your PC to the AI provider you picked**, using your own key.
- Chats are saved **only on your PC**, and you can delete them at any time.

## What is sent, and to whom
Each time you send a message, the app sends the following to the provider you chose (Google for Gemini, Groq, OpenRouter, or Meta for Muse):

1. **Your message** and the earlier messages in that chat.
2. **The instructions of the subagent** you picked, if any (from your `.claude\agents` folder).
3. **The Claude Code sessions you attached.** This is a summary of each session's prompts, Claude's replies, and tool calls with short results. It can include file names, code and anything else that appeared in those sessions.
4. **File contents the Agent reads with its tools**, only from the attached sessions' project folders.

Before anything is sent, the app **hides text that looks like a secret**, such as API keys, tokens, passwords and private keys. This is a best-effort filter and can miss things, so don't attach sessions that contain secrets you can't share.

Your API key is sent only to its own provider, to sign the request.

## What the providers do with it
Once data reaches a provider, **that provider's privacy policy applies**. Some providers may store requests, review them, or use them to improve their models, depending on your account and plan, especially on free tiers. Read their policies:

- Google (Gemini): [policies.google.com/privacy](https://policies.google.com/privacy) and [Gemini API terms](https://ai.google.dev/gemini-api/terms)
- Groq: [groq.com/privacy-policy](https://groq.com/privacy-policy/)
- OpenRouter: [openrouter.ai/privacy](https://openrouter.ai/privacy). OpenRouter also passes requests to the model's own provider.
- Meta: [meta.com/privacy](https://www.facebook.com/privacy/policy/)

## What stays on your PC
| Data | Where |
|---|---|
| Chats (messages, which sessions were attached, model used) | `%APPDATA%\AI Team Studio\chats\` |
| Your agreement to these terms | `%APPDATA%\AI Team Studio\agent-consent.json` |
| API keys | `%USERPROFILE%\ai-team-mcp\.env` (shared with the ai-team server) |

## Deleting your data
- Delete one chat from its menu, or all chats from **About → Agent data**.
- **Withdraw agreement** in the same place, which turns the Agent off.
- Uninstalling with **Delete the app's own settings** removes all of the above, except the keys, which go only if you also remove the ai-team server.
- To delete data a provider already received, use that provider's own tools or contact them.

## Children
The Agent is not meant for children under 13, or under the minimum age the chosen provider requires.

## Changes and contact
If this policy changes in a way that matters, the app will ask you to agree again. Questions: [github.com/jjtjtyt6644/ai-team-studio/issues](https://github.com/jjtjtyt6644/ai-team-studio/issues).
