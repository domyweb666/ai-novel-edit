"""一次性煙霧測試：確認本機 Claude 訂閱真的能寫字。跑完可刪。"""
import asyncio
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

import claude_client


async def main():
    print("claude CLI 可用:", claude_client.is_available())
    print("--- 串流測試 ---")
    async for chunk in claude_client.run_stream(
        "用一句話證明你在運作，回覆繁體中文。",
        system="你是小說寫作助手。",
        model="claude-sonnet-4-6",
    ):
        print(chunk, end="", flush=True)
    print("\n--- 結束 ---")


asyncio.run(main())
