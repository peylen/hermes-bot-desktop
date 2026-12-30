"""Exercise the standalone gateway plugin without requiring a live account."""
import json
import runpy
import sys
import types
from pathlib import Path

env = types.ModuleType("gateway.session_context")
env.bound_session_env = lambda name: "isolated"
sys.modules["gateway.session_context"] = env


class Fixture:
    def __init__(self):
        self.tools = {}
        self.requests = []

    def register_tool(self, name, handler, **kwargs):
        self.tools[name] = handler

    def request_client(self, sid, name, payload, timeout):
        self.requests.append((sid, name, payload))
        return {"status": "available", "current": "0.17.0", "latest": "0.17.1",
                "channel": "stable", "private": "must be removed"}


host = Fixture()
runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins" / "hermes-bot-settings" / "__init__.py"))["register"](host)
check = host.tools["hermes_bot_check_update"]
assert json.loads(check({"install": True}))["status"] == "unverified"
assert host.requests == []
assert json.loads(check({})) == {"status": "available", "channel": "stable", "current": "0.17.0", "latest": "0.17.1"}
assert host.requests == [("isolated", "updates.check", {})]
print("Read-only plugin API OK")
