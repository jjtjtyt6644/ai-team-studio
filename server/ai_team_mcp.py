"""AI Team MCP server.

Delegates heavy file reading, multi-file research, image analysis, fast text
tasks and second-opinion reviews to external OpenAI-compatible providers
(Gemini, Meta Muse, Groq, OpenRouter). Tools are defined in tools.json.

IMPORTANT: this server speaks MCP over stdio, so stdout carries JSON-RPC.
Never print() anything. All logging goes to stderr.
"""

from __future__ import annotations

import asyncio
import base64
import inspect
import json
import logging
import mimetypes
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import openai
from dotenv import load_dotenv
from mcp.server.fastmcp import FastMCP
from openai import AsyncOpenAI

# --------------------------------------------------------------------------- #
# Setup
# --------------------------------------------------------------------------- #

logging.basicConfig(
    level=os.environ.get("AI_TEAM_LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s [ai_team_mcp] %(message)s",
    handlers=[logging.StreamHandler(sys.stderr)],
)
log = logging.getLogger("ai_team_mcp")

# Load .env next to this script (works from any project). override=False:
# explicit process / MCP-config env vars always win.
SCRIPT_DIR = Path(__file__).resolve().parent
load_dotenv(SCRIPT_DIR / ".env", override=False)

REQUEST_TIMEOUT = float(os.environ.get("AI_TEAM_TIMEOUT", "180"))
MAX_FILE_BYTES = int(os.environ.get("AI_TEAM_MAX_FILE_BYTES", str(2_000_000)))
MAX_IMAGE_BYTES = int(os.environ.get("AI_TEAM_MAX_IMAGE_BYTES", str(20_000_000)))

# Providers, models and prompts live in tools.json (see register_tools below).

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".heic", ".heif"}

mcp = FastMCP("ai-team")


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #


class MissingKeyError(Exception):
    """Raised when a provider's API key env var is not set."""


def _missing_key_message(env_var: str, provider: str) -> str:
    return (
        f"[{provider}] Not configured: environment variable `{env_var}` is not set. "
        f"Add it to {SCRIPT_DIR / '.env'} or pass it via `claude mcp add -e {env_var}=...`."
    )


def _is_model_unavailable(err: Exception) -> bool:
    """Does this error mean the model name is unknown/unavailable?"""
    if isinstance(err, openai.NotFoundError):
        return True
    if isinstance(err, openai.BadRequestError):
        text = str(err).lower()
        return "model" in text and any(
            k in text for k in ("not found", "not supported", "unknown", "invalid", "does not exist", "unavailable")
        )
    return False


def _should_fallback(err: Exception) -> bool:
    """Model missing, rate limited, overloaded or timed out: worth trying another model."""
    if _is_model_unavailable(err):
        return True
    if isinstance(err, (openai.RateLimitError, openai.APITimeoutError, openai.InternalServerError)):
        return True
    return isinstance(err, openai.APIStatusError) and err.status_code in (429, 500, 502, 503, 504)


def _is_image_rejected(err: Exception) -> bool:
    """Did the model refuse image content (text-only model)?"""
    if not isinstance(err, (openai.BadRequestError, openai.UnprocessableEntityError)):
        return False
    text = str(err).lower()
    return any(k in text for k in ("image", "content must be a string", "multimodal", "vision"))


def _format_error(provider: str, model: str, err: BaseException) -> str:
    """Turn an exception into a descriptive, non-crashing error string."""
    if isinstance(err, MissingKeyError):
        return str(err)
    if isinstance(err, openai.RateLimitError):
        return f"[{provider}] Rate limited (HTTP 429) on model `{model}`. Try again later or use another tool. Details: {err}"
    if isinstance(err, (openai.APITimeoutError, asyncio.TimeoutError, TimeoutError)):
        return f"[{provider}] Request timed out after {REQUEST_TIMEOUT:.0f}s on model `{model}`. Try a smaller input or another tool."
    if isinstance(err, openai.AuthenticationError):
        return f"[{provider}] Authentication failed (HTTP 401). Check the API key. Details: {err}"
    if isinstance(err, openai.PermissionDeniedError):
        return f"[{provider}] Permission denied (HTTP 403) for model `{model}`. Details: {err}"
    if isinstance(err, openai.NotFoundError):
        return f"[{provider}] Model or endpoint not found (HTTP 404) for `{model}`. Details: {err}"
    if _is_image_rejected(err):  # type: ignore[arg-type]
        return f"[{provider}] Model `{model}` does not accept images. Use a vision model (see README). Details: {err}"
    if isinstance(err, openai.APIConnectionError):
        return f"[{provider}] Network/connection error reaching the API. Details: {err}"
    if isinstance(err, openai.APIStatusError):
        return f"[{provider}] API error HTTP {err.status_code} on model `{model}`. Details: {err}"
    if isinstance(err, openai.APIError):
        return f"[{provider}] API error on model `{model}`. Details: {err}"
    return f"[{provider}] Unexpected error ({type(err).__name__}): {err}"


async def _chat(
    *,
    provider: str,
    env_var: str,
    base_url: str,
    model: str,
    messages: list[dict],
    extra_headers: dict | None = None,
) -> str:
    """Run one chat completion. Raises on failure (callers format errors)."""
    api_key = os.environ.get(env_var, "").strip()
    if not api_key:
        raise MissingKeyError(_missing_key_message(env_var, provider))

    log.info("%s -> model=%s", provider, model)
    async with AsyncOpenAI(
        api_key=api_key,
        base_url=base_url,
        timeout=REQUEST_TIMEOUT,
        max_retries=1,
        default_headers=extra_headers,
    ) as client:
        resp = await client.chat.completions.create(model=model, messages=messages)

    if not resp.choices:
        return f"[{provider}] Empty response (no choices) from model `{model}`."
    content = resp.choices[0].message.content
    return content.strip() if content else f"[{provider}] Model `{model}` returned no text."


async def _chat_with_fallback(*, fallback_model: str = "", **kwargs) -> str:
    """_chat, retrying once with `fallback_model` on availability/rate-limit errors. Never raises."""
    provider, model = kwargs.get("provider", "?"), kwargs.get("model", "?")
    try:
        return await _chat(**kwargs)
    except Exception as err:  # noqa: BLE001 - never crash the server
        log.warning("%s/%s failed: %s", provider, model, err)
        if fallback_model and fallback_model != model and (_should_fallback(err) or _is_image_rejected(err)):
            kwargs["model"] = fallback_model
            try:
                result = await _chat(**kwargs)
                return f"_(Note: `{model}` failed ({type(err).__name__}); answered by fallback `{fallback_model}`.)_\n\n{result}"
            except Exception as err2:  # noqa: BLE001
                return f"{_format_error(provider, model, err)}\nFallback also failed: {_format_error(provider, fallback_model, err2)}"
        return _format_error(provider, model, err)


def _is_image_path(raw: str) -> bool:
    return Path(raw).suffix.lower() in IMAGE_EXTS


def _load_images(image_paths: list[str]) -> tuple[list[dict], list[str]]:
    """Turn local image paths (or http(s)/data URLs) into OpenAI image_url parts.

    Returns (content_parts, notes). Never raises.
    """
    parts: list[dict] = []
    notes: list[str] = []
    for raw in image_paths or []:
        if raw.startswith(("http://", "https://", "data:")):
            parts.append({"type": "text", "text": f"--- IMAGE: {raw[:200]} ---"})
            parts.append({"type": "image_url", "image_url": {"url": raw}})
            continue
        path = Path(raw).expanduser()
        try:
            if not path.is_file():
                notes.append(f"[IMAGE SKIPPED: {raw} not found]")
                continue
            size = path.stat().st_size
            if size > MAX_IMAGE_BYTES:
                notes.append(f"[IMAGE SKIPPED: {raw} is {size:,} bytes, over limit of {MAX_IMAGE_BYTES:,}]")
                continue
            mime = mimetypes.guess_type(path.name)[0] or ""
            if not mime.startswith("image/"):
                ext = path.suffix.lower().lstrip(".")
                mime = {"jpg": "image/jpeg", "heic": "image/heic", "heif": "image/heif", "webp": "image/webp"}.get(ext, "")
            if not mime:
                notes.append(f"[IMAGE SKIPPED: {raw} is not a recognised image type]")
                continue
            b64 = base64.b64encode(path.read_bytes()).decode("ascii")
            parts.append({"type": "text", "text": f"--- IMAGE: {raw} ---"})
            parts.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
        except OSError as err:
            notes.append(f"[IMAGE SKIPPED: could not read {raw} ({err})]")
    return parts, notes


def _read_files(file_paths: list[str]) -> str:
    """Read local text files into a prompt block. Never raises."""
    blocks: list[str] = []
    for raw in file_paths or []:
        path = Path(raw).expanduser()
        header = f"--- FILE: {raw} ---"
        try:
            if not path.exists():
                blocks.append(f"{header}\n[SKIPPED: file not found]")
                continue
            if not path.is_file():
                blocks.append(f"{header}\n[SKIPPED: not a regular file]")
                continue
            size = path.stat().st_size
            if size > MAX_FILE_BYTES:
                blocks.append(f"{header}\n[SKIPPED: file is {size:,} bytes, over limit of {MAX_FILE_BYTES:,}]")
                continue
            data = path.read_bytes()
            if b"\x00" in data[:8192]:
                blocks.append(f"{header}\n[SKIPPED: binary file]")
                continue
            try:
                text = data.decode("utf-8")
            except UnicodeDecodeError:
                blocks.append(f"{header}\n[SKIPPED: not valid UTF-8 text]")
                continue
            blocks.append(f"{header}\n{text}\n--- END FILE: {raw} ---")
        except OSError as err:
            blocks.append(f"{header}\n[SKIPPED: could not read ({err})]")
    return "\n\n".join(blocks)


def _user_message(text: str, image_paths: list[str]) -> dict:
    """Build a user message: plain string if no images, else multimodal parts."""
    img_parts, notes = _load_images(image_paths)
    if notes:
        text = text + "\n\n" + "\n".join(notes)
    if not img_parts:
        return {"role": "user", "content": text}
    return {"role": "user", "content": [{"type": "text", "text": text}, *img_parts]}


def _split_images(file_paths: list[str], image_paths: list[str]) -> tuple[list[str], list[str]]:
    """Image files passed in file_paths are moved to image_paths automatically."""
    text_files = [p for p in (file_paths or []) if not _is_image_path(p)]
    images = list(image_paths or []) + [p for p in (file_paths or []) if _is_image_path(p)]
    return text_files, images



# --------------------------------------------------------------------------- #
# Config-driven tools
#
# Tools, models, prompts and providers live in tools.json next to this script
# (edited by the AI Team Studio app). Changes apply when the server restarts,
# i.e. in new Claude Code sessions or after reconnecting the MCP server.
# Every call is appended to logs/calls.jsonl for the Studio's activity view.
# --------------------------------------------------------------------------- #

TOOLS_FILE = Path(os.environ.get("AI_TEAM_TOOLS_FILE", str(SCRIPT_DIR / "tools.json")))
CALL_LOG = SCRIPT_DIR / "logs" / "calls.jsonl"


def _log_call(record: dict) -> None:
    """Append one call record to logs/calls.jsonl. Never raises."""
    try:
        CALL_LOG.parent.mkdir(exist_ok=True)
        with CALL_LOG.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    except OSError as err:
        log.warning("could not write call log: %s", err)


def _load_config() -> tuple[dict, list[dict]]:
    data = json.loads(TOOLS_FILE.read_text(encoding="utf-8"))
    return data.get("providers", {}), data.get("tools", [])


async def _run_chat(
    tool: dict,
    providers: dict,
    *,
    query: str,
    file_paths: list[str] | None = None,
    image_paths: list[str] | None = None,
    code_context: str = "",
    system_prompt: str | None = None,
    model: str | None = None,
    fallback_model: str | None = None,
    caller: str = "",
) -> str:
    prov = providers[tool["provider"]]
    model = model or tool["model"]
    fallback = tool.get("fallback_model", "") if fallback_model is None else fallback_model

    text_files, images = _split_images(file_paths or [], image_paths or [])
    text = query
    if tool.get("accepts_files"):
        files_block = _read_files(text_files)
        if files_block:
            text = f"{text}\n\n### Attached files\n\n{files_block}"
    if code_context.strip():
        text = f"{text}\n\n### Code context\n\n```\n{code_context}\n```"
    if images and not fallback:
        fallback = tool.get("image_fallback_model", "")

    sp = tool.get("system_prompt", "") if system_prompt is None else system_prompt
    messages = ([{"role": "system", "content": sp}] if sp else []) + [_user_message(text, images)]

    started = time.time()
    result = await _chat_with_fallback(
        provider=prov["label"], env_var=prov["env_var"], base_url=prov["base_url"],
        model=model, fallback_model=fallback, messages=messages,
        extra_headers=prov.get("extra_headers") or None,
    )
    _log_call({
        "ts": datetime.now(timezone.utc).isoformat(),
        "tool": tool["name"],
        "caller": caller or tool["name"],
        "provider": prov["label"],
        "model": model,
        "used_fallback": result.startswith("_(Note:"),
        "ok": not result.startswith(f"[{prov['label']}]"),
        "duration_ms": int((time.time() - started) * 1000),
        "query_chars": len(query),
        "files": len(text_files),
        "images": len(images),
        "result_chars": len(result),
    })
    return result


async def _run_parallel(tool: dict, providers: dict, by_name: dict, *, query: str,
                        file_paths: list[str] | None = None, image_paths: list[str] | None = None) -> str:
    names: list[str] = []
    coros: list = []
    skipped: list[str] = []
    for member in tool.get("members", []):
        sub = by_name.get(member)
        if not sub or sub.get("kind", "chat") != "chat" or sub.get("provider") not in providers:
            skipped.append(f"{member} (not a configured chat tool)")
            continue
        prov = providers[sub["provider"]]
        if not os.environ.get(prov["env_var"], "").strip():
            skipped.append(f"{prov['label']} (`{prov['env_var']}` not set)")
            continue
        names.append(f"{prov['label']} ({member})")
        coros.append(_run_chat(
            sub, providers, query=query,
            file_paths=file_paths if sub.get("accepts_files") else [],
            image_paths=image_paths, caller=tool["name"],
        ))

    if not coros:
        return "No providers available for parallel_research. " + ("Skipped: " + "; ".join(skipped) if skipped else "")

    results = await asyncio.gather(*coros, return_exceptions=True)
    out = [f"# Parallel research\n\n**Query:** {query}\n"]
    if skipped:
        out.append("**Skipped:** " + "; ".join(skipped) + "\n")
    for name, result in zip(names, results):
        body = _format_error(name, "?", result) if isinstance(result, BaseException) else result
        out.append(f"## {name}\n\n{body}\n")
    return "\n".join(out)


_P = inspect.Parameter


def _param(name: str, annotation, default=_P.empty) -> inspect.Parameter:
    return _P(name, _P.POSITIONAL_OR_KEYWORD, annotation=annotation, default=default)


def _make_chat_tool(tool: dict, providers: dict):
    params = [_param("query", str)]
    if tool.get("accepts_files"):
        params.append(_param("file_paths", list[str], []))
    if tool.get("accepts_code_context"):
        params.append(_param("code_context", str, ""))
    params.append(_param("image_paths", list[str], []))
    if tool.get("expose_system_prompt"):
        params.append(_param("system_prompt", str, tool.get("system_prompt", "")))
    params.append(_param("model", str, tool["model"]))
    if tool.get("fallback_model"):
        params.append(_param("fallback_model", str, tool["fallback_model"]))

    async def fn(**kwargs) -> str:
        return await _run_chat(tool, providers, **kwargs)

    fn.__signature__ = inspect.Signature(params, return_annotation=str)
    return fn


def _make_parallel_tool(tool: dict, providers: dict, by_name: dict):
    params = [_param("query", str), _param("file_paths", list[str], []), _param("image_paths", list[str], [])]

    async def fn(**kwargs) -> str:
        return await _run_parallel(tool, providers, by_name, **kwargs)

    fn.__signature__ = inspect.Signature(params, return_annotation=str)
    return fn


def register_tools() -> list[str]:
    """Register every enabled tool from tools.json. Bad entries are skipped, never fatal."""
    try:
        providers, tools = _load_config()
    except (OSError, ValueError) as err:
        log.error("could not load %s: %s", TOOLS_FILE, err)
        return []

    by_name = {t.get("name"): t for t in tools if t.get("name")}
    registered: list[str] = []
    for tool in tools:
        name = tool.get("name", "")
        if not tool.get("enabled", True):
            continue
        if not name.isidentifier() or name in registered:
            log.error("skipping tool with invalid or duplicate name: %r", name)
            continue
        kind = tool.get("kind", "chat")
        try:
            if kind == "chat":
                if tool.get("provider") not in providers or not tool.get("model"):
                    log.error("skipping %s: unknown provider or missing model", name)
                    continue
                fn = _make_chat_tool(tool, providers)
            elif kind == "parallel":
                fn = _make_parallel_tool(tool, providers, by_name)
            else:
                log.error("skipping %s: unknown kind %r", name, kind)
                continue
            fn.__name__ = name
            mcp.add_tool(fn, name=name, description=tool.get("description", ""))
            registered.append(name)
        except Exception as err:  # noqa: BLE001 - one bad tool must not stop the rest
            log.error("skipping %s: %s", name, err)
    log.info("registered tools: %s", ", ".join(registered) or "(none)")
    return registered


register_tools()


def main() -> None:
    log.info("Starting ai-team MCP server (stdio); .env dir=%s; tools=%s", SCRIPT_DIR, TOOLS_FILE)
    mcp.run()


if __name__ == "__main__":
    main()
