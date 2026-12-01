#!/usr/bin/env python3
"""
五分典 FiveIdioms — 透過 Cloudflare R2 REST API 高速並行上傳音檔

僅需 CLOUDFLARE_ACCOUNT_ID 與 CLOUDFLARE_API_TOKEN（不需額外建立 R2 S3 Keys）：
  1. 並行上傳所有 .mp3 檔案至指定 R2 Bucket（Cache-Control: public, max-age=31536000, immutable）
  2. 先讀取 R2 上既有的 manifest.json（若存在），與本次新完成的級別聯集合併後寫回 manifest.json
     （確保先傳 L1、後傳 L2–L6 或另傳男聲時不會覆蓋先前已上線的級別！）
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


def r2_url(account_id: str, bucket: str, key: str) -> str:
    quoted = urllib.parse.quote(key, safe="/")
    return f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets/{bucket}/objects/{quoted}"


def fetch_remote_manifest(account_id: str, token: str, bucket: str) -> dict:
    req = urllib.request.Request(
        r2_url(account_id, bucket, "manifest.json"),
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
    retries: int = 4,
) -> tuple[str, bool, str]:
    url = r2_url(account_id, bucket, key)
    last_err = ""
    for attempt in range(retries):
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
        except Exception as exc:
            last_err = f"{type(exc).__name__}: {exc}"
        time.sleep(1.0 * (2**attempt))
    return key, False, last_err


def main() -> None:
    parser = argparse.ArgumentParser(description="透過 Cloudflare API 並行上傳五分典音檔至 R2")
    parser.add_argument("--audio-dir", required=True)
    parser.add_argument("--bucket", default="five-idioms-audio")
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args()

    account_id = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not account_id or not token:
        raise SystemExit("缺少環境變數 CLOUDFLARE_ACCOUNT_ID 或 CLOUDFLARE_API_TOKEN")

    audio_dir = Path(args.audio_dir)
    if not audio_dir.exists():
        raise SystemExit(f"找不到音檔目錄：{audio_dir}")

    mp3_files = sorted(audio_dir.rglob("*.mp3"))
    print(f"準備並行上傳 {len(mp3_files)} 個 MP3 至 R2 Bucket ({args.bucket})...", flush=True)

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
        )

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        for key, ok, err in pool.map(upload_file, mp3_files):
            if ok:
                ok_count += 1
            else:
                failed.append((key, err))

    elapsed = time.time() - t0
    print(f"MP3 上傳完成：成功 {ok_count} / 失敗 {len(failed)}（耗時 {elapsed:.1f}s）", flush=True)
    if failed:
        for k, e in failed[:5]:
            print(f"  ❌ {k}: {e}", file=sys.stderr)
        raise SystemExit(1)

    # 合併遠端既有的 manifest.json 與本次新產生的 manifest.json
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
        )
        if not ok:
            raise SystemExit(f"上傳 manifest.json 失敗：{err}")
        print(f"✅ 已合併並更新 R2 manifest.json：{merged_manifest}", flush=True)


if __name__ == "__main__":
    main()
