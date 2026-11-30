#!/usr/bin/env python3
"""
五分典 FiveIdioms — 教育部《成語典》公眾授權資料庫清洗、分級與索引建置管線

授權合規（CC BY-ND 3.0 臺灣）：
- 主資料來源：中華民國教育部《成語典》（版本編號：2020_20260929）
- 嚴格遵守「禁止改作」條款：所有教育部原文字段皆原字保留，不作任何改寫或轉簡體，
  僅清除 Excel XML 序列化產生的 `_x000D_` 換行殘留。
- 分級交叉比對參考（僅比對詞目／單字收錄集合，不複製內文）：
  - 教育部《國語辭典簡編本》（2014_20260929，國中小適用）
  - 教育部《國語小字典》（2019_20260929，國小 4,311 常用字）
"""

from __future__ import annotations

import argparse
import json
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

MOE_URLS = {
    "idioms": (
        "2020_20260929",
        "https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/dict_idioms_2020_20260929.zip",
    ),
    "concised": (
        "2014_20260929",
        "https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/dict_concised_2014_20260929.zip",
    ),
    "mini": (
        "2019_20260929",
        "https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/dict_mini_2019_20260929.zip",
    ),
}

ZHUYIN_CHARS = "ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦㄧㄨㄩˊˇˋ˙"
ZHUYIN_SYL_RE = re.compile(rf"[{ZHUYIN_CHARS}]+")


def clean_xml_cr(text: str) -> str:
    """僅正規化 Excel XML 匯出殘留之 _x000D_，不更動任何文字內容。"""
    if not text:
        return ""
    return text.replace("_x000D_\n", "\n").replace("_x000D_", "").replace("\r\n", "\n").replace("\r", "\n").strip()


def has_pua_or_box(text: str) -> bool:
    if "□" in text:
        return True
    for ch in text:
        cp = ord(ch)
        if (0xE000 <= cp <= 0xF8FF) or (0xF0000 <= cp <= 0xFFFFD):
            return True
    return False


def ensure_xlsx(kind: str, provided_path: str | None, cache_dir: Path) -> Path:
    if provided_path:
        p = Path(provided_path)
        if not p.exists():
            raise FileNotFoundError(f"找不到指定的檔案：{p}")
        return p

    version, url = MOE_URLS[kind]
    target_dir = cache_dir / f"{kind}_{version}"
    existing = list(target_dir.glob("*.xlsx"))
    if existing:
        return existing[0]

    target_dir.mkdir(parents=True, exist_ok=True)
    zip_path = target_dir / f"{kind}_{version}.zip"
    if not zip_path.exists():
        print(f"正在下載教育部官方資料庫 ({kind} {version})...", flush=True)
        urllib.request.urlretrieve(url, zip_path)

    with zipfile.ZipFile(zip_path) as zf:
        zf.extractall(target_dir)

    extracted = list(target_dir.glob("*.xlsx"))
    if not extracted:
        raise RuntimeError(f"解壓後找不到 .xlsx 檔案：{target_dir}")
    return extracted[0]


def read_xlsx_rows(xlsx_path: Path) -> tuple[list[str], list[list[str]]]:
    with zipfile.ZipFile(xlsx_path) as zf:
        sst: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                sst.append("".join(t.text or "" for t in si.findall(".//m:t", NS)))

        def col_to_idx(ref: str) -> int:
            m = re.match(r"([A-Z]+)", ref)
            if not m:
                return 0
            idx = 0
            for ch in m.group(1):
                idx = idx * 26 + (ord(ch) - ord("A") + 1)
            return idx - 1

        sheet_root = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        rows: list[list[str]] = []
        for row_el in sheet_root.findall(".//m:sheetData/m:row", NS):
            cells: dict[int, str] = {}
            max_c = 0
            for c in row_el.findall("m:c", NS):
                idx = col_to_idx(c.attrib.get("r", "A1"))
                t = c.attrib.get("t")
                v = c.find("m:v", NS)
                if t == "s" and v is not None:
                    val = sst[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.findall(".//m:t", NS))
                elif v is not None and v.text is not None:
                    val = v.text
                else:
                    val = ""
                cells[idx] = val
                if idx > max_c:
                    max_c = idx
            rows.append([cells.get(i, "") for i in range(max_c + 1)])

    if not rows:
        return [], []
    return rows[0], rows[1:]


def split_list(raw: str) -> list[str]:
    if not raw:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for part in re.split(r"[、,，\n\t]+", raw):
        s = part.strip()
        if s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def extract_primary_zhuyin(raw_zy: str) -> str:
    head = re.split(r"（|\(|又音|讀音", raw_zy)[0].strip()
    syls = [s for s in re.split(r"[\s\u3000]+", head) if s]
    return " ".join(syls)


def detect_tone(sem: str) -> str:
    has_pos = "褒義" in sem
    has_neg = "貶義" in sem
    if has_pos and not has_neg:
        return "pos"
    if has_neg and not has_pos:
        return "neg"
    return "neu"


def pick_best_example_idx(idiom: str, exs: list[str]) -> int:
    candidates: list[tuple[int, int]] = []
    for i, line in enumerate(exs):
        if idiom not in line:
            continue
        if has_pua_or_box(line):
            continue
        length = len(line)
        # 偏好手機單屏好讀、語境清楚且長度適中（14–38 字）的原句
        penalty = 0
        if length < 12:
            penalty += (12 - length) * 2
        elif length > 38:
            penalty += (length - 38)
        candidates.append((penalty, i))
    if not candidates:
        for i, line in enumerate(exs):
            if idiom in line:
                return i
        return -1
    candidates.sort()
    return candidates[0][1]


def parse_disc_block(idiom: str, same: str, diff: str, raw_ex: str) -> dict | None:
    if not (same or diff or raw_ex):
        return None
    peers: list[str] = []
    cases: list[dict] = []

    if raw_ex:
        lines = [ln for ln in raw_ex.splitlines() if ln.strip()]
        if len(lines) >= 2:
            hdr = [h.strip() for h in lines[0].split("\t") if h.strip()]
            # 確保標頭至少 2 個成語且包含本條成語（防呆：過濾如原檔誤植之列）
            if len(hdr) >= 2 and idiom in hdr:
                peers = [h for h in hdr if h != idiom]
                for ln in lines[1:]:
                    parts = [p.strip() for p in ln.split("\t")]
                    if len(parts) < len(hdr) + 1:
                        continue
                    sentence = parts[-1]
                    if "∼" not in sentence and "～" not in sentence:
                        continue
                    marks = parts[: len(hdr)]
                    ok_list = [hdr[i] for i, m in enumerate(marks) if m in ("〇", "○", "O", "o")]
                    no_list = [hdr[i] for i, m in enumerate(marks) if m in ("ㄨ", "✕", "×", "X", "x")]
                    if ok_list and no_list:
                        cases.append({"s": sentence, "ok": ok_list, "no": no_list})

    return {
        "same": same,
        "diff": diff,
        "rawEx": raw_ex,
        "peers": peers,
        "cases": cases,
    }


def parse_xingyin_info(idiom: str, xy: str, zy_primary: str) -> dict | None:
    """從官方「辨識-形音辨誤」解析結構化考點索引（不改動原文 xy）。"""
    if not xy:
        return None
    han_chars = [ch for ch in idiom if "\u4e00" <= ch <= "\u9fff"]
    zy_syls = zy_primary.split(" ") if zy_primary else []
    char_to_zy = {}
    if len(han_chars) == len(zy_syls):
        for ch, syl in zip(han_chars, zy_syls):
            char_to_zy[ch] = syl

    target_char = ""
    # 常見格式：「縫，音ㄈㄥˋ...」「『藍』...」
    m_head = re.match(r"^[「『]?([\u4e00-\u9fff])[」』]?[，,、：:]", xy)
    if m_head and m_head.group(1) in han_chars:
        target_char = m_head.group(1)
    else:
        for ch in han_chars:
            if f"「{ch}」" in xy or f"{ch}，音" in xy or f"{ch}音" in xy:
                target_char = ch
                break

    right_zy = ""
    m_right = re.search(rf"音\s*({ZHUYIN_SYL_RE.pattern})", xy)
    if m_right:
        right_zy = m_right.group(1)
    elif target_char and target_char in char_to_zy:
        right_zy = char_to_zy[target_char]

    wrong_zy = ""
    m_wrong_zy = re.search(rf"不可(?:讀作|念作|唸作|讀為|誤讀為|誤念為)\s*[「『]?({ZHUYIN_SYL_RE.pattern})[」』]?", xy)
    if m_wrong_zy:
        wrong_zy = m_wrong_zy.group(1)

    wrong_char = ""
    m_wrong_ch = re.search(r"不可(?:寫作|寫成|誤寫為|作|寫為)\s*[「『]([\u4e00-\u9fff])[」』]", xy)
    if m_wrong_ch and m_wrong_ch.group(1) != target_char:
        wrong_char = m_wrong_ch.group(1)

    if not target_char:
        return None

    info: dict[str, str] = {"char": target_char}
    if right_zy:
        info["rightZy"] = right_zy
    if wrong_zy and wrong_zy != right_zy:
        info["wrongZy"] = wrong_zy
    if wrong_char:
        info["wrongChar"] = wrong_char
    return info


def build_dataset(
    idioms_xlsx: Path,
    concised_xlsx: Path,
    mini_xlsx: Path,
    out_dir: Path,
) -> None:
    print(f"讀取教育部《成語典》：{idioms_xlsx}")
    i_hdr, i_rows = read_xlsx_rows(idioms_xlsx)
    H = {h: idx for idx, h in enumerate(i_hdr)}
    get = lambda r, col: clean_xml_cr(r[H[col]]) if col in H and H[col] < len(r) else ""

    print(f"讀取教育部《國語辭典簡編本》詞目集合：{concised_xlsx}")
    c_hdr, c_rows = read_xlsx_rows(concised_xlsx)
    c_idx = c_hdr.index("字詞名") if "字詞名" in c_hdr else 1
    concised_set = {clean_xml_cr(r[c_idx]) for r in c_rows if c_idx < len(r) and clean_xml_cr(r[c_idx])}

    print(f"讀取教育部《國語小字典》單字集合：{mini_xlsx}")
    m_hdr, m_rows = read_xlsx_rows(mini_xlsx)
    m_idx = m_hdr.index("單字") if "單字" in m_hdr else 0
    mini_chars = {
        clean_xml_cr(r[m_idx])
        for r in m_rows
        if m_idx < len(r) and len(clean_xml_cr(r[m_idx])) == 1
    }

    main_raw = [r for r in i_rows if get(r, "主條成語／非主條成語") == "主條成語"]
    sub_raw = [r for r in i_rows if get(r, "主條成語／非主條成語") != "主條成語"]
    main_titles = {get(r, "成語") for r in main_raw}

    # 先建立「非主條 -> 主條」對應計數（作為主條常見衍生度訊號）
    ref_re = re.compile(r"見「([^」]+)」")
    alias_count_by_main: dict[str, int] = {}
    raw_aliases: list[dict] = []
    for r in sub_raw:
        w = get(r, "成語")
        defn = get(r, "釋義")
        m = ref_re.search(defn)
        target = m.group(1) if m and m.group(1) in main_titles else ""
        if target:
            alias_count_by_main[target] = alias_count_by_main.get(target, 0) + 1
            raw_aliases.append(
                {
                    "moeId": int(get(r, "編號")),
                    "w": w,
                    "zy": extract_primary_zhuyin(get(r, "注音")),
                    "py": get(r, "漢語拼音"),
                    "mainW": target,
                }
            )

    # 計算客觀常用度與國／高中分層
    # 規則：
    # - Pool JH（國中會考核心候選）：收錄於《國語辭典簡編本》且全字屬《國語小字典》4,311 常用字
    #   取前 554 條分為 L1 (277) 與 L2 (277)。
    # - Pool SH-CORE（會考衝刺／學測核心候選）：優先收錄含進階難字（小字典外 98 條）、
    #   未收於簡編本之高價值成語，以及 Pool JH 其餘具辨識／形音／高例句者 -> L3 (277) 與 L4 (277)。
    # - Pool SH-ADV（高中進階與典故延伸）：其餘主條 -> L5 (277) 與 L6 (279)。
    parsed_mains: list[dict] = []
    for r in main_raw:
        moe_id = int(get(r, "編號"))
        w = get(r, "成語")
        zy = get(r, "注音")
        zy_primary = extract_primary_zhuyin(zy)
        py = get(r, "漢語拼音")
        defn = get(r, "釋義")
        sem = get(r, "用法說明-語義說明")
        cat = get(r, "用法說明-使用類別")
        src_name = get(r, "典源文獻名稱")
        story = get(r, "典故說明")
        exs = [ln.strip() for ln in get(r, "用法說明-例句").splitlines() if ln.strip()]
        ex_idx = pick_best_example_idx(w, exs)
        xy = get(r, "辨識-形音辨誤")
        xy_info = parse_xingyin_info(w, xy, zy_primary)
        disc = parse_disc_block(w, get(r, "辨識-同"), get(r, "辨識-異"), get(r, "辨識-例句"))
        syn = split_list(get(r, "近義成語"))
        ant = split_list(get(r, "反義成語"))
        ref = split_list(get(r, "參考詞語"))

        han_chars = [ch for ch in w if "\u4e00" <= ch <= "\u9fff"]
        in_concised = w in concised_set
        all_mini = all(ch in mini_chars for ch in han_chars) if han_chars else True

        # 客觀常用度綜合評分（僅作排序分級，不動原文）
        id_rank = (1600 - moe_id) / 1600.0 if moe_id <= 1600 else 0.55
        score = (
            id_rank * 4.0
            + min(len(exs), 12) * 0.35
            + (2.4 if disc else 0.0)
            + (1.8 if xy else 0.0)
            + min(len(syn) + len(ant), 8) * 0.25
            + min(alias_count_by_main.get(w, 0), 5) * 0.2
        )

        parsed_mains.append(
            {
                "_score": score,
                "moeId": moe_id,
                "w": w,
                "zy": zy,
                "zyPrimary": zy_primary,
                "py": py,
                "def": defn,
                "sem": sem,
                "tone": detect_tone(sem),
                "cat": cat,
                "srcName": src_name,
                "story": story,
                "exs": exs,
                "exIdx": ex_idx,
                "xy": xy,
                "xyInfo": xy_info,
                "disc": disc,
                "syn": syn,
                "ant": ant,
                "ref": ref,
                "flags": {
                    "hasDisc": bool(disc),
                    "hasDiscCases": bool(disc and disc["cases"]),
                    "hasXingYin": bool(xy),
                    "hasPronVar": ("（變）" in zy or "（又音）" in zy or "（讀音）" in zy),
                    "hasCloze": ex_idx >= 0,
                    "inConcised": in_concised,
                    "allMiniChars": all_mini,
                },
            }
        )

    jh_candidates = [x for x in parsed_mains if x["flags"]["inConcised"] and x["flags"]["allMiniChars"]]
    jh_candidates.sort(key=lambda x: (-x["_score"], x["moeId"]))
    jh_selected = jh_candidates[:554]
    jh_set = {x["w"] for x in jh_selected}

    remaining = [x for x in parsed_mains if x["w"] not in jh_set]
    # 高中學測核心優先納入：小字典外進階字 (98 條)、含辨識或形音辨誤、高分常用進階條目
    for x in remaining:
        sh_priority = x["_score"]
        if not x["flags"]["allMiniChars"]:
            sh_priority += 2.6  # 學測常考形音義進階字（飲鴆止渴、剛愎自用、越俎代庖...）
        if not x["flags"]["inConcised"]:
            sh_priority += 0.8  # 進階高中成語（竭澤而漁、一暴十寒、曲突徙薪...）
        x["_sh_score"] = sh_priority
    remaining.sort(key=lambda x: (-x["_sh_score"], x["moeId"]))

    buckets: dict[int, list[dict]] = {
        1: jh_selected[:277],
        2: jh_selected[277:554],
        3: remaining[:277],
        4: remaining[277:554],
        5: remaining[554:831],
        6: remaining[831:],
    }

    stage_by_level = {
        1: "jh",
        2: "jh",
        3: "sh-core",
        4: "sh-core",
        5: "sh-adv",
        6: "sh-adv",
    }

    # 配發最終 ID (L1-0001 .. L6-0279) 並建立 w -> id 映射
    title_to_id: dict[str, str] = {}
    for lvl in range(1, 7):
        for idx, item in enumerate(buckets[lvl], start=1):
            item_id = f"L{lvl}-{idx:04d}"
            item["id"] = item_id
            item["l"] = lvl
            item["stage"] = stage_by_level[lvl]
            title_to_id[item["w"]] = item_id

    # 建立跨級關聯 ID（discIds / synIds / antIds）並清理暫存分數欄位
    for lvl in range(1, 7):
        for item in buckets[lvl]:
            disc_peers = item["disc"]["peers"] if item["disc"] else []
            item["rel"] = {
                "discIds": [title_to_id[p] for p in disc_peers if p in title_to_id],
                "synIds": [title_to_id[s] for s in item["syn"] if s in title_to_id and s != item["w"]],
                "antIds": [title_to_id[a] for a in item["ant"] if a in title_to_id and a != item["w"]],
            }
            if item["xyInfo"] is None:
                del item["xyInfo"]
            if item["disc"] is None:
                del item["disc"]
            item.pop("_score", None)
            item.pop("_sh_score", None)

    out_dir.mkdir(parents=True, exist_ok=True)
    level_meta: list[dict] = []

    level_labels = {
        1: "會考核心基礎",
        2: "會考高頻進階",
        3: "學測核心必考",
        4: "學測進階辨析",
        5: "文言典故延伸",
        6: "深廣寫作精進",
    }

    for lvl in range(1, 7):
        items = buckets[lvl]
        out_path = out_dir / f"level-{lvl}.json"
        raw_json = json.dumps(items, ensure_ascii=False, separators=(",", ":"))
        out_path.write_text(raw_json, encoding="utf-8")
        size_kb = round(out_path.stat().st_size / 1024, 1)
        level_meta.append(
            {
                "level": lvl,
                "label": level_labels[lvl],
                "stage": stage_by_level[lvl],
                "count": len(items),
                "clozeCount": sum(1 for x in items if x["flags"]["hasCloze"]),
                "discCount": sum(1 for x in items if x["flags"]["hasDisc"]),
                "xingYinCount": sum(1 for x in items if x["flags"]["hasXingYin"]),
                "sizeKb": size_kb,
                "file": f"data/level-{lvl}.json",
            }
        )

    # 輸出 3,825 筆非主條別名檢索表
    aliases_out = []
    for a in raw_aliases:
        main_id = title_to_id.get(a["mainW"], "")
        if not main_id:
            continue
        aliases_out.append(
            {
                "w": a["w"],
                "zy": a["zy"],
                "py": a["py"],
                "mainId": main_id,
                "mainW": a["mainW"],
            }
        )
    aliases_path = out_dir / "aliases.json"
    aliases_path.write_text(json.dumps(aliases_out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    meta = {
        "project": "五分典 FiveIdioms",
        "domain": "https://five-idioms.fiveinc.studio",
        "version": "1.0.0",
        "sourceRelease": "2020_20260929",
        "totalMainEntries": sum(m["count"] for m in level_meta),
        "totalAliasEntries": len(aliases_out),
        "totalAllEntries": sum(m["count"] for m in level_meta) + len(aliases_out),
        "aliasesFile": "data/aliases.json",
        "aliasesSizeKb": round(aliases_path.stat().st_size / 1024, 1),
        "levels": level_meta,
        "stages": [
            {"id": "jh", "label": "國中會考核心", "levels": [1, 2]},
            {"id": "sh-core", "label": "學測核心範圍", "levels": [1, 2, 3, 4]},
            {"id": "sh-adv", "label": "高中進階辨析", "levels": [3, 4, 5, 6]},
        ],
        "attribution": {
            "moeIdioms": "中華民國教育部（Ministry of Education, R.O.C.）。《成語典》（版本編號：2020_20260929）網址：http://dict.idioms.moe.edu.tw/",
            "license": "創用CC－姓名標示－禁止改作 臺灣3.0版授權條款（CC BY-ND 3.0 TW）：https://creativecommons.org/licenses/by-nd/3.0/tw/legalcode",
            "gradingNote": "L1–L6 建議分級係綜合教育部《國語辭典簡編本》（2014_20260929）與《國語小字典》（2019_20260929）收錄交集及《成語典》例句、辨識密度計算，非大考中心或會考官方命題範圍。",
        },
    }
    meta_path = out_dir / "meta.json"
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("\n=== 建置完成 ===")
    for m in level_meta:
        print(
            f"  L{m['level']} ({m['label']}, {m['stage']:7s}): "
            f"{m['count']:3d} 條 | 例句 {m['clozeCount']:3d} | 易混 {m['discCount']:3d} | 形音 {m['xingYinCount']:3d} | {m['sizeKb']:6.1f} KB"
        )
    print(f"  主條總計：{meta['totalMainEntries']} 條 | 非主條別名：{meta['totalAliasEntries']} 條 ({meta['aliasesSizeKb']} KB) | 全庫：{meta['totalAllEntries']} 條")


def main() -> None:
    parser = argparse.ArgumentParser(description="建置五分典 FiveIdioms 教育部《成語典》分級 JSON 資料集")
    parser.add_argument("--idioms-xlsx", default=None, help="教育部《成語典》.xlsx 路徑（省略時自動下載）")
    parser.add_argument("--concised-xlsx", default=None, help="教育部《國語辭典簡編本》.xlsx 路徑（省略時自動下載）")
    parser.add_argument("--mini-xlsx", default=None, help="教育部《國語小字典》.xlsx 路徑（省略時自動下載）")
    parser.add_argument("--cache-dir", default="/tmp/five_idioms_moe_cache", help="自動下載快取目錄")
    parser.add_argument("--out-dir", default=None, help="輸出目錄（預設為專案 public/data）")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    out_dir = Path(args.out_dir) if args.out_dir else repo_root / "public" / "data"
    cache_dir = Path(args.cache_dir)

    idioms_xlsx = ensure_xlsx("idioms", args.idioms_xlsx, cache_dir)
    concised_xlsx = ensure_xlsx("concised", args.concised_xlsx, cache_dir)
    mini_xlsx = ensure_xlsx("mini", args.mini_xlsx, cache_dir)

    build_dataset(idioms_xlsx, concised_xlsx, mini_xlsx, out_dir)


if __name__ == "__main__":
    main()
