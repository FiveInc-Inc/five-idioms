# 五分典 FiveIdioms

> **每天 5 分鐘，看懂語境、辨清會考／學測易混成語。**

**五分典（FiveIdioms）** 是一個非營利、開源、手機優先（PWA）的台灣國高中升學（國中教育會考／高中學測）易混成語辨析練習工具。技術架構與體驗風格對齊同組織的 [`FiveInc-Inc/five-listen`](https://github.com/FiveInc-Inc/five-listen)（五分聽），零前端建置依賴、開箱即用、支援離線練習。

- **預留正式網址**：`https://five-idioms.fiveinc.studio`
- **全站畫面編碼文件**：[`docs/SCREEN_CODES.md`](docs/SCREEN_CODES.md)（`FI-*` / `FIM-*`，支援 `?debug=1` / `?debug=list` / `?debug=0`）
- **授權與第三方聲明**：程式碼採 [`LICENSE`](LICENSE)（MIT），詞庫完整遵守教育部 CC BY-ND 3.0 臺灣授權（詳見 [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)）

---

## 核心功能特色

1. **語境挖空四選一（Context Cloze）**
   - 直接採用教育部《成語典》現代白話原例句（1,662 / 1,664 條主條、逾 11,200 句）與官方 `〇／ㄨ` 辨識對照句（351 組）挖空出題。
   - **四層智慧干擾項演算法 ＋ 防同義多解濾網**：優先抽取官方辨識對照組（標記 `ㄨ` 不可替換詞）、反義詞／相反褒貶詞、同字／同首字形似詞，刻意訓練會考與學測最常考的「望文生義」「褒貶誤用」「近義混用」，並排除同義多解。
2. **易混辨析 & 釋義快刷 ＋ 專區特訓**
   - **易混辨識專區（353 條）**：直攻官方《成語典》「辨識－同／異／例句」。
   - **易錯形音專區（208 條）**：依據官方「辨識－形音辨誤」自動生成注音辨正與正字辨識四選一（零 AI 捏造）。
   - 支援鍵盤快捷鍵：`1–4` 選答、`Space` 朗讀、`Enter` 下一題。
3. **通勤聽典故（Commute Audio Loop）**
   - 免看螢幕自動連播，支援三種節奏模板（標準記憶／深度聽典故／考前快刷）、睡眠定時器（5 / 10 / 15 / 30 分鐘）與手機鎖屏 Media Session 線控。
   - 雙語音引擎：優先偵測獨立 R2 預錄台灣神經語音（`zh-TW-HsiaoChenNeural` / `zh-TW-YunJheNeural`），未部署前自動退回瀏覽器 `zh-TW` Web Speech API，內建破音字發音導讀表（僅作用於朗讀輸入，畫面原字不變）。
4. **SM-2 遺忘曲線 ＋ 錯題本 ＋ 全庫 5,489 條探索**
   - 答錯自動進入錯題本、連續答對 2 次自動移出。
   - 詞庫頁支援 **1,664 條主條 ＋ 3,825 條非主條異形別名**（共 5,489 條，如搜尋「有口皆碑」自動導向「口碑載道」）即時檢索、JSON 匯出匯入與免帳號匿名跨裝置同步（同步碼 `FI-XXXX-XXXX-XXXX`）。
5. **三種高對比視覺主題 ＋ LINE 內建瀏覽器護欄**
   - 日間宣紙（硃砂印泥紅 × 松煙墨）、夜間護眼、電子紙（e-ink 零動畫高反差），並內建 LINE / FB / IG 內建瀏覽器偵測與外部瀏覽器跳轉提示。

---

## 資料來源、分級說明與著作權合規（CC BY-ND 3.0 臺灣）

- **主資料來源**：中華民國教育部（Ministry of Education, R.O.C.）。《成語典》（版本編號：`2020_20260929`）網址：http://dict.idioms.moe.edu.tw/
- **授權條款**：創用CC－姓名標示－禁止改作 臺灣3.0版授權條款（https://creativecommons.org/licenses/by-nd/3.0/tw/legalcode）。
- **禁止改作承諾**：本專案所有教育部條目原文字段皆原字保留呈現，不作任何改寫、縮寫或簡化字轉換；完整官方《使用說明》保留於 [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) 與網頁授權彈窗（`FIM-LICENSE`）。
- **國／高中分級策略（L1–L6）**：
  - **L1–L2（國中會考核心，554 條）**：同時收錄於教育部《國語辭典簡編本》（國中小適用）且全漢字屬《國語小字典》4,311 常用字之高頻主條。
  - **L3–L4（會考衝刺／學測核心，554 條）**：涵蓋含高中文言進階難字（98 條，如 `飲鴆止渴`、`剛愎自用`、`越俎代庖`）與學測高頻辨析成語。
  - **L5–L6（高中進階與典故延伸，556 條）**：文言典故與深廣寫作延伸。
  - *(註：此分級係依據教育部三部公眾授權字辭典收錄交集與例句／辨識密度計算之學習建議分層，非大考中心或會考官方命題範圍。)*

---

## 本機開發與品質檢查

零前端建置工具，僅需 Node.js 22+ 與 Python 3.10+：

```bash
# 1. 啟動本機預覽伺服器（http://localhost:4174）
npm run dev

# 2. 重新從教育部官方公眾授權網建置詞庫 JSON（選用）
npm run build-data

# 3. 完整驗證（資料驗證 + 全套 node --test 單元測試 + 全部 JS 語法檢查）
npm run check
```

---

## Cloudflare Workers + D1 + R2 獨立部署指南

> ⚠️ 本專案後端資源完全獨立，**切勿**與五分墨或五分聽共用 D1 / R2。

```bash
# 1. 建立獨立 D1 資料庫並將回傳的 database_id 填入 wrangler.jsonc
npx wrangler d1 create five-idioms-d1

# 2. 套用 D1 migrations
npx wrangler d1 migrations apply five-idioms-d1 --remote

# 3. 建立獨立 R2 Bucket（存放預錄台灣中文神經語音）
npx wrangler r2 bucket create five-idioms-audio

# 4. 部署 Cloudflare Worker + Static Assets
npx wrangler deploy
```

選配：使用微軟官方 Azure AI Speech（F0 免費額度每月 50 萬字，1,664 條不到 10 萬字，具完整商用與公開散布授權）批次合成 MP3 並上傳獨立 R2：

```bash
export AZURE_SPEECH_KEY="<your-key>"
export AZURE_SPEECH_REGION="eastasia"
python3 scripts/generate_audio.py --provider azure --voices hsiaochen --levels 1 2 3 4 5 6
bash scripts/upload_audio_r2.sh /tmp/fiveidioms_audio five-idioms-audio
```
