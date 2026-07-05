"""
Dev 啟動器 —— 等同 `uvicorn main:app --host 127.0.0.1 --port 8791 --reload`，
但在建立事件迴圈之前先把 uvicorn 的 loop factory 換成 ProactorEventLoop。

為什麼要這支（抄自 AI NOTE，是真坑）
------------------------------------
Windows 上 claude_agent_sdk 透過 anyio.open_process → asyncio.create_subprocess_exec
spawn claude.exe，這只在 ProactorEventLoop 上能跑。

uvicorn 的 --reload 會把 use_subprocess 翻成 True，導致它改用 SelectorEventLoop，
於是 spawn 子行程時噴 NotImplementedError。

在 main.py 裡 patch 太晚 —— Server.run() 在 import ASGI app 之前就先取 loop factory。
所以 patch 必須發生在這個啟動器行程裡，趕在 uvicorn.run(...) 之前。

用法：
    .venv\\Scripts\\python.exe -X utf8 run_dev.py
"""
from __future__ import annotations

import asyncio
import sys


def _force_proactor_loop_factory() -> None:
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())
    import uvicorn.loops.asyncio as _u_asyncio
    _u_asyncio.asyncio_loop_factory = (
        lambda use_subprocess=False: asyncio.ProactorEventLoop
    )


if sys.platform == "win32":
    _force_proactor_loop_factory()


import uvicorn  # noqa: E402 — 必須在 patch 之後 import


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8791, reload=True)
