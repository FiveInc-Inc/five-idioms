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
import urllib.error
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
    "百發百中": "百發百仲",
    "雀屏中選": "雀屏仲選",
    "正中下懷": "正仲下懷",
    "日薄西山": "日博西山",
    "臨深履薄": "臨深履博",
    "休戚與共": "休七與共",
}

# 微軟 Azure zh-TW SSML 原生支援注音符號（Bopomofo）之 <phoneme alphabet="sapi"> 精準發音微調
SSML_PHONEME_OVERRIDES = {
    "百折不撓": '<prosody rate="-6%">百<phoneme alphabet="sapi" ph="ㄓㄜˊ">折</phoneme>不<phoneme alphabet="sapi" ph="ㄋㄠˊ">撓</phoneme></prosody>',
    "休戚相關": '<prosody rate="-5%"><phoneme alphabet="sapi" ph="ㄒㄧㄡ ㄑㄧ ㄒㄧㄤ ㄍㄨㄢ">休戚相關</phoneme></prosody>',
}


def apply_pronunciation_fixes(text: str) -> str:
    out = text
    for orig, spoken in TTS_PRONUNCIATION_FIXES.items():
        if orig != spoken and orig in out:
            out = out.replace(orig, spoken)
    return out


def build_azure_ssml_body(text: str) -> str:
    escaped = xml_escape(text)
    for orig, ssml_frag in SSML_PHONEME_OVERRIDES.items():
        orig_esc = xml_escape(orig)
        if orig_esc in escaped:
            escaped = escaped.replace(orig_esc, ssml_frag)
    return escaped


def synthesize_azure_sync(text: str, voice_name: str, region: str, key: str) -> bytes:
    endpoint = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
    body = build_azure_ssml_body(text)
    ssml = (
        f"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-TW'>"
        f"<voice xml:lang='zh-TW' name='{voice_name}'>{body}</voice>"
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
    retries: int = 6,
) -> tuple[str, str]:
    if out_path.exists() and out_path.stat().st_size > 256:
        return "skipped", ""

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".mp3.part")
    spoken_text = apply_pronunciation_fixes(text)
    last_err = ""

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
                return "created", ""
            raise RuntimeError("empty audio output")
        except urllib.error.HTTPError as exc:
            last_err = f"HTTP {exc.code} {exc.reason}"
            if tmp_path.exists():
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
            # 認證錯誤無需重試
            if exc.code in (401, 403):
                return "failed", last_err
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            delay = float(retry_after) if (retry_after and retry_after.isdigit()) else min(20.0, 1.5 * (2**attempt))
            if attempt + 1 >= retries:
                return "failed", last_err
            await asyncio.sleep(delay)
        except Exception as exc:
            last_err = f"{type(exc).__name__}: {exc}"
            if tmp_path.exists():
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
            if attempt + 1 >= retries:
                return "failed", last_err
            await asyncio.sleep(min(20.0, 1.2 * (2**attempt)))
    return "failed", last_err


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

    only_ids: set[str] = {x.strip() for x in (getattr(args, "only_ids", None) or []) if x.strip()}
    if only_ids:
        print(f"指定單點重合成模式：{sorted(only_ids)}（將忽略 R2 既有略過並覆蓋重錄）", flush=True)

    skip_keys: set[str] = set()
    if not only_ids and getattr(args, "skip_keys_file", ""):
        p = Path(args.skip_keys_file)
        if p.exists():
            skip_keys = {ln.strip() for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip()}
            print(f"已載入既有 R2 鍵值清單：{len(skip_keys)} 筆（將自動跳過不重複合成）", flush=True)

    total_failed = 0
    for voice_key in args.voices:
        voice_name = VOICES[voice_key]
        avail_levels = set(manifest["available"].get(voice_key, []))
        for lvl in args.levels:
            t0 = time.time()
            items = json.loads((data_dir / f"level-{lvl}.json").read_text(encoding="utf-8"))
            if only_ids:
                items = [it for it in items if it["id"] in only_ids]
                if not items:
                    continue
            elif args.limit > 0:
                items = items[: args.limit]

            jobs: list[tuple[str, Path]] = []
            skipped_remote = 0
            for item in items:
                rel_w = f"{voice_key}/{item['id']}.mp3"
                p_w = out_dir / rel_w
                if only_ids and p_w.exists():
                    p_w.unlink()
                if rel_w in skip_keys:
                    skipped_remote += 1
                else:
                    jobs.append((item["w"], p_w))
                ex_idx = item.get("exIdx", -1)
                exs = item.get("exs", [])
                if ex_idx >= 0 and ex_idx < len(exs):
                    rel_ex = f"{voice_key}/{item['id']}_ex.mp3"
                    p_ex = out_dir / rel_ex
                    if only_ids and p_ex.exists():
                        p_ex.unlink()
                    if rel_ex in skip_keys:
                        skipped_remote += 1
                    else:
                        jobs.append((exs[ex_idx], p_ex))

            print(
                f"[{args.provider} | {voice_key} / {voice_name}] Level {lvl}: 需合成 {len(jobs)} 檔（已存在 R2 略過 {skipped_remote} 檔）...",
                flush=True,
            )
            created = skipped = failed = 0
            sample_errors: list[str] = []
            retry_jobs: list[tuple[str, Path]] = []
            for start in range(0, len(jobs), 100):
                batch = jobs[start : start + 100]
                results = await asyncio.gather(
                    *(
                        synthesize_one(args.provider, edge_tts, azure_cfg, txt, voice_name, path, sem, retries=8)
                        for txt, path in batch
                    )
                )
                for (txt, path), (status, err) in zip(batch, results):
                    if status == "created":
                        created += 1
                    elif status == "skipped":
                        skipped += 1
                    else:
                        retry_jobs.append((txt, path))
                        if err and len(sample_errors) < 5:
                            sample_errors.append(err)

            if retry_jobs:
                print(f"  偵測到 {len(retry_jobs)} 檔短暫限流，冷卻 15 秒後補跑...", flush=True)
                await asyncio.sleep(15)
                sample_errors = []
                single_sem = asyncio.Semaphore(1)
                for txt, path in retry_jobs:
                    status, err = await synthesize_one(
                        args.provider, edge_tts, azure_cfg, txt, voice_name, path, single_sem, retries=8
                    )
                    if status == "created":
                        created += 1
                    elif status == "skipped":
                        skipped += 1
                    else:
                        failed += 1
                        if err and len(sample_errors) < 5:
                            sample_errors.append(err)

            elapsed = time.time() - t0
            print(
                f"  完成：新建 {created} / 本機略過 {skipped} / R2略過 {skipped_remote} / 失敗 {failed}（耗時 {elapsed:.1f}s）",
                flush=True,
            )
            if sample_errors:
                print(f"  範例錯誤：{sample_errors}", file=sys.stderr, flush=True)
            total_failed += failed
            if failed == 0 and args.limit == 0 and not only_ids:
                avail_levels.add(lvl)

        manifest["available"][voice_key] = sorted(avail_levels)
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"已更新 manifest：{manifest_path}")
    if total_failed > 0:
        raise SystemExit(f"語音合成共有 {total_failed} 筆失敗，請檢查 Azure 金鑰／區域或配額後重試。")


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
    parser.add_argument("--only-ids", nargs="*", default=[], help="僅重合成指定成語 ID（例如 L2-0135 L4-0215）")
    parser.add_argument("--skip-keys-file", default="", help="R2 既有檔案清單路徑（略過已存在者）")
    args = parser.parse_args()
    asyncio.run(run_batch(args))


if __name__ == "__main__":
    main()
