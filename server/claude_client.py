"""
本機 Claude 訂閱呼叫層 —— 抄自 AI NOTE 的 claude_code_client.py，砍掉知識管理專案才需要的
ai_mode / custom_api 分支與 app.config 相依，只留純訂閱路徑。

走 Claude Agent SDK，背後 spawn 本機 `claude` CLI（Max/Pro 訂閱的 OAuth 登入），不需 API key。

對外介面：
  is_available()   -> bool                  CLI 是否可叫得到
  run_once(...)    -> str                    一次性（寫整段、壓摘要用）
  run_stream(...)  -> AsyncIterator[str]     串流（前端打字機效果用）
"""
from __future__ import annotations

import logging
import shutil
from typing import AsyncIterator

from claude_agent_sdk import (
    query,
    ClaudeAgentOptions,
    AssistantMessage,
    ResultMessage,
    TextBlock,
)

logger = logging.getLogger("novel.claude")


def is_available() -> bool:
    """本機 claude CLI 是否在 PATH（Agent SDK 必須）。"""
    return shutil.which("claude") is not None


def _opts(system: str | None, model: str | None) -> ClaudeAgentOptions:
    return ClaudeAgentOptions(
        system_prompt=system,
        model=model,
        allowed_tools=[],   # 關掉所有 agentic 工具：只要它寫字，不要它動檔案
        max_turns=1,
    )


async def run_once(
    prompt: str,
    *,
    system: str | None = None,
    model: str | None = None,
) -> str:
    """一次性查詢，回完整文字。失敗丟例外，由呼叫端決定怎麼降級。"""
    parts: list[str] = []
    try:
        async for msg in query(prompt=prompt, options=_opts(system, model)):
            if isinstance(msg, AssistantMessage):
                for block in msg.content:
                    if isinstance(block, TextBlock):
                        parts.append(block.text)
            elif isinstance(msg, ResultMessage) and msg.is_error:
                raise RuntimeError(
                    f"Claude CLI 回報錯誤：{msg.errors or msg.result}"
                )
    except Exception as exc:
        # SDK 的 CLIConnectionError 常包一個 __str__ 為空的 OSError，
        # 印出完整 cause 才看得到真正的 spawn 失敗原因。
        cause = exc.__cause__
        logger.error(
            "[run_once] %s: %r | cause=%s: %r",
            type(exc).__name__, exc,
            type(cause).__name__ if cause else None, cause,
            exc_info=True,
        )
        raise
    return "".join(parts)


async def run_stream(
    prompt: str,
    *,
    system: str | None = None,
    model: str | None = None,
    history: list[dict] | None = None,
) -> AsyncIterator[str]:
    """串流查詢，逐塊 yield 文字。

    Agent SDK 的 query() 是一次性無狀態的，所以把前面幾輪對話序列化進 prompt。
    """
    full_prompt = prompt
    if history:
        turns = [
            f"[{'使用者' if m.get('role') == 'user' else '助理'}]：{m.get('content', '')}"
            for m in history
            if m.get("role") in ("user", "assistant") and m.get("content")
        ]
        if turns:
            full_prompt = (
                "（前次對話）\n"
                + "\n".join(turns)
                + "\n\n（本次內容）\n"
                + prompt
            )

    async for msg in query(prompt=full_prompt, options=_opts(system, model)):
        if isinstance(msg, AssistantMessage):
            for block in msg.content:
                if isinstance(block, TextBlock):
                    yield block.text
        elif isinstance(msg, ResultMessage) and msg.is_error:
            raise RuntimeError(
                f"Claude CLI 回報錯誤：{msg.errors or msg.result}"
            )
