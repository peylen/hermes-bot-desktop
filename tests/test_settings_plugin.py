"""Run from the neighbouring Hermes checkout with pytest and an isolated profile."""
import asyncio
import json
import runpy

import pytest
from pathlib import Path
import shutil


def test_settings_plugin(tmp_path, monkeypatch):
    from gateway import session_plugin_rpc
    from hermes_cli import plugins
    from tools.registry import registry

    home = tmp_path / "profile"
    name = "hermes-bot-settings"
    tool = "hermes_bot_settings"
    shutil.copytree(Path(__file__).resolve().parents[1] / "plugins" / name, home / "plugins" / name)
    (home / "config.yaml").write_text("plugins:\n  enabled: [hermes-bot-settings]\n", encoding="utf-8")
    bundled = tmp_path / "bundled"
    bundled.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(plugins, "get_bundled_plugins_dir", lambda: bundled)
    requests = []

    def ask(sid, params, *, timeout):
        requests.append((sid, params))
        return {"ok": True, "value": {"status": "opened", "extra": "not-for-model"}}

    monkeypatch.setattr(session_plugin_rpc, "ask_session_client", ask)
    manager = plugins.PluginManager()
    manager.discover_and_load()
    assert tool in manager._plugin_tool_names
    handler = registry.get_entry(tool, scope=manager.scope_key).handler
    result = json.loads(handler({"panel": "notifications"}, session_id="chat-a"))
    assert result == {"status": "opened", "panel": "notifications"}
    assert requests == [("chat-a", {"plugin": name, "name": "settings.open", "payload": {"panel": "notifications"}})]
    for bad in [
        {"panel": "agent", "profile": "someone-else"},
        {"panel": "notifications", "key": "notifications", "value": "unsafe"},
        {"panel": "agent", "key": "approvals.mode", "value": "off"},
        {"panel": "agent", "session_id": "chat-b"},
    ]:
        assert "error" in json.loads(handler(bad, session_id="chat-a"))
    assert len(requests) == 1
    lookup = registry.get_entry("hermes_bot_help", scope=manager.scope_key).handler
    assert json.loads(lookup({"query": "托盘", "profile": "other"}, session_id="chat-a"))["status"] == "unverified"
    assert len(requests) == 1
    assert json.loads(lookup({"query": "托盘"}, session_id="chat-a"))["status"] == "unverified"
    assert requests[-1][1]["name"] == "help.lookup"
    intent = {"panel": "chat", "key": "visual", "value": "on"}
    assert json.loads(handler(intent, session_id="chat-a"))["panel"] == "chat"
    assert requests[-1][1]["payload"] == intent
    assert "error" in json.loads(handler({**intent, "value": "run"}, session_id="chat-a"))


@pytest.mark.asyncio
async def test_round_trip_via_hermes_authority(tmp_path, monkeypatch):
    from gateway import run_api
    from hermes_cli.plugins import PluginContext, PluginManager, PluginManifest
    from tests.gateway.test_onboarding_on_the_authority import _desktop, _request
    from tests.waiting import async_wait_until
    from tools.registry import registry

    room = await _desktop(tmp_path, monkeypatch, [])
    monkeypatch.setattr(run_api, "_ACTIVE_RUNNER", room.authority.runner)
    manager = PluginManager()
    ctx = PluginContext(PluginManifest(name="hermes-bot-settings"), manager)
    plugin = Path(__file__).resolve().parents[1] / "plugins/hermes-bot-settings/__init__.py"
    try:
        runpy.run_path(str(plugin))["register"](ctx)
        handler = registry.get_entry("hermes_bot_settings", scope=manager.scope_key).handler
        response = await _request(room, 1, "session.create", {"source":"desktop", "request_id":"settings-test"})
        sid = response["result"]["stored_session_id"]
        await _request(room, 2, "session.resume", {"session_id":sid})
        pending = asyncio.create_task(asyncio.to_thread(handler, {"panel":"agent", "section":"memory"}, session_id=sid))

        def frame():
            return next((f for f in room.transport.frames if f.get("method") == "plugin.request"), None)

        await async_wait_until(frame, timeout=8)
        wire = frame()
        assert wire["params"] == {"plugin":"hermes-bot-settings", "name":"settings.open",
                                   "session_id":sid, "payload":{"panel":"agent", "section":"memory"}}
        await room.connection.dispatch({"jsonrpc":"2.0", "id":wire["id"],
                                        "result":{"ok":True, "value":{"status":"opened"}}})
        assert json.loads(await pending) == {"status":"opened","panel":"agent"}
        lookup = registry.get_entry("hermes_bot_help", scope=manager.scope_key).handler
        check = asyncio.create_task(asyncio.to_thread(lookup, {"query":"托盘"}, session_id=sid))
        def help_frame():
            return next((f for f in room.transport.frames if f.get("method") == "plugin.request"
                         and f.get("params", {}).get("name") == "help.lookup"), None)
        await async_wait_until(help_frame, timeout=8)
        request = help_frame()
        assert request["params"]["payload"] == {"query":"托盘", "page":0}
        row = {"title":"最小化到系统托盘", "state":"supported", "detail":"设置 → 通用"}
        await room.connection.dispatch({"jsonrpc":"2.0","id":request["id"],
            "result":{"ok":True,"value":{"version":"0.15.0","topics":[{**row,"extra":"ignored"}]}}})
        assert json.loads(await check)["topics"] == [row]
    finally:
        await room.connection.close()
