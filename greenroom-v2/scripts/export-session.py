#!/usr/bin/env python3
"""
Export a Claude Code session transcript (.jsonl) to a clean markdown file.

Usage:  python3 export-session.py <path-to-jsonl> <output.md>

Strategy:
  - Preserve chronological order
  - Render USER messages as a "## You" block (skip pure system reminders / tool results)
  - Render ASSISTANT messages as "## Claude" blocks with text, tool calls and outputs
  - For tool_use entries, render the tool name + a short, redacted summary of arguments
  - For tool_result entries (carried as `user` records), render a truncated preview
  - Skip internal types: file-history-snapshot, system, attachment, ai-title, last-prompt
  - Skip pure system-reminder user messages (the harness noise)
"""

import json
import sys
import re
from pathlib import Path
from datetime import datetime

MAX_TOOL_INPUT = 1200   # truncate tool inputs over this
MAX_TOOL_OUTPUT = 1500  # truncate tool result outputs over this
MAX_TEXT_BLOCK = 30000  # truncate huge assistant text blocks

SYSTEM_REMINDER_RE = re.compile(r"^\s*<system-reminder>.*?</system-reminder>\s*$", re.DOTALL)
LOCAL_CMD_RE = re.compile(r"<local-command-(stdout|stderr|caveat)>.*?</local-command-\1>", re.DOTALL)


def truncate(s: str, n: int) -> str:
    if s is None:
        return ""
    if len(s) <= n:
        return s
    return s[:n] + f"\n\n…[truncated {len(s) - n} chars]…"


def fmt_ts(ts: str) -> str:
    if not ts:
        return ""
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return ts


def render_user_content(content) -> str:
    """User content is either a string or a list of {type, ...} blocks."""
    if isinstance(content, str):
        return content.strip()
    if not isinstance(content, list):
        return ""
    out_parts = []
    for c in content:
        if not isinstance(c, dict):
            continue
        t = c.get("type")
        if t == "text":
            out_parts.append((c.get("text") or "").strip())
        elif t == "tool_result":
            # Tool results posted back from the harness — render as a fenced block
            r = c.get("content")
            if isinstance(r, list):
                inner = []
                for rr in r:
                    if isinstance(rr, dict) and rr.get("type") == "text":
                        inner.append(rr.get("text", ""))
                    else:
                        inner.append(str(rr))
                text = "\n".join(inner)
            elif isinstance(r, str):
                text = r
            else:
                text = json.dumps(r) if r is not None else ""
            tid = c.get("tool_use_id", "")[-8:]
            out_parts.append(
                f"<details><summary><em>tool_result</em> · <code>…{tid}</code></summary>\n\n```\n{truncate(text, MAX_TOOL_OUTPUT)}\n```\n\n</details>"
            )
        elif t == "image":
            out_parts.append("_(image attachment)_")
        else:
            # Unknown — surface a tiny marker
            out_parts.append(f"_(user block: {t})_")
    return "\n\n".join(p for p in out_parts if p)


def render_assistant_content(content) -> str:
    """Assistant content is a list of {type:text|thinking|tool_use|...}."""
    if not isinstance(content, list):
        return str(content)
    out_parts = []
    for c in content:
        if not isinstance(c, dict):
            continue
        t = c.get("type")
        if t == "text":
            text = (c.get("text") or "").strip()
            if text:
                out_parts.append(truncate(text, MAX_TEXT_BLOCK))
        elif t == "thinking":
            # Render thinking blocks collapsed
            think = (c.get("thinking") or "").strip()
            if think:
                out_parts.append(
                    f"<details><summary><em>thinking</em></summary>\n\n{truncate(think, 8000)}\n\n</details>"
                )
        elif t == "tool_use":
            name = c.get("name", "?")
            tu_id = c.get("id", "")[-8:]
            inp = c.get("input") or {}
            try:
                inp_str = json.dumps(inp, indent=2, ensure_ascii=False)
            except Exception:
                inp_str = str(inp)
            inp_str = truncate(inp_str, MAX_TOOL_INPUT)
            out_parts.append(
                f"**🔧 {name}** · `…{tu_id}`\n```json\n{inp_str}\n```"
            )
        else:
            out_parts.append(f"_(assistant block: {t})_")
    return "\n\n".join(p for p in out_parts if p)


def is_pure_system_noise(text: str) -> bool:
    """User entries that are 100% harness-injected reminders, with no real user prose."""
    if not text:
        return False
    # Strip system-reminder tags
    stripped = re.sub(r"<system-reminder>.*?</system-reminder>", "", text, flags=re.DOTALL)
    stripped = LOCAL_CMD_RE.sub("", stripped)
    stripped = stripped.strip()
    if not stripped:
        return True
    # Common injected wrappers
    if stripped.startswith("Caveat:") and len(stripped) < 200:
        return True
    return False


def main():
    if len(sys.argv) < 3:
        print("usage: export-session.py <input.jsonl> <output.md>", file=sys.stderr)
        sys.exit(1)
    in_path = Path(sys.argv[1])
    out_path = Path(sys.argv[2])

    lines = []
    with in_path.open() as f:
        for line in f:
            try:
                obj = json.loads(line)
            except Exception:
                continue
            t = obj.get("type")
            if t in ("file-history-snapshot", "system", "attachment", "ai-title", "last-prompt"):
                continue
            if t not in ("user", "assistant"):
                continue
            lines.append(obj)

    md = []
    md.append(f"# Greenroom v2 — Session Export")
    md.append(f"_Transcript file: `{in_path.name}`  ·  {len(lines)} messages_")
    md.append("")
    md.append("> Generated by `scripts/export-session.py` from the Claude Code JSONL transcript.")
    md.append("> Tool inputs/outputs are truncated; thinking blocks are collapsed; pure harness-injected reminders are stripped.")
    md.append("")
    md.append("---")
    md.append("")

    for obj in lines:
        msg = obj.get("message") or {}
        role = msg.get("role")
        content = msg.get("content")
        ts = fmt_ts(obj.get("timestamp", ""))

        if role == "user":
            # First inspect content for tool_result blocks
            content_list = content if isinstance(content, list) else []
            has_tool_result = any(
                isinstance(c, dict) and c.get("type") == "tool_result" for c in content_list
            )
            rendered = render_user_content(content)
            if not has_tool_result:
                if isinstance(content, str) and is_pure_system_noise(content):
                    continue
                if isinstance(rendered, str) and is_pure_system_noise(rendered):
                    continue
            header = "Tool result" if has_tool_result and not any(
                isinstance(c, dict) and c.get("type") == "text" for c in content_list
            ) else "You"
            md.append(f"## 🧑 {header}" + (f"  · _{ts}_" if ts else ""))
            md.append("")
            md.append(rendered if rendered else "_(empty)_")
            md.append("")
            md.append("---")
            md.append("")
        elif role == "assistant":
            rendered = render_assistant_content(content)
            if not rendered.strip():
                continue
            md.append(f"## 🤖 Claude" + (f"  · _{ts}_" if ts else ""))
            md.append("")
            md.append(rendered)
            md.append("")
            md.append("---")
            md.append("")

    out_path.write_text("\n".join(md))
    print(f"wrote {out_path} ({out_path.stat().st_size:,} bytes, {len(lines):,} message records)")


if __name__ == "__main__":
    main()
