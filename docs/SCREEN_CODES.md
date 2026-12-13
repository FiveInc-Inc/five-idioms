# 五分典 FiveIdioms — 全站畫面編碼對照表（Screen Codes）

> 單一事實來源（程式端）：[`public/js/screen-code.js`](../public/js/screen-code.js)（對外 API：`window.FiveIdiomsScreen`）。
> 只要報出畫面編碼（例如 `FI-CLOZE-02`、`FI-DISC-01`、`FIM-IDIOM`），即可直接對照定位畫面與元件。
> 命名採用 `FI-*`（主畫面與子狀態）與 `FIM-*`（彈窗與覆蓋層），與五分墨主站（`F-*` / `P-*` / `S-*` / `M-*` / `W-*` / `A-*`）及五分聽（`FL-*` / `FLM-*`）完全區隔不撞碼。

## 使用方式（Debug Mode 網址參數）

在網址加上查詢參數即可啟用（與五分墨、五分聽操作方式完全一致）：

| 參數 | 效果 |
|---|---|
| `?debug=1` 或 `?screen=1`（也支援 `?sc=1`、`?screen_code=1`、`?debug`、`?screen`） | 開啟角落畫面編碼浮標，即時顯示目前畫面編碼、名稱、開啟中彈窗以及目前語音引擎／D1 同步狀態，同步輸出 `console.info('[SCREEN]', ...)`；重整頁面自動保留狀態。 |
| `?debug=list` 或 `?screen=list`（也支援 `=all`） | 開啟浮標並直接展開「五分典全站畫面編碼對照表」（可搜尋、單列複製、全部複製 Markdown、列印）。 |
| `?debug=print` 或 `?screen=print` | 展開對照表並觸發列印。 |
| `?debug=0` 或 `?screen=0`（或點浮標 `✕`） | 關閉 Debug Mode 並清除暫存狀態與網址參數。 |

範例：
- `https://five-idioms.fiveinc.studio/?debug=1`
- `https://five-idioms.fiveinc.studio/?debug=list`
- `https://five-idioms.fiveinc.studio/?debug=0`

浮標操作（支援宣紙／夜間／電子紙三主題，手機友善）：
- **點編碼與名稱**：一鍵複製（例如 `[FI-CLOZE-02] 語境挖空四選一｜揭曉與詳解 (WebSpeech · Local)`）
- **`📋`**：開啟完整畫面編碼對照表
- **`↗`**：循環切換四個角落位置（左下 → 左上 → 右上 → 右下），避免擋住按鈕
- **`✕`**：關閉並清除參數

---

## 完整對照表（30 項）

### 主畫面與子狀態（`FI-*`，22 項）

| 編碼 | 畫面名稱 | 對應位置／狀態 |
|---|---|---|
| `FI-HOME` | 今日首頁｜五分鐘總覽 | `#view-home` |
| `FI-UNPACK-01` | 聽音解壓縮｜讀音 Hash Key 正面 | `#view-unpack`（大字注音＋自動播 Azure 讀音，等待解壓縮） |
| `FI-UNPACK-02` | 聽音解壓縮｜故事與語境展開 | `#view-unpack`（三層展開原釋義／典故故事／現代例句＋自評） |
| `FI-UNPACK-03` | 聽音解壓縮｜本輪結算與回顧 | `#view-unpack`（`#unpack-summary`） |
| `FI-UNPACK-00` | 聽音解壓縮｜空題提示 | `#view-unpack`（範圍內無符合條目） |
| `FI-CLOZE-01` | 語境挖空四選一｜讀句作答中 | `#view-cloze`（作答前，目標成語遮罩） |
| `FI-CLOZE-04` | 語境挖空四選一｜盲聽例句作答中 | `#view-cloze`（盲聽模式，播放 Azure 真人例句 MP3 作答前） |
| `FI-CLOZE-02` | 語境挖空四選一｜揭曉與詳解 | `#view-cloze`（展開 `#cloze-reveal`） |
| `FI-CLOZE-03` | 語境挖空四選一｜本輪結算與錯題 | `#view-cloze`（`#cloze-summary`） |
| `FI-CLOZE-00` | 語境挖空四選一｜空題提示 | `#view-cloze`（範圍內無可用例句題目） |
| `FI-DISC-01` | 易混辨析快刷｜讀題作答中 | `#view-disc`（釋義／易混對照／形音辨誤作答中） |
| `FI-DISC-02` | 易混辨析快刷｜揭曉與對照詳解 | `#view-disc`（展開 `#disc-reveal`） |
| `FI-DISC-03` | 易混辨析快刷｜本輪結算與錯題 | `#view-disc`（`#disc-summary`） |
| `FI-DISC-00` | 易混辨析快刷｜空題提示 | `#view-disc`（範圍內無符合題目） |
| `FI-COMM-01` | 通勤聽典故｜待命與清單設定 | `#view-commute`（未播放／已暫停） |
| `FI-COMM-02` | 通勤聽典故｜自動連播進行中 | `#view-commute`（播放中） |
| `FI-LIB-01` | 詞庫探索｜全部／級別成語列表 | `#view-library`（`all` 或 `L1–L6`） |
| `FI-LIB-02` | 詞庫探索｜錯題本檢視 | `#view-library`（`mistakes`） |
| `FI-LIB-03` | 詞庫探索｜易混辨識專區 | `#view-library`（`disc`，353 條） |
| `FI-LIB-04` | 詞庫探索｜易錯形音專區 | `#view-library`（`xingyin`，208 條） |
| `FI-LIB-05` | 詞庫探索｜已精熟成語 | `#view-library`（`mastered`） |
| `FI-LIB-06` | 詞庫探索｜異形別名檢索結果 | `#view-library`（命中 3,825 條非主條導向） |

### 彈窗與覆蓋層（`FIM-*`，8 項）

開啟時會與底層畫面並列，例如 `FI-LIB-01 / FIM-IDIOM`：

| 編碼 | 彈窗名稱 | 對應位置／觸發來源 |
|---|---|---|
| `FIM-IDIOM` | 成語完整詳解與典故彈窗 | `openIdiomDetail()` |
| `FIM-LICENSE` | 開源授權與教育部《成語典》版權彈窗 | `#btn-open-licenses` 彈窗 |
| `FIM-LINE-SHARE` | LINE 分享連結複製彈窗 | `#btn-share-line` fallback modal |
| `FIM-CONFIRM-SYNC` | 解除跨裝置同步確認視窗 | `#btn-sync-unlink` 確認對話框 |
| `FIM-CONFIRM-RESET` | 清除本機進度確認視窗 | `#btn-reset-progress` 確認對話框 |
| `FIM-SLEEP` | 通勤睡眠定時器設定彈窗 | `openSleepTimerModal()` |
| `FIM-DIALOG` | 通用頁內確認／資訊彈窗 | 其他 `openModal()`／`openConfirmModal()` |
| `FIM-INAPP` | LINE／社群內建瀏覽器跳轉橫幅 | `#inapp-banner`（顯示中） |
