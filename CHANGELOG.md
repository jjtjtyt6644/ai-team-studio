# Changelog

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
