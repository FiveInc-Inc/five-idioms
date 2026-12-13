/**
 * 五分典 FiveIdioms — 全站畫面編碼檢視器 (Debug Mode / Screen Code Inspector)
 *
 * 命名空間採用 FI-*（主畫面與子狀態）與 FIM-*（彈窗與覆蓋層），
 * 與五分墨（F-* / P-* ...）及五分聽（FL-* / FLM-*）完全區隔不撞碼。
 *
 * 網址參數操作（與五分聽完全一致）：
 * - ?debug=1 / ?screen=1 / ?sc=1 / ?screen_code=1 / ?debug / ?screen：開啟角落浮標
 * - ?debug=list / ?screen=list / ?debug=all：開啟浮標並展開全站畫面編碼對照表
 * - ?debug=print / ?screen=print：展開對照表並列印
 * - ?debug=0 / ?screen=0（或點 ✕）：關閉並清除暫存狀態與參數
 *
 * 未啟用時零 DOM 副作用；對外暴露 window.FiveIdiomsScreen。
 */

const SS_ENABLED = "fi_screen_code";
const SS_POS = "fi_screen_pos";
const PARAM_KEYS = ["debug", "screen", "screen_code", "sc"];
const POS_ORDER = ["bl", "tl", "tr", "br"];

export const SCREEN_CATALOG = [
  // 首頁與總覽
  { group: "首頁與總覽", code: "FI-HOME", name: "今日首頁｜五分鐘總覽", target: "#view-home" },

  // 聽音解壓縮（Hash Key → 故事解壓縮翻牌模式）
  { group: "聽音解壓縮", code: "FI-UNPACK-01", name: "聽音解壓縮｜讀音 Hash Key 正面", target: "#view-unpack (未解壓縮)" },
  { group: "聽音解壓縮", code: "FI-UNPACK-02", name: "聽音解壓縮｜故事與語境展開", target: "#view-unpack (已解壓縮自評)" },
  { group: "聽音解壓縮", code: "FI-UNPACK-03", name: "聽音解壓縮｜本輪結算與回顧", target: "#view-unpack (#unpack-summary)" },
  { group: "聽音解壓縮", code: "FI-UNPACK-00", name: "聽音解壓縮｜空題提示", target: "#view-unpack (無符合條目)" },

  // 語境挖空四選一
  { group: "語境挖空四選一", code: "FI-CLOZE-01", name: "語境挖空四選一｜讀句作答中", target: "#view-cloze (作答前)" },
  { group: "語境挖空四選一", code: "FI-CLOZE-04", name: "語境挖空四選一｜盲聽例句作答中", target: "#view-cloze (盲聽模式作答前)" },
  { group: "語境挖空四選一", code: "FI-CLOZE-02", name: "語境挖空四選一｜揭曉與詳解", target: "#view-cloze (#cloze-reveal)" },
  { group: "語境挖空四選一", code: "FI-CLOZE-03", name: "語境挖空四選一｜本輪結算與錯題", target: "#view-cloze (#cloze-summary)" },
  { group: "語境挖空四選一", code: "FI-CLOZE-00", name: "語境挖空四選一｜空題提示", target: "#view-cloze (無可用例句題目)" },

  // 易混辨析 & 釋義快刷 & 故事壓縮
  { group: "易混辨析快刷", code: "FI-DISC-01", name: "易混辨析快刷｜讀題作答中", target: "#view-disc (作答前)" },
  { group: "易混辨析快刷", code: "FI-DISC-02", name: "易混辨析快刷｜揭曉與對照詳解", target: "#view-disc (#disc-reveal)" },
  { group: "易混辨析快刷", code: "FI-DISC-03", name: "易混辨析快刷｜本輪結算與錯題", target: "#view-disc (#disc-summary)" },
  { group: "易混辨析快刷", code: "FI-DISC-00", name: "易混辨析快刷｜空題提示", target: "#view-disc (無符合題目)" },

  // 通勤聽典故
  { group: "通勤聽典故", code: "FI-COMM-01", name: "通勤聽典故｜待命與清單設定", target: "#view-commute (未播放/暫停)" },
  { group: "通勤聽典故", code: "FI-COMM-02", name: "通勤聽典故｜自動連播進行中", target: "#view-commute (播放中)" },

  // 詞庫探索
  { group: "詞庫探索", code: "FI-LIB-01", name: "詞庫探索｜全部／級別成語列表", target: "#view-library (all / L1-L6)" },
  { group: "詞庫探索", code: "FI-LIB-02", name: "詞庫探索｜錯題本檢視", target: "#view-library (mistakes)" },
  { group: "詞庫探索", code: "FI-LIB-03", name: "詞庫探索｜易混辨識專區", target: "#view-library (disc)" },
  { group: "詞庫探索", code: "FI-LIB-04", name: "詞庫探索｜易錯形音專區", target: "#view-library (xingyin)" },
  { group: "詞庫探索", code: "FI-LIB-05", name: "詞庫探索｜已精熟成語", target: "#view-library (mastered)" },
  { group: "詞庫探索", code: "FI-LIB-06", name: "詞庫探索｜異形別名檢索結果", target: "#view-library (alias match)" },

  // 彈窗與覆蓋層
  { group: "彈窗與覆蓋層", code: "FIM-IDIOM", name: "成語完整詳解與典故彈窗", target: "openIdiomDetail()" },
  { group: "彈窗與覆蓋層", code: "FIM-LICENSE", name: "開源授權與教育部《成語典》版權彈窗", target: "#btn-open-licenses modal" },
  { group: "彈窗與覆蓋層", code: "FIM-LINE-SHARE", name: "LINE 分享連結複製彈窗", target: "#btn-share-line modal" },
  { group: "彈窗與覆蓋層", code: "FIM-CONFIRM-SYNC", name: "解除跨裝置同步確認視窗", target: "#btn-sync-unlink confirm" },
  { group: "彈窗與覆蓋層", code: "FIM-CONFIRM-RESET", name: "清除本機進度確認視窗", target: "#btn-reset-progress confirm" },
  { group: "彈窗與覆蓋層", code: "FIM-SLEEP", name: "通勤睡眠定時器設定彈窗", target: "openSleepTimerModal()" },
  { group: "彈窗與覆蓋層", code: "FIM-DIALOG", name: "通用頁內確認／資訊彈窗", target: "openModal / openConfirmModal" },
  { group: "彈窗與覆蓋層", code: "FIM-INAPP", name: "LINE／社群內建瀏覽器跳轉橫幅", target: "#inapp-banner (visible)" },
];

export const SCREEN_BY_CODE = Object.fromEntries(SCREEN_CATALOG.map((item) => [item.code, item]));

export function parseDebugQuery(search = "") {
  const params = new URLSearchParams(search);
  for (const key of PARAM_KEYS) {
    if (!params.has(key)) continue;
    const val = (params.get(key) || "").trim().toLowerCase();
    if (val === "0" || val === "off" || val === "false") return { action: "off", key };
    if (val === "list" || val === "all") return { action: "list", key };
    if (val === "print") return { action: "print", key };
    return { action: "on", key };
  }
  return { action: "none", key: null };
}

export function resolveScreenInfo(ctx = {}) {
  const {
    tab = "home",
    quizState = "idle",
    blindAudioMode = false,
    commutePlaying = false,
    libraryFilter = "all",
    hasAliasMatch = false,
    modalCode = null,
    inAppBanner = false,
    audioTag = "",
    syncTag = "",
  } = ctx;

  let baseCode = "FI-HOME";
  if (tab === "unpack") {
    if (quizState === "reveal") baseCode = "FI-UNPACK-02";
    else if (quizState === "summary") baseCode = "FI-UNPACK-03";
    else if (quizState === "empty") baseCode = "FI-UNPACK-00";
    else baseCode = "FI-UNPACK-01";
  } else if (tab === "cloze") {
    if (quizState === "reveal") baseCode = "FI-CLOZE-02";
    else if (quizState === "summary") baseCode = "FI-CLOZE-03";
    else if (quizState === "empty") baseCode = "FI-CLOZE-00";
    else baseCode = blindAudioMode ? "FI-CLOZE-04" : "FI-CLOZE-01";
  } else if (tab === "disc") {
    if (quizState === "reveal") baseCode = "FI-DISC-02";
    else if (quizState === "summary") baseCode = "FI-DISC-03";
    else if (quizState === "empty") baseCode = "FI-DISC-00";
    else baseCode = "FI-DISC-01";
  } else if (tab === "commute") {
    baseCode = commutePlaying ? "FI-COMM-02" : "FI-COMM-01";
  } else if (tab === "library") {
    if (hasAliasMatch) baseCode = "FI-LIB-06";
    else if (libraryFilter === "mistakes") baseCode = "FI-LIB-02";
    else if (libraryFilter === "disc") baseCode = "FI-LIB-03";
    else if (libraryFilter === "xingyin") baseCode = "FI-LIB-04";
    else if (libraryFilter === "mastered") baseCode = "FI-LIB-05";
    else baseCode = "FI-LIB-01";
  }

  const overlays = [];
  if (inAppBanner) overlays.push("FIM-INAPP");
  if (modalCode && SCREEN_BY_CODE[modalCode]) overlays.push(modalCode);

  const baseEntry = SCREEN_BY_CODE[baseCode] || { code: baseCode, name: baseCode };
  const codes = [baseCode, ...overlays];
  const names = [baseEntry.name, ...overlays.map((c) => SCREEN_BY_CODE[c]?.name || c)];
  const metaParts = [audioTag, syncTag].filter(Boolean);
  const metaSuffix = metaParts.length ? ` (${metaParts.join(" · ")})` : "";

  return {
    baseCode,
    overlays,
    codes,
    codeText: codes.join(" / "),
    nameText: names.join(" ＋ "),
    copyText: `[${codes.join(" / ")}] ${names.join(" ＋ ")}${metaSuffix}`,
    metaText: metaParts.join(" · "),
  };
}

export function formatCatalogMarkdown() {
  const lines = [
    "# 五分典 FiveIdioms — 全站畫面編碼對照表",
    "",
    "| 群組 | 編碼 | 畫面名稱 | 對應位置／狀態 |",
    "|---|---|---|---|",
  ];
  for (const row of SCREEN_CATALOG) {
    lines.push(`| ${row.group} | \`${row.code}\` | ${row.name} | ${row.target} |`);
  }
  return lines.join("\n");
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createScreenInspector() {
  let enabled = false;
  let pos = "bl";
  let badgeEl = null;
  let catalogEl = null;
  let lastInfo = resolveScreenInfo({});
  let lastLoggedCode = "";

  const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";

  function readSession(key, fallback = "") {
    try {
      return sessionStorage.getItem(key) || fallback;
    } catch {
      return fallback;
    }
  }

  function writeSession(key, val) {
    try {
      if (val) sessionStorage.setItem(key, val);
      else sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  function clearDebugParams() {
    if (!isBrowser || !window.history?.replaceState) return;
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const k of PARAM_KEYS) {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      }
      if (changed) window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore
    }
  }

  async function copyText(text, toastEl) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    } catch {
      // fallback ignored
    }
    if (toastEl) {
      const prev = toastEl.textContent;
      toastEl.textContent = "已複製";
      setTimeout(() => {
        toastEl.textContent = prev;
      }, 900);
    }
  }

  function ensureBadge() {
    if (!isBrowser || badgeEl) return;
    const el = document.createElement("div");
    el.id = "fi-screen-badge";
    el.className = `screen-badge pos-${pos}`;
    el.setAttribute("role", "status");
    el.innerHTML = `
      <button type="button" class="screen-badge-main" title="點擊複製畫面編碼">
        <span class="screen-badge-code" id="fi-sb-code"></span>
        <span class="screen-badge-name" id="fi-sb-name"></span>
        <span class="screen-badge-meta" id="fi-sb-meta"></span>
      </button>
      <button type="button" class="screen-badge-btn" data-sb-act="list" title="展開畫面編碼對照表">📋</button>
      <button type="button" class="screen-badge-btn" data-sb-act="move" title="切換角落位置">↗</button>
      <button type="button" class="screen-badge-btn" data-sb-act="close" title="關閉 Debug Mode">✕</button>
    `;
    el.querySelector(".screen-badge-main").addEventListener("click", () => {
      copyText(lastInfo.copyText, el.querySelector("#fi-sb-code"));
    });
    el.querySelector('[data-sb-act="list"]').addEventListener("click", () => openCatalog(false));
    el.querySelector('[data-sb-act="move"]').addEventListener("click", () => {
      const nextIdx = (POS_ORDER.indexOf(pos) + 1) % POS_ORDER.length;
      pos = POS_ORDER[nextIdx];
      writeSession(SS_POS, pos);
      el.className = `screen-badge pos-${pos}`;
    });
    el.querySelector('[data-sb-act="close"]').addEventListener("click", () => disable());
    document.body.appendChild(el);
    badgeEl = el;
  }

  function renderBadge() {
    if (!enabled || !isBrowser) return;
    ensureBadge();
    badgeEl.querySelector("#fi-sb-code").textContent = lastInfo.codeText;
    badgeEl.querySelector("#fi-sb-name").textContent = lastInfo.nameText;
    badgeEl.querySelector("#fi-sb-meta").textContent = lastInfo.metaText;
  }

  function openCatalog(triggerPrint = false) {
    if (!isBrowser) return;
    if (catalogEl) catalogEl.remove();

    const wrap = document.createElement("div");
    wrap.className = "screen-catalog-backdrop";
    wrap.innerHTML = `
      <div class="screen-catalog-dialog" role="dialog" aria-modal="true" aria-label="五分典全站畫面編碼對照表">
        <div class="screen-catalog-head">
          <div>
            <strong>五分典 FiveIdioms 全站畫面編碼對照表</strong>
            <div class="section-meta">共 ${SCREEN_CATALOG.length} 項｜目前畫面：${escapeHtml(lastInfo.codeText)}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="fi-sc-copy-all">複製 Markdown</button>
            <button type="button" class="btn btn-sm" id="fi-sc-print">列印</button>
            <button type="button" class="btn btn-sm" id="fi-sc-close">關閉</button>
          </div>
        </div>
        <div class="screen-catalog-search">
          <input type="search" id="fi-sc-filter" class="search-input" placeholder="搜尋編碼或畫面名稱（例如 FI-CLOZE、FIM-IDIOM）..." />
        </div>
        <div class="screen-catalog-body" id="fi-sc-rows"></div>
      </div>
    `;

    const rowsEl = wrap.querySelector("#fi-sc-rows");
    const renderRows = (kw = "") => {
      const q = kw.trim().toLowerCase();
      const matched = SCREEN_CATALOG.filter(
        (r) => !q || r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.group.toLowerCase().includes(q)
      );
      rowsEl.innerHTML = matched
        .map((r) => {
          const isCurrent = lastInfo.codes.includes(r.code);
          return `<div class="screen-catalog-row ${isCurrent ? "is-current" : ""}">
            <button type="button" class="screen-row-code" data-copy="${escapeHtml(`[${r.code}] ${r.name}`)}">${escapeHtml(r.code)}</button>
            <div class="screen-row-info">
              <div class="screen-row-name">${escapeHtml(r.name)}</div>
              <div class="screen-row-target">${escapeHtml(r.group)} · ${escapeHtml(r.target)}</div>
            </div>
          </div>`;
        })
        .join("");

      rowsEl.querySelectorAll(".screen-row-code").forEach((btn) => {
        btn.addEventListener("click", () => copyText(btn.dataset.copy, btn));
      });
    };

    renderRows("");
    wrap.querySelector("#fi-sc-filter").addEventListener("input", (e) => renderRows(e.target.value));
    wrap.querySelector("#fi-sc-copy-all").addEventListener("click", (e) => copyText(formatCatalogMarkdown(), e.currentTarget));
    wrap.querySelector("#fi-sc-print").addEventListener("click", () => window.print());
    wrap.querySelector("#fi-sc-close").addEventListener("click", () => {
      wrap.remove();
      catalogEl = null;
    });
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) {
        wrap.remove();
        catalogEl = null;
      }
    });

    document.body.appendChild(wrap);
    catalogEl = wrap;
    if (triggerPrint) setTimeout(() => window.print(), 150);
  }

  function enable() {
    enabled = true;
    writeSession(SS_ENABLED, "1");
    renderBadge();
  }

  function disable() {
    enabled = false;
    writeSession(SS_ENABLED, "");
    clearDebugParams();
    if (badgeEl) {
      badgeEl.remove();
      badgeEl = null;
    }
    if (catalogEl) {
      catalogEl.remove();
      catalogEl = null;
    }
  }

  function update(ctx) {
    lastInfo = resolveScreenInfo(ctx);
    if (enabled) {
      renderBadge();
      if (lastInfo.copyText !== lastLoggedCode) {
        lastLoggedCode = lastInfo.copyText;
        console.info("[SCREEN]", lastInfo.copyText);
      }
    }
    return lastInfo;
  }

  function init() {
    if (!isBrowser) return;
    const savedPos = readSession(SS_POS, "bl");
    if (POS_ORDER.includes(savedPos)) pos = savedPos;

    const { action } = parseDebugQuery(window.location.search);
    if (action === "off") {
      disable();
    } else if (action === "list") {
      enable();
      setTimeout(() => openCatalog(false), 60);
    } else if (action === "print") {
      enable();
      setTimeout(() => openCatalog(true), 60);
    } else if (action === "on" || readSession(SS_ENABLED) === "1") {
      enable();
    }

    window.FiveIdiomsScreen = {
      enable,
      disable,
      openCatalog,
      getCurrent: () => lastInfo,
      catalog: SCREEN_CATALOG,
      markdown: formatCatalogMarkdown,
    };
  }

  return { init, update, enable, disable, openCatalog, getCurrent: () => lastInfo };
}
