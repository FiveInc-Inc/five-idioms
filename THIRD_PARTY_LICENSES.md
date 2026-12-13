# 第三方資料來源與公眾授權聲明（Third-Party Licenses）

本專案（**五分典 FiveIdioms**）程式碼採 MIT License 開源釋出；成語資料庫完整取材自中華民國教育部國語辭典公眾授權網。依中華民國教育部公眾授權條款與官方《使用說明》之要求，完整保留著作權聲明、版本編號與使用說明全文如下。

---

## 1. 中華民國教育部《成語典》（主資料來源）

- **姓名標示**：中華民國教育部（Ministry of Education, R.O.C.）。《成語典》（版本編號：2020_20260929）網址：http://dict.idioms.moe.edu.tw/
- **資料下載來源**：教育部國語辭典公眾授權網（https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/dict_idiomsdict_download.html）
- **授權條款**：創用CC－姓名標示－禁止改作 臺灣3.0版授權條款（CC BY-ND 3.0 TW）
- **授權全文**：https://creativecommons.org/licenses/by-nd/3.0/tw/legalcode
- **本專案合規說明**：
  - 本專案嚴格遵守「禁止改作（NoDerivs）」條款，所有教育部原文字段（詞目、注音、漢語拼音、釋義、典源文獻名稱、典故說明、用法說明之語義說明／使用類別／例句、辨識之形音辨誤／同／異／例句、近義成語、反義成語、參考詞語）皆原字保留呈現，不作任何改寫或轉為簡化字。
  - 程式端僅進行分級索引、關鍵字檢索、互動測驗遮罩（例句挖空並於作答後還原完整原句）、干擾項挑選與語音朗讀，符合官方《使用說明》中不涉及更改個別條目內容之調整行為。

### 完整保留官方《成語典》公眾授權使用說明（原件：`idiomsdict_10409.odt`）

```text
《成語典》公眾授權使用說明

一、授權方式及範圍
(一) 教育部《成語典》係受國際著作權公約與中華民國著作權法保護之著作。
(二) 教育部《成語典》採用「創用CC－姓名標示－禁止改作 臺灣3.0版授權條款」釋出。此授權條款的內容詳見網址：http://creativecommons.org/licenses/by-nd/3.0/tw/legalcode
(三) 「姓名標示」部分請標示如下： 中華民國教育部（Ministry of Education, R.O.C.）。《成語典》（版本編號：2020_20260929）網址： http://dict.idioms.moe.edu.tw/
(四) 額外授權聲明：依本著作權利人中華民國教育部（Ministry of Education, R.O.C.）之聲明，任何使用者皆得依照「創用CC－姓名標示－禁止改作 臺灣3.0版授權條款」的規定，使用《成語典》之資料與素材。使用者對於《成語典》個別條目的詞目、音讀、釋義、典源、書證及用法說明等內容不得為任何修改，或轉為簡化字。惟依教育部所提供對照表內容作字碼改換，或不涉及更改《成語典》個別條目所有內容之調整行為，可不被認定構成上述禁止修改條款之拘束範圍。

二、使用者承諾事項
使用者利用教育部公眾授權之《成語典》資料與素材，無論再散布與否，都必須完整保留本使用說明，並確認資料版本訊息；如發現原始內容錯誤或遺漏，應同意無償提供完整資訊予教育部於研究及修訂之參考。

三、停止提供
其有下列情形之一者，教育部得隨時停止提供《成語典》資料與素材，民眾不得向教育部請求任何賠償或補償，教育部亦不負任何賠償或補償之責任：
(一) 因政策變更或其他正當事由，致教育部認為繼續提供資料供民眾使用，已不符合公共利益之要求。
(二) 教育部公開之資料與素材有侵害第三人智慧財產權、隱私權或其他權利之疑慮。
```

---

## 2. 分級交叉比對參考來源（僅供級別索引，未複製其條文）

為區分國中會考與高中學測階段學習難度，資料建置腳本（`scripts/build_dataset.py`）僅比對以下兩部教育部公眾授權字辭典之詞目／單字收錄集合，以產生 L1–L6 建議分級標籤，**未複製或散布其釋義、例句或內文**：

1. 中華民國教育部（Ministry of Education, R.O.C.）。《國語辭典簡編本》（版本編號：2014_20260929）網址：https://dict.concised.moe.edu.tw/ （CC BY-ND 3.0 TW）
2. 中華民國教育部（Ministry of Education, R.O.C.）。《國語小字典》（版本編號：2019_20260929）網址：https://dict.mini.moe.edu.tw/ （CC BY-ND 3.0 TW）

---

## 3. 語音引擎說明

- 網站預設使用使用者瀏覽器內建 `zh-TW` Web Speech API（於用戶端即時發聲，無音檔重製與散布）。
- 若自建預錄神經語音部署於 Cloudflare R2（`scripts/generate_audio.py`），正式公開營運建議透過微軟官方 Azure AI Speech（`--provider azure`，支援免費額度 F0）取得合法商業／公開散布使用權。

---

## 4. 中文字型授權（cwTeX-Q 楷體）

- **字型來源**：cwTeX-Q Fonts（`cwTeXQKai-Medium.ttf`，由吳聰敏、吳聰慧及社群維護，原始專案：https://github.com/l10n-tw/cwtex-q-fonts 與 https://github.com/l10n-tw/cwtex-q-fonts-TTFs）
- **授權條款**：SIL Open Font License 1.1（OFL-1.1，允許開源與商業使用、子集化與自託管）
- **子集化合規說明**：本專案依 OFL-1.1 保留字型名稱（Reserved Font Name）規範，將字型依站內字集壓縮為 `public/fonts/cwtex-kai-core.woff2` 與 `public/fonts/cwtex-kai-ext.woff2` 並更名為 `FiveIdiomsKaiSubset`，完整保留原作者版權聲明。
