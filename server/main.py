"""
AI Novel Edit —— 極薄本機後端。

唯一的工作：收前端的 prompt → 轉給本機 Claude 訂閱 → 把文字串回去。
沒有資料庫、沒有 worker、沒有 Docker。小說資料留在前端 IndexedDB。

啟動（Windows 必須走 run_dev.py，不要直接 uvicorn —— 見 run_dev.py 說明）：
    .venv\\Scripts\\python.exe -X utf8 run_dev.py
"""
from __future__ import annotations

import json
import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import claude_client

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("novel.api")

# 可用環境變數 NOVEL_CLAUDE_MODEL 覆寫，不用改碼
DEFAULT_MODEL = os.environ.get("NOVEL_CLAUDE_MODEL", "claude-sonnet-5")

app = FastAPI(title="AI Novel Edit backend", version="0.1.0")

# 前端 Vite dev server 的來源。改埠的話這裡也要加。
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5273", "http://127.0.0.1:5273",
        "http://localhost:4173", "http://127.0.0.1:4173",  # vite preview
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


class GenReq(BaseModel):
    prompt: str
    system: str | None = None
    model: str | None = None
    history: list[dict] | None = None


@app.get("/health")
async def health():
    """前端啟動時打這支，判斷 Claude CLI 在不在、要不要顯示降級提示。"""
    return {
        "ok": True,
        "claude_available": claude_client.is_available(),
        "default_model": DEFAULT_MODEL,
    }


@app.post("/generate")
async def generate(req: GenReq):
    """一次性生成（壓章節摘要、批次評估這類不需要打字機效果的）。"""
    text = await claude_client.run_once(
        req.prompt, system=req.system, model=req.model or DEFAULT_MODEL,
    )
    return {"text": text}


@app.post("/stream")
async def stream(req: GenReq):
    """串流生成（SSE）。每塊文字一行 `data: {"text": "..."}`，結尾 `data: [DONE]`。"""
    async def event_gen():
        try:
            async for chunk in claude_client.run_stream(
                req.prompt,
                system=req.system,
                model=req.model or DEFAULT_MODEL,
                history=req.history,
            ):
                if chunk:
                    yield f"data: {json.dumps({'text': chunk}, ensure_ascii=False)}\n\n"
        except Exception as exc:
            logger.exception("stream 失敗")
            yield f"data: {json.dumps({'error': str(exc)}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
