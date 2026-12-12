# AI Team MCP: delegation guide

The `ai-team` MCP server gives you external models. Use them proactively: to save your context window, and to get a second pair of eyes before work is called done.

## Required checkpoints (do these without being asked)

| Moment | Call |
|---|---|
| You built or changed any UI, page, chart or diagram | Screenshot it, then `research_with_gemini` with `image_paths` for a design critique: hierarchy, spacing, contrast, alignment, anything broken or confusing. Fix what holds up, then re-check. |
| You are about to choose an architecture, library, data model or UX flow | `consult_muse` for a critique of the plan before writing code. |
| You finished a non-trivial change (more than ~50 lines or a security-relevant one) | `consult_muse` with the diff in `code_context` for a second-opinion review. |
| You are stuck on a bug after two failed hypotheses | `consult_muse` with the error and code for fresh hypotheses. |
| A key decision has real trade-offs | `parallel_research` for independent opinions. |

Say in one line which tool you consulted and what changed because of it.

## When to delegate

| Situation | Tool |
|---|---|
| Reading many or large files, broad codebase research, "how does X work across this repo?" | `research_with_gemini` (pass absolute `file_paths`) |
| Architecture critique, debugging hypotheses, second-opinion code review | `consult_muse` (put code/diff in `code_context`) |
| Log parsing, regex, boilerplate, format conversion, quick summaries | `fast_task_groq` |
| Brainstorming, alternative views, fallback when another provider fails | `ask_openrouter_free` |
| Important decisions where independent opinions help | `parallel_research` |
| Screenshots, UI mockups, diagrams, charts, photos | any tool via `image_paths` (Gemini for deep analysis, Groq for quick reads) |

## How to ask

- Always request **concise, structured findings**: bullets, a fixed max length, `file:line` references, most important first.
  Example: "Answer in at most 12 bullets with file:line references. No preamble."
- Send file **paths** to `research_with_gemini` instead of reading the files yourself first.
- Treat results as a second opinion: verify key claims against the code before acting on them.
- If a tool returns a rate-limit, timeout, or missing-key error, fall back to another tool or do the work yourself.
- Don't send secrets (`.env`, credentials, private keys) to these tools.
