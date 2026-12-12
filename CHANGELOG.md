# Changelog

## 1.3.0 · 13 Dec 2026

### Added
- **Agent.** A chat assistant that uses your Claude Code sessions as context and your subagents as specialists.
  - Attach sessions from the composer, or click **Ask the Agent** on any session.
  - It runs on your ai-team providers and keys, with a model picker for each provider and a context size setting (Small, Medium, Large).
  - It is read-only and kept to the attached projects' folders. It never reads key files and hides likely secrets before sending.
  - Replies stream in, show which files it read, and fall back to the provider's backup model when the main one is busy or out of quota.
  - Chats are saved only on your PC.
- **Terms of Use and Privacy Policy** for the Agent. You agree to them once before first use. About → Agent data lets you read them again, delete all chats, or withdraw your agreement.
- **MIT License.**

### Fixed
- **Smoother scrolling through long sessions.** Very long messages are clipped with a **Show all** button, and live updates no longer rebuild the history when nothing in it changed.
- The **Also teach Claude** box on Get started now shows as ticked when it is on.

## 1.2.0 · 13 Dec 2026

### Added
- **Windows installer.** One `.exe` with its own install, update and uninstall screens in the app's style. It installs for your user only, with no admin rights, adds Start menu and desktop shortcuts, and appears in Apps & features.
- **Get started.** A checklist that checks your PC and walks new users through setup, with links, copyable commands and a one-click install of the ai-team server.
- **ai-team server bundled.** No separate download. Installing it also teaches Claude when to ask the other models, for example for design reviews and second opinions.
- **Updates for the installed app.** It downloads the new installer, checks its SHA-256 checksum, and swaps the files in place.

### Changed
- **Timeline has room.** It zooms (buttons or Ctrl + scroll), scrolls sideways, shows a time axis, and keeps agent names visible.
- **Subagent diagram.** Arrows now connect You, Main Claude and each helper, with an animated loop: ask, hand out jobs, work, report back, answer.
- **No more flashing.** Screens that refresh in the background no longer replay their entrance animations.
- **Big sessions stay smooth.** The newest 250 steps load first, off-screen rows skip rendering, and live updates are batched.

## 1.1.0 · 13 Dec 2026

### Added
- **Subagent guide.** A step-by-step walkthrough of Claude Code subagents, with a creator that writes the agent file for you.
- **About screen.** Shows the version, the project links and this changelog.
- **Automatic updates.** Checks GitHub Releases when the app starts and every six hours. One click updates the app and restarts it.
- **New look.** A logo, black and white with a mint accent, a big-figures panel for each session, formatted messages, tool-type icons, turn dividers, and light and dark themes.
- **Animations.** New events slide in, timeline bars grow, figures count up, running calls show progress, and views fade between tabs. All motion turns off under the system's reduce-motion setting.

### Changed
- Sessions that Claude compacted or continued under the same title now show as one entry with numbered parts.
- Idle gaps in the timeline are collapsed, so busy stretches stay readable.

## 1.0.0 · 12 Dec 2026

### Added
- Activity view: live and past Claude Code sessions as a swimlane timeline, an agent tree and a step-by-step history.
- Tools editor for the ai-team MCP server: models, backup models, prompts, inputs, and adding, duplicating or disabling tools.
- Test runs over real MCP, and a view of each tool exactly as Claude receives it.
- Providers and keys, with keys saved to `.env` and shown masked.
- Call log of every request the server sends to a provider.
