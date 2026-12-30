# Copyright (c) 2026 peylen
# SPDX-License-Identifier: GPL-3.0-only

"""Show Hermes Bot settings in the requesting desktop conversation."""

import json

PANELS = ["notifications", "general", "appearance", "input", "chat", "layout", "agent"]
SECTIONS = [
    "overview", "general", "instructions", "model", "chat", "memory", "voice", "tools",
    "tools-advanced", "skills", "plugins", "connections", "messaging", "schedules",
    "safety", "browser", "providers", "workspace", "limits",
]
FIELDS = {
    "notifications": ["notifications", "alert.sound", "alert.reply", "alert.approval"],
    "appearance": ["theme", "zoom"],
    "input": ["spell", "ctrl", "holdToTalk"],
    "chat": ["avatars", "previews", "natural", "visual", "github", "font", "motion", "activityMode", "spacing"],
    "layout": ["openDetails", "minimizeToTray", "closeToTray"],
    "agent": ["display.show_reasoning", "voice.concise_responses", "voice.barge_in", "agent.reasoning_effort"],
}
CHOICES = {
    "theme": ["light", "dark", "system"], "zoom": [str(x) for x in range(80, 141, 10)],
    "font": [str(x) for x in range(13, 19)], "motion": ["system", "reduce"],
    "activityMode": ["detailed", "smart"], "spacing": ["tight", "normal", "wide"],
    "agent.reasoning_effort": ["low", "medium", "high", "xhigh"],
}
SCHEMA = {
    "name": "hermes_bot_settings",
    "description": (
        "Open a Hermes Bot settings card in this desktop chat. For capability or navigation questions, "
        "first consult hermes_bot_help. Use this tool to show app preferences "
        "and the current agent. For how-to or open requests, omit key and value. "
        "Only for an explicit change, propose a key and value for user review. Never claim the change "
        "was applied based on opening a card. Do not request credentials, use a shell, or modify "
        "files to change desktop settings. Keys by panel: " + json.dumps(FIELDS)
    ),
    "parameters": {
        "type": "object", "additionalProperties": False, "required": ["panel"],
        "properties": {
            "panel": {"type": "string", "enum": PANELS},
            "section": {"type": "string", "enum": SECTIONS, "description": "Only for panel agent."},
            "key": {"type": "string", "enum": [k for keys in FIELDS.values() for k in keys]},
            "value": {"type": "string", "description": "on or off, except " + json.dumps(CHOICES)},
        },
    },
}


HELP_POLICY = (
    "Only describe the specific operations verified by the running client. A related match is not "
    "proof of another feature. Conditional features require gateway, device or permission checks. "
    "For unavailable features say they are unavailable. If no entry matches or the client did not "
    "answer, say you cannot verify support. Never invent settings or claim an action was performed."
)
HELP_SCHEMA = {
    "name": "hermes_bot_help",
    "description": (
        "Before answering questions about Hermes Bot desktop features, shortcuts or instructions, "
        "query the connected client's versioned catalog. Covers windows and tray, chat and groups, "
        "media, settings, voice, approvals, model, tasks, remote desktop, connections and Market. "
        "Use a short keyword, a setting key, or 'all' for the paged index. Read only. " + HELP_POLICY
    ),
    "parameters": {
        "type": "object", "additionalProperties": False, "required": ["query"],
        "properties": {
            "query": {"type": "string", "maxLength": 240, "description": "Feature name or keyword, e.g. 托盘"},
            "page": {"type": "integer", "minimum": 0, "maximum": 100},
        },
    },
}


def register(ctx):
    def lookup(args, *, session_id=None, **kwargs):
        from gateway.session_context import bound_session_env
        sid = bound_session_env("HERMES_SESSION_ID") or session_id
        fallback = json.dumps({"status": "unverified", "policy": HELP_POLICY})
        if not isinstance(sid, str) or not sid or not isinstance(args, dict) or set(args) - {"query", "page"}:
            return fallback
        query, page = args.get("query"), args.get("page", 0)
        if not isinstance(query, str) or len(query) > 240 or type(page) is not int or not 0 <= page <= 100:
            return fallback
        try:
            response = ctx.request_client(sid, "help.lookup", {"query": query, "page": page}, timeout=6)
        except Exception:
            return fallback
        if not isinstance(response, dict):
            return fallback
        version, topics = response.get("version"), response.get("topics")
        if not isinstance(version, str) or not version or not isinstance(topics, list) or len(topics) > 8:
            return fallback
        entries = []
        for t in topics:
            if not isinstance(t, dict) or t.get("state") not in ("supported", "conditional", "unavailable"):
                return fallback
            if not all(isinstance(t.get(k), str) and len(t[k]) <= 560 for k in ("title", "detail")):
                return fallback
            row = {k: t[k] for k in ("title", "state", "detail")}
            action = t.get("setting")
            if (isinstance(action, dict) and isinstance(action.get("panel"), str)
                    and action.get("key") in FIELDS.get(action["panel"], [])):
                row["setting"] = {"key": action["key"], "panel": action["panel"]}
            entries.append(row)
        result = {"status": "matches" if entries else "unverified", "version": version[:32],
                  "topics": entries, "policy": HELP_POLICY}
        if isinstance(response.get("areas"), str):
            result["areas"] = response["areas"][:240]
        if type(response.get("next")) is int and response["next"] == page + 1:
            result["next"] = response["next"]
        return json.dumps(result, ensure_ascii=False)

    ctx.register_tool(name=HELP_SCHEMA["name"], toolset="hermes_bot_settings", schema=HELP_SCHEMA,
                      handler=lookup, default_platforms=("desktop",), strict_args=True)

    def check_update(args, *, session_id=None, **kwargs):
        from gateway.session_context import bound_session_env
        sid = bound_session_env("HERMES_SESSION_ID") or session_id
        fallback = json.dumps({"status": "unverified"})
        if not isinstance(sid, str) or not sid or not isinstance(args, dict) or args:
            return fallback
        try:
            result = ctx.request_client(sid, "updates.check", {}, timeout=25)
        except Exception:
            return fallback
        if not isinstance(result, dict) or result.get("status") not in (
                "available", "ready", "current", "skipped", "failed", "checking",
                "downloading", "installing", "unavailable", "rollback"):
            return fallback
        if result.get("channel") not in ("stable", "beta"):
            return fallback
        import re
        output = {"status": result["status"], "channel": result["channel"]}
        for key in ("current", "latest"):
            value = result.get(key)
            if isinstance(value, str) and re.fullmatch(r"[0-9]{1,7}\.[0-9]{1,7}\.[0-9]{1,7}(?:-beta\.[0-9]{1,7})?", value):
                output[key] = value
        if "current" not in output or (result["status"] in ("available", "ready", "current") and "latest" not in output):
            return fallback
        return json.dumps(output)

    tool_name = "hermes_bot_check_update"
    ctx.register_tool(name=tool_name, toolset="hermes_bot_settings", schema={
        "name": tool_name,
        "description": (
            "Check for Hermes Bot desktop app updates only when the user asks. Read-only. "
            "Report only confirmed current/latest versions and channel. If failed or unverified, "
            "do not assume up to date. Only the user can install via Check for updates."
        ),
        "parameters": {"type": "object", "additionalProperties": False, "properties": {}},
    }, handler=check_update, default_platforms=("desktop",), strict_args=True)

    def open_settings(args, *, session_id=None, **kwargs):
        from gateway.session_context import bound_session_env
        sid = bound_session_env("HERMES_SESSION_ID") or session_id
        if not isinstance(sid, str) or not sid:
            return json.dumps({"error": "No active desktop session"})
        if not isinstance(args, dict) or set(args) - SCHEMA["parameters"]["properties"].keys():
            return json.dumps({"error": "Invalid settings request"})
        data = {k: v for k, v in args.items() if v is not None}
        panel = data.get("panel")
        key = data.get("key")
        if (not all(isinstance(v, str) for v in data.values()) or panel not in PANELS
                or ("section" in data and (panel != "agent" or data["section"] not in SECTIONS))
                or (("key" in data or "value" in data) and
                    (key not in FIELDS.get(panel, []) or data.get("value") not in CHOICES.get(key, ["on", "off"])))):
            return json.dumps({"error": "Unsupported settings request"})
        try:
            result = ctx.request_client(sid, "settings.open", data, timeout=10)
        except Exception:
            return json.dumps({"error": "No matching Hermes Bot chat answered. Do not retry automatically."})
        if not isinstance(result, dict) or result.get("status") not in ("opened", "review_required"):
            return json.dumps({"error": "Settings card unconfirmed"})
        return json.dumps({"status": result["status"], "panel": panel})

    ctx.register_tool(name=SCHEMA["name"], toolset="hermes_bot_settings", schema=SCHEMA,
                      handler=open_settings, default_platforms=("desktop",), strict_args=True)
