#!/usr/bin/env python3
"""
五分典 FiveIdioms — 透過 Cloudflare R2 REST API 穩定節流上傳與續傳工具

特性：
  - 僅需 CLOUDFLARE_ACCOUNT_ID 與 CLOUDFLARE_API_TOKEN（免額外 R2 S3 金鑰）。
  - 內建 R2 既有清單查詢（list_r2_keys）：自動跳過已存在 R2 的音檔，避免重複上傳與重複合成。
  - 內建平滑節流器（預設 3.5 req/s，低於 Cloudflare v4 API 1,200 req / 5 min 限制）與 HTTP 429 退避重試。
  - 最後自動讀取並聯集合併 R2 既有的 manifest.json，保證分批上傳不會覆蓋既有級別或聲線。
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class RateLimiter:
    def __init__(self, max_rps: float) -> None:
        self.interval = 1.0 / max(0.2, max_rps)
        self._lock = threading.Lock()
        self._next_allowed = 0.0

    def wait(self) -> None:
        with self._lock:
            now = time.monotonic()
            if now < self._next_allowed:
                sleep_for = self._next_allowed - now
                self._next_allowed += self.interval
            else:
                sleep_for = 0.0
                self._next_allowed = now + self.interval
        if sleep_for > 0:
            time.sleep(sleep_for)


def r2_object_url(account_id: str, bucket: str, key: str) -> str:
    quoted = urllib.parse.quote(key, safe="/")
    return f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets/{bucket}/objects/{quoted}"


def list_r2_keys(account_id: str, token: str, bucket: str, prefix: str = "") -> set[str]:
    keys: set[str] = set()
    cursor = ""
    while True:
        params: dict[str, str] = {"per_page": "1000"}
        if prefix:
            params["prefix"] = prefix
        if cursor:
            params["cursor"] = cursor
        qs = urllib.parse.urlencode(params)
        url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets/{bucket}/objects?{qs}"
        req = urllib.request.Request(url, method="GET", headers={"Authorization": f"Bearer {token}"})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            print(f"警告：讀取 R2 既有清單失敗 ({exc})，將略過預先比對。", file=sys.stderr, flush=True)
            break

        result = data.get("result") or []
        for obj in result:
            k = obj.get("key")
            if k:
                keys.add(k)

        info = data.get("result_info") or {}
        if info.get("is_truncated") and info.get("cursor"):
            cursor = info["cursor"]
        else:
            break
    return keys


def fetch_remote_manifest(account_id: str, token: str, bucket: str) -> dict:
    req = urllib.request.Request(
        r2_object_url(account_id, bucket, "manifest.json"),
        method="GET",
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return {"baseUrl": "", "available": {}}


def put_object(
    account_id: str,
    token: str,
    bucket: str,
    key: str,
    data: bytes,
    content_type: str,
    cache_control: str,
    limiter: RateLimiter,
    retries: int = 8,
) -> tuple[str, bool, str]:
    url = r2_object_url(account_id, bucket, key)
    last_err = ""
    for attempt in range(retries):
        limiter.wait()
        req = urllib.request.Request(
            url,
            data=data,
            method="PUT",
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": content_type,
                "Cache-Control": cache_control,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                if 200 <= resp.status < 300:
                    return key, True, ""
                last_err = f"HTTP {resp.status}"
        except urllib.error.HTTPError as exc:
            last_err = f"HTTP {exc.code} {exc.reason}"
            if exc.code in (401, 403):
                return key, False, last_err
            if exc.code == 429:
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                delay = float(retry_after) if (retry_after and retry_after.isdigit()) else min(60.0, 5.0 * (attempt + 1))
                time.sleep(delay)
                continue
        except Exception as exc:
            last_err = f"{type(exc).__name__}: {exc}"
        time.sleep(min(30.0, 1.5 * (2**attempt)))
    return key, False, last_err


def main() -> None:
    parser = argparse.ArgumentParser(description="透過 Cloudflare API 節流續傳五分典音檔至 R2")
    parser.add_argument("--audio-dir", default="")
    parser.add_argument("--bucket", default="five-idioms-audio")
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--max-rps", type=float, default=3.5, help="每秒最大請求數（低於 Cloudflare 4 req/s 門檻）")
    parser.add_argument("--list-only", action="store_true", help="僅列出 R2 既有檔案清單並寫入 --out-keys")
    parser.add_argument("--out-keys", default="", help="輸出 R2 既有鍵值清單檔案路徑")
    parser.add_argument("--force", action="store_true", help="強制覆蓋已存在於 R2 的檔案")
    args = parser.parse_args()

    account_id = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not account_id or not token:
        raise SystemExit("缺少環境變數 CLOUDFLARE_ACCOUNT_ID 或 CLOUDFLARE_API_TOKEN")

    existing_keys = list_r2_keys(account_id, token, args.bucket)
    print(f"R2 ({args.bucket}) 目前已有 {len(existing_keys)} 個物件。", flush=True)

    if args.out_keys:
        out_p = Path(args.out_keys)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text("\n".join(sorted(existing_keys)) + ("\n" if existing_keys else ""), encoding="utf-8")
        print(f"已輸出既有鍵值清單：{out_p}", flush=True)

    if args.list_only:
        return

    if not args.audio_dir:
        raise SystemExit("請提供 --audio-dir")

    audio_dir = Path(args.audio_dir)
    if not audio_dir.exists():
        raise SystemExit(f"找不到音檔目錄：{audio_dir}")

    all_mp3 = sorted(audio_dir.rglob("*.mp3"))
    to_upload = [
        p for p in all_mp3 if args.force or p.relative_to(audio_dir).as_posix() not in existing_keys
    ]
    skipped = len(all_mp3) - len(to_upload)
    print(
        f"準備上傳 {len(to_upload)} 個 MP3（略過已存在於 R2 之 {skipped} 檔，節流 {args.max_rps} req/s）...",
        flush=True,
    )

    limiter = RateLimiter(args.max_rps)
    t0 = time.time()
    ok_count = 0
    failed: list[tuple[str, str]] = []

    def upload_file(path: Path) -> tuple[str, bool, str]:
        rel = path.relative_to(audio_dir).as_posix()
        return put_object(
            account_id,
            token,
            args.bucket,
            rel,
            path.read_bytes(),
            "audio/mpeg",
            "public, max-age=31536000, immutable",
            limiter,
        )

    if to_upload:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            for idx, (key, ok, err) in enumerate(pool.map(upload_file, to_upload), start=1):
                if ok:
                    ok_count += 1
                else:
                    failed.append((key, err))
                if idx % 200 == 0 or idx == len(to_upload):
                    print(f"  進度：{idx}/{len(to_upload)}（成功 {ok_count} / 失敗 {len(failed)}）", flush=True)

    elapsed = time.time() - t0
    print(f"MP3 上傳完成：成功 {ok_count} / 略過 {skipped} / 失敗 {len(failed)}（耗時 {elapsed:.1f}s）", flush=True)
    if failed:
        for k, e in failed[:5]:
            print(f"  ❌ {k}: {e}", file=sys.stderr)
        raise SystemExit(1)

    local_manifest_path = audio_dir / "manifest.json"
    if local_manifest_path.exists():
        local_manifest = json.loads(local_manifest_path.read_text(encoding="utf-8"))
        remote_manifest = fetch_remote_manifest(account_id, token, args.bucket)
        merged_avail: dict[str, list[int]] = {}
        all_voices = set(remote_manifest.get("available", {}).keys()) | set(local_manifest.get("available", {}).keys())
        for v in sorted(all_voices):
            lvls = set(remote_manifest.get("available", {}).get(v, [])) | set(local_manifest.get("available", {}).get(v, []))
            merged_avail[v] = sorted(lvls)

        merged_manifest = {
            "baseUrl": "",
            "available": merged_avail,
        }
        payload = (json.dumps(merged_manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        _, ok, err = put_object(
            account_id,
            token,
            args.bucket,
            "manifest.json",
            payload,
            "application/json; charset=utf-8",
            "public, max-age=300",
            limiter,
        )
        if not ok:
            raise SystemExit(f"上傳 manifest.json 失敗：{err}")
        print(f"✅ 已合併並更新 R2 manifest.json：{merged_manifest}", flush=True)


if __name__ == "__main__":
    main()
