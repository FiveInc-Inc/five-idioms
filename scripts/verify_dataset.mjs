#!/usr/bin/env node
/**
 * 五分典 FiveIdioms — 詞庫完整性、關聯索引與 CC BY-ND 授權欄位驗證腳本
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "..", "public", "data");

function assert(cond, msg) {
  if (!cond) {
    console.error(`❌ 驗證失敗：${msg}`);
    process.exit(1);
  }
}

const metaPath = path.join(dataDir, "meta.json");
assert(fs.existsSync(metaPath), "缺少 public/data/meta.json");
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));

assert(meta.project === "五分典 FiveIdioms", "meta.project 應為「五分典 FiveIdioms」");
assert(meta.sourceRelease && meta.sourceRelease.startsWith("2020_"), "meta.sourceRelease 應包含教育部版本編號");
assert(
  meta.attribution?.moeIdioms?.includes("中華民國教育部") && meta.attribution?.moeIdioms?.includes("成語典"),
  "meta.attribution.moeIdioms 必須包含中華民國教育部《成語典》姓名標示"
);
assert(
  meta.attribution?.license?.includes("CC BY-ND 3.0 TW"),
  "meta.attribution.license 必須標註 CC BY-ND 3.0 TW"
);
assert(Array.isArray(meta.levels) && meta.levels.length === 6, "meta.levels 應包含 6 個級別");

const seenIds = new Set();
const seenTitles = new Set();
const allItems = [];

for (let lvl = 1; lvl <= 6; lvl++) {
  const filePath = path.join(dataDir, `level-${lvl}.json`);
  assert(fs.existsSync(filePath), `缺少 public/data/level-${lvl}.json`);
  const raw = fs.readFileSync(filePath, "utf8");
  assert(!raw.includes("_x000D_"), `level-${lvl}.json 不可殘留 Excel _x000D_ 控制字元`);

  const items = JSON.parse(raw);
  assert(Array.isArray(items) && items.length >= 200, `level-${lvl}.json 筆數異常 (${items.length})`);

  const levelMeta = meta.levels[lvl - 1];
  assert(levelMeta.count === items.length, `meta.levels[${lvl - 1}].count 與實際筆數不符`);

  for (const item of items) {
    assert(/^L[1-6]-\d{4}$/.test(item.id), `無效的 ID 格式：${item.id}`);
    assert(!seenIds.has(item.id), `重複 ID：${item.id}`);
    seenIds.add(item.id);

    assert(typeof item.w === "string" && item.w.length >= 2, `詞條缺少成語文字：${item.id}`);
    assert(!seenTitles.has(item.w), `重複主條成語：${item.w}`);
    seenTitles.add(item.w);

    assert(item.l === lvl, `${item.id} 級別欄位 l (${item.l}) 與檔案級別 (${lvl}) 不符`);
    assert(typeof item.zy === "string" && item.zy.length > 0, `${item.id} 缺少注音`);
    assert(typeof item.def === "string" && item.def.length > 0, `${item.id} 缺少教育部原字釋義`);
    assert(typeof item.sem === "string" && item.sem.length > 0, `${item.id} 缺少語義說明`);
    assert(["pos", "neg", "neu"].includes(item.tone), `${item.id} 無效的褒貶標籤：${item.tone}`);
    assert(Array.isArray(item.exs), `${item.id} exs 應為陣列`);

    if (item.flags?.hasCloze) {
      assert(item.exIdx >= 0 && item.exIdx < item.exs.length, `${item.id} exIdx 越界`);
      assert(item.exs[item.exIdx].includes(item.w), `${item.id} 首選例句必須精準包含目標成語`);
    }

    if (item.disc?.cases) {
      for (const c of item.disc.cases) {
        assert(
          (c.s.includes("∼") || c.s.includes("～")) && Array.isArray(c.ok) && c.ok.length > 0 && Array.isArray(c.no) && c.no.length > 0,
          `${item.id} 辨識對照題結構無效`
        );
      }
    }

    allItems.push(item);
  }
}

assert(allItems.length === meta.totalMainEntries, "總主條數與 meta.totalMainEntries 不符");
assert(allItems.length === 1664, `預期主條 1664 條，實際 ${allItems.length} 條`);

// 驗證跨級關聯 ID 全部指向有效主條
let relDiscCount = 0;
let relSynCount = 0;
let relAntCount = 0;
for (const item of allItems) {
  for (const id of item.rel?.discIds || []) {
    assert(seenIds.has(id), `${item.id} rel.discIds 指向不存在 ID: ${id}`);
    relDiscCount += 1;
  }
  for (const id of item.rel?.synIds || []) {
    assert(seenIds.has(id), `${item.id} rel.synIds 指向不存在 ID: ${id}`);
    relSynCount += 1;
  }
  for (const id of item.rel?.antIds || []) {
    assert(seenIds.has(id), `${item.id} rel.antIds 指向不存在 ID: ${id}`);
    relAntCount += 1;
  }
}

// 驗證非主條別名索引
const aliasesPath = path.join(dataDir, "aliases.json");
assert(fs.existsSync(aliasesPath), "缺少 public/data/aliases.json");
const aliases = JSON.parse(fs.readFileSync(aliasesPath, "utf8"));
assert(Array.isArray(aliases) && aliases.length === meta.totalAliasEntries, "aliases.json 筆數與 meta 不符");
assert(aliases.length >= 3800, `非主條別名數量異常 (${aliases.length})`);
for (const a of aliases) {
  assert(seenIds.has(a.mainId), `別名 ${a.w} 指向不存在的主條 ID: ${a.mainId}`);
}

const clozeReady = allItems.filter((x) => x.flags?.hasCloze).length;
const discCount = allItems.filter((x) => x.flags?.hasDisc).length;
const discCaseCount = allItems.filter((x) => x.flags?.hasDiscCases).length;
const xyCount = allItems.filter((x) => x.flags?.hasXingYin).length;

console.log(`✅ 五分典詞庫驗證通過！`);
console.log(`   - 主條成語：${allItems.length} 條（L1–L6）｜非主條別名：${aliases.length} 條｜全庫：${allItems.length + aliases.length} 條`);
console.log(`   - 例句可挖空：${clozeReady}/${allItems.length} (${((clozeReady / allItems.length) * 100).toFixed(1)}%)`);
console.log(`   - 官方易混辨識：${discCount} 條（含結構化 〇/ㄨ 對照題 ${discCaseCount} 條）｜形音辨誤：${xyCount} 條`);
console.log(`   - 庫內跨級關聯：辨識 ${relDiscCount} ｜近義 ${relSynCount} ｜反義 ${relAntCount}`);
