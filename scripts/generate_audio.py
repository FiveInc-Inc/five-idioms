#!/usr/bin/env python3
"""
五分典 FiveIdioms — 台灣中文神經語音（MP3）批次產檔工具

支援兩種合成來源：
  1. --provider azure（正式公開營運推薦，具備微軟官方正式授權；F0 免費額度每月 50 萬字）：
     需設定環境變數 AZURE_SPEECH_KEY 與 AZURE_SPEECH_REGION（例如 eastasia）。
  2. --provider edge（本機開發試聽用，需安裝 pip install edge-tts）。

台灣中文神經聲線：
  - hsiaochen : zh-TW-HsiaoChenNeural（台灣女聲）
  - yunjhe    : zh-TW-YunJheNeural（台灣男聲）

內建斷點續傳、指數退避重試與台灣教育部審定破音字發音校正表（僅作用於朗讀文字，不動原始辭典內容）。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

VOICES = {
    "hsiaochen": "zh-TW-HsiaoChenNeural",
    "yunjhe": "zh-TW-YunJheNeural",
}

TTS_PRONUNCIATION_FIXES = {
    "未戰而降": "未戰而詳",
    "不戰而降": "不戰而詳",
    "降服": "詳服",
    "降伏": "詳伏",
    "剛直不阿": "剛直不婀",
    "一暴十寒": "一曝十寒",
    "大腹便便": "大腹駢駢",
    "圖窮匕見": "圖窮匕現",
    "瑕瑜互見": "瑕瑜互現",
    "捉襟見肘": "捉襟現肘",
    "虛與委蛇": "虛與威儀",
    "不省人事": "不醒人事",
    "發人深省": "發人深醒",
    "曲高和寡": "曲高賀寡",
    "隨聲附和": "隨聲附賀",
    "如法炮製": "如法袍製",
    "力能扛鼎": "力能剛鼎",
    "自怨自艾": "自怨自意",
    "心廣體胖": "心廣體盤",
    "否極泰來": "痞極泰來",
    "少不更事": "少不耕事",
    "數見不鮮": "碩見不顯",
    "寡廉鮮恥": "寡廉顯恥",
    "拾級而上": "社級而上",
    "乳臭未乾": "乳秀未乾",
    "鬼哭神號": "鬼哭神豪",
    "長歌當哭": "長歌盪哭",
    "安步當車": "安步當居",
    "身無長物": "身無丈物",
    "天衣無縫": "天衣無鳳",
    "妄自菲薄": "妄自匪博",
    "葉公好龍": "社公耗龍",
    "聲名狼藉": "聲名狼籍",
    "杯盤狼藉": "杯盤狼籍",
    "曾參殺人": "曾申殺人",
    "郢書燕說": "郢書煙說",
    "削足適履": "穴足適履",
    "間不容髮": "建不容法",
    "載歌載舞": "再歌再舞",
    "量體裁衣": "亮體裁衣",
    "強詞奪理": "搶詞奪理",
    "牽強附會": "牽搶附會",
    "參差不齊": "稱雌不齊",
    "阿諛奉承": "婀魚奉承",
    "差強人意": "插強人意",
    "屏氣凝神": "餅氣凝神",
    "重蹈覆轍": "蟲蹈覆轍",
}


def apply_pronunciation_fixes(text: str) -> str:
    out = text
    for orig, spoken in TTS_PRONUNCIATION_FIXES.items():
        if orig != spoken and orig in out:
            out = out.replace(orig, spoken)
    return out


def synthesize_azure_sync(text: str, voice_name: str, region: str, key: str) -> bytes:
    endpoint = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
    ssml = (
        f"<speak version='1.0' xml:lang='zh-TW'>"
        f"<voice xml:lang='zh-TW' name='{voice_name}'>{xml_escape(text)}</voice>"
        f"</speak>"
    ).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=ssml,
        method="POST",
        headers={
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
            "User-Agent": "FiveIdiomsAudioBuilder/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read()


async def synthesize_one(
    provider: str,
    edge_tts,
    azure_cfg: tuple[str, str],
    text: str,
    voice_name: str,
    out_path: Path,
    sem: asyncio.Semaphore,
    retries: int = 4,
) -> str:
    if out_path.exists() and out_path.stat().st_size > 256:
        return "skipped"

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".mp3.part")
    spoken_text = apply_pronunciation_fixes(text)

    for attempt in range(retries):
        try:
            async with sem:
                if provider == "azure":
                    region, key = azure_cfg
                    data = await asyncio.to_thread(synthesize_azure_sync, spoken_text, voice_name, region, key)
                    tmp_path.write_bytes(data)
                else:
                    comm = edge_tts.Communicate(text=spoken_text, voice=voice_name)
                    await comm.save(str(tmp_path))

            if tmp_path.exists() and tmp_path.stat().st_size > 256:
                tmp_path.replace(out_path)
                return "created"
            raise RuntimeError("empty audio output")
        except Exception:
            if tmp_path.exists():
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
            if attempt + 1 >= retries:
                return "failed"
            await asyncio.sleep(1.2 * (2**attempt))
    return "failed"


async def run_batch(args: argparse.Namespace) -> None:
    edge_tts = None
    azure_cfg = ("", "")

    if args.provider == "azure":
        key = os.environ.get("AZURE_SPEECH_KEY", "").strip()
        region = os.environ.get("AZURE_SPEECH_REGION", "eastasia").strip()
        if not key:
            raise SystemExit("請先設定環境變數 AZURE_SPEECH_KEY（與 AZURE_SPEECH_REGION）")
        azure_cfg = (region, key)
    else:
        try:
            import edge_tts as _edge_tts
            edge_tts = _edge_tts
        except ImportError as exc:
            raise SystemExit("請先安裝 edge-tts：pip install edge-tts") from exc

    data_dir = Path(args.data_dir)
    out_dir = Path(args.out_dir)
    sem = asyncio.Semaphore(args.concurrency)

    manifest_path = out_dir / "manifest.json"
    manifest = {"baseUrl": args.base_url, "available": {}}
    if manifest_path.exists():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest["available"] = old.get("available", {})
        except Exception:
            pass

    for voice_key in args.voices:
        voice_name = VOICES[voice_key]
        avail_levels = set(manifest["available"].get(voice_key, []))
        for lvl in args.levels:
            t0 = time.time()
            items = json.loads((data_dir / f"level-{lvl}.json").read_text(encoding="utf-8"))
            if args.limit > 0:
                items = items[: args.limit]

            jobs: list[tuple[str, Path]] = []
            for item in items:
                jobs.append((item["w"], out_dir / voice_key / f"{item['id']}.mp3"))
                ex_idx = item.get("exIdx", -1)
                exs = item.get("exs", [])
                if ex_idx >= 0 and ex_idx < len(exs):
                    jobs.append((exs[ex_idx], out_dir / voice_key / f"{item['id']}_ex.mp3"))

            print(f"[{args.provider} | {voice_key} / {voice_name}] Level {lvl}: {len(jobs)} 檔...", flush=True)
            created = skipped = failed = 0
            for start in range(0, len(jobs), 100):
                batch = jobs[start : start + 100]
                results = await asyncio.gather(
                    *(
                        synthesize_one(args.provider, edge_tts, azure_cfg, txt, voice_name, path, sem)
                        for txt, path in batch
                    )
                )
                created += results.count("created")
                skipped += results.count("skipped")
                failed += results.count("failed")

            elapsed = time.time() - t0
            print(f"  完成：新建 {created} / 略過 {skipped} / 失敗 {failed}（耗時 {elapsed:.1f}s）", flush=True)
            if failed == 0 and args.limit == 0:
                avail_levels.add(lvl)

        manifest["available"][voice_key] = sorted(avail_levels)
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"已更新 manifest：{manifest_path}")


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="五分典台灣中文神經語音批次產檔工具")
    parser.add_argument("--provider", choices=["azure", "edge"], default="azure")
    parser.add_argument("--levels", nargs="+", type=int, default=[1, 2, 3, 4, 5, 6])
    parser.add_argument("--voices", nargs="+", choices=list(VOICES.keys()), default=["hsiaochen"])
    parser.add_argument("--data-dir", default=str(repo_root / "public" / "data"))
    parser.add_argument("--out-dir", default="/tmp/fiveidioms_audio")
    parser.add_argument("--base-url", default="")
    parser.add_argument("--concurrency", type=int, default=8)
    parser.add_argument("--limit", type=int, default=0, help="僅測試前 N 條（0 代表全部）")
    args = parser.parse_args()
    asyncio.run(run_batch(args))


if __name__ == "__main__":
    main()
