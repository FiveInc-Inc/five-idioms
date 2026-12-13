/**
 * 五分典 FiveIdioms — Audio QA 逐條讀音校對台控制器
 *
 * 專為批次聽音驗證 R2 上 6,652 顆 Azure 神經語音 MP3 設計：
 * - 內建台灣高風險破音字快篩、208 條教育部形音辨誤、已套用導讀修正表覆驗
 * - 每條直接提供 女詞 / 女例 / 男詞 / 男例 4 顆 MP3 直播鈕（含 AUDIO_FILE_REVISIONS 破快取）
 * - 支援自動連續盲審與全鍵盤操作（Space / 1-4 / O / F / ↑↓）
 * - 校對狀態持久化於 localStorage，一鍵複製錯音修正清單與 JSON 匯出匯入
 */

import { AUDIO_FILE_REVISIONS, TTS_PRONUNCIATION_FIXES } from "./audio-engine.js";
import { DataStore } from "./data-store.js";
import { alignIdiomRuby } from "./quiz-engine.js";

const AUDIT_STORAGE_KEY = "fiveidioms_audio_audit_v1";
const PAGE_SIZE = 50;

// 台灣國語 TTS 高風險破音字集合（依實戰與教育部《國語一字多音審訂表》整理）
const HIGH_RISK_POLYPHONES = new Set(
  Array.from(
    "中降血強長數重露鮮差當載間行樂好惡少冠供角率塞宿省和炮扛艾胖否更拾臭號車縫薄葉藉參說削髮量阿屏暴便見委蛇處朝傳度難彈調轉切稱興應空散落禁累磨曲折著種解假校覺看埋蒙模寧泡鋪奇悄翹圈任喪色舍似提挑貼吐為系相咽要暈藏曾扎占漲正只鑽"
  )
);

const PRESET_TRACKS = {
  fw: [["hsiaochen", "word"]],
  mw: [["yunjhe", "word"]],
  fmw: [
    ["hsiaochen", "word"],
    ["yunjhe", "word"],
  ],
  fwe: [
    ["hsiaochen", "word"],
    ["hsiaochen", "ex"],
  ],
  mwe: [
    ["yunjhe", "word"],
    ["yunjhe", "ex"],
  ],
  all4: [
    ["hsiaochen", "word"],
    ["hsiaochen", "ex"],
    ["yunjhe", "word"],
    ["yunjhe", "ex"],
  ],
};

const $ = (sel) => document.querySelector(sel);

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const REVIEWER_KEY = "fiveidioms_audio_reviewer_v1";

const store = new DataStore();
let allItems = [];
let filteredItems = [];
let page = 0;
let activeId = "";
let auditMap = loadAuditMap(); // { [id]: { status: "ok" | "doubt" | "flag", note: string, reviewer?: string, updatedAt: string } }

// 多人分組狀態（純本機安全模式，不互相覆蓋）
let activePart = 0; // 1-based 分組編號，0 代表不分組顯示整個 scope
let activeParts = 0;
let groupModalMode = "poly8";

let currentAudio = null;
let playSeq = 0;
let autoplayRunning = false;
let toastTimer = null;

function showToast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function getReviewerName() {
  try {
    return ($("#audit-reviewer")?.value || localStorage.getItem(REVIEWER_KEY) || "").trim().slice(0, 24);
  } catch {
    return "";
  }
}

function setReviewerName(val) {
  const clean = String(val || "").trim().slice(0, 24);
  try {
    if (clean) localStorage.setItem(REVIEWER_KEY, clean);
    else localStorage.removeItem(REVIEWER_KEY);
  } catch {
    // ignore
  }
}

function loadAuditMap() {
  try {
    const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveAuditMap() {
  try {
    localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(auditMap));
  } catch {
    showToast("本機儲存空間不足，請立即匯出 JSON 備份");
  }
}

function hasPolyphone(item) {
  for (const ch of Array.from(item.w || "")) {
    if (HIGH_RISK_POLYPHONES.has(ch)) return true;
  }
  return false;
}

function getAppliedFix(item) {
  const hits = [];
  const ex = item.exIdx >= 0 ? item.exs?.[item.exIdx] || "" : "";
  const combined = `${item.w || ""} ${ex}`;
  for (const [orig, spoken] of Object.entries(TTS_PRONUNCIATION_FIXES)) {
    if (orig !== spoken && combined.includes(orig)) {
      hits.push(`${orig}→${spoken}`);
    }
  }
  return hits;
}

function audioUrl(voice, item, kind) {
  const suffix = kind === "ex" ? "_ex.mp3" : ".mp3";
  const rev = AUDIO_FILE_REVISIONS[item.id] || 0;
  return `audio/${voice}/${item.id}${suffix}${rev ? `?v=${rev}` : ""}`;
}

function stopPlayback({ stopAuto = false } = {}) {
  playSeq += 1;
  if (stopAuto) {
    autoplayRunning = false;
    updateAutoplayBtn();
  }
  if (currentAudio) {
    try {
      currentAudio.onended = null;
      currentAudio.onerror = null;
      currentAudio.pause();
    } catch {
      // ignore
    }
  }
  document.querySelectorAll(".play-chip.is-playing").forEach((el) => el.classList.remove("is-playing"));
}

function playTrack(item, voice, kind, btnEl = null, mySeq = null) {
  const seq = mySeq ?? ++playSeq;
  if (mySeq === null) {
    if (currentAudio) {
      try {
        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio.pause();
      } catch {
        // ignore
      }
    }
    document.querySelectorAll(".play-chip.is-playing").forEach((el) => el.classList.remove("is-playing"));
  }

  const targetBtn =
    btnEl || document.querySelector(`.play-chip[data-id="${item.id}"][data-voice="${voice}"][data-kind="${kind}"]`);
  const url = audioUrl(voice, item, kind);
  const rate = Number($("#audit-rate")?.value || 1.0);

  return new Promise((resolve) => {
    if (seq !== playSeq) return resolve(false);
    const el = currentAudio || new Audio();
    currentAudio = el;
    el.preload = "auto";
    el.playsInline = true;
    el.src = url;
    el.playbackRate = Math.max(0.6, Math.min(1.5, rate));

    targetBtn?.classList.remove("is-err");
    targetBtn?.classList.add("is-playing");

    const done = (ok) => {
      el.onended = null;
      el.onerror = null;
      targetBtn?.classList.remove("is-playing");
      if (!ok) targetBtn?.classList.add("is-err");
      resolve(ok && seq === playSeq);
    };

    el.onended = () => done(true);
    el.onerror = () => {
      showToast(`音檔載入失敗：${url}`);
      done(false);
    };
    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => done(false));
    }
  });
}

async function playItemPreset(item, mySeq = null) {
  const presetKey = $("#audit-preset")?.value || "fmw";
  const tracks = PRESET_TRACKS[presetKey] || PRESET_TRACKS.fmw;
  const seq = mySeq ?? ++playSeq;
  if (mySeq === null) {
    if (currentAudio) {
      try {
        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio.pause();
      } catch {
        // ignore
      }
    }
    document.querySelectorAll(".play-chip.is-playing").forEach((el) => el.classList.remove("is-playing"));
  }

  for (const [voice, kind] of tracks) {
    if (seq !== playSeq) return false;
    if (kind === "ex" && !(item.exIdx >= 0 && item.exs?.[item.exIdx])) continue;
    await playTrack(item, voice, kind, null, seq);
    if (seq !== playSeq) return false;
    await sleep(220);
  }
  return seq === playSeq;
}

function updateAutoplayBtn() {
  const btn = $("#btn-autoplay");
  if (!btn) return;
  btn.textContent = autoplayRunning ? "⏸ 暫停連聽" : "▶ 開始自動連聽";
}

async function toggleAutoplay() {
  if (autoplayRunning) {
    stopPlayback({ stopAuto: true });
    return;
  }
  if (filteredItems.length === 0) {
    showToast("目前篩選沒有可播的條目");
    return;
  }

  autoplayRunning = true;
  updateAutoplayBtn();
  const seq = ++playSeq;

  let idx = filteredItems.findIndex((it) => it.id === activeId);
  if (idx < 0) idx = page * PAGE_SIZE;

  while (autoplayRunning && seq === playSeq && idx < filteredItems.length) {
    const item = filteredItems[idx];
    const targetPage = Math.floor(idx / PAGE_SIZE);
    if (targetPage !== page) {
      page = targetPage;
      renderList();
    }
    setActiveRow(item.id, { scroll: true });
    await playItemPreset(item, seq);
    if (!autoplayRunning || seq !== playSeq) break;
    await sleep(600);
    if (!autoplayRunning || seq !== playSeq) break;
    idx += 1;
  }

  if (seq === playSeq) {
    autoplayRunning = false;
    updateAutoplayBtn();
  }
}

function renderRubyWord(item) {
  const res = alignIdiomRuby(item.w, item.zyPrimary || item.zy);
  if (!res.aligned) {
    return `<span class="idiom-ruby"><ruby>${esc(item.w)}<rt>${esc(res.zy)}</rt></ruby></span>`;
  }
  const inner = res.pairs
    .map((p) => {
      if (!p.isHan) return esc(p.ch);
      const cls = HIGH_RISK_POLYPHONES.has(p.ch) ? ' class="poly-hl"' : "";
      return `<ruby><span${cls}>${esc(p.ch)}</span><rt>${esc(p.zy)}</rt></ruby>`;
    })
    .join("");
  return `<span class="idiom-ruby">${inner}</span>`;
}

function highlightIdiomInExample(ex = "", w = "") {
  if (!ex) return `<span style="color:var(--ink-muted);">（此條無首選例句音檔）</span>`;
  if (!w || !ex.includes(w)) return esc(ex);
  return ex.split(w).map((seg) => esc(seg)).join(`<mark>${esc(w)}</mark>`);
}

function updateKpis() {
  let okCount = 0;
  let doubtCount = 0;
  let flagCount = 0;
  for (const item of allItems) {
    const rec = auditMap[item.id];
    if (rec?.status === "ok") okCount += 1;
    else if (rec?.status === "doubt") doubtCount += 1;
    else if (rec?.status === "flag") flagCount += 1;
  }
  const todoCount = Math.max(0, allItems.length - okCount - doubtCount - flagCount);
  $("#kpi-filtered").textContent = `${filteredItems.length} / ${allItems.length}`;
  $("#kpi-ok").textContent = String(okCount);
  const doubtEl = $("#kpi-doubt");
  if (doubtEl) doubtEl.textContent = String(doubtCount);
  $("#kpi-flag").textContent = String(flagCount);
  $("#kpi-todo").textContent = String(todoCount);
}

const SCOPE_TITLES = {
  polyphone: "高風險破音字",
  xingyin: "教育部形音辨誤",
  fixed: "已加導讀修正表",
  all: "全庫 6 級",
  1: "Level 1（會考基礎）",
  2: "Level 2（會考高頻）",
  3: "Level 3（學測核心）",
  4: "Level 4（學測進階）",
  5: "Level 5（文言典故）",
  6: "Level 6（深廣寫作）",
};

function getScopeItems(scope) {
  return allItems.filter((item) => {
    if (scope === "polyphone") return hasPolyphone(item);
    if (scope === "xingyin") return Boolean(item.flags?.hasXingYin);
    if (scope === "fixed") return getAppliedFix(item).length > 0;
    if (/^[1-6]$/.test(scope)) return item.l === Number(scope);
    return true;
  });
}

function slicePart(items, part, parts) {
  if (!part || !parts || parts <= 1 || part < 1 || part > parts) {
    return { items, startIdx: 0, endIdx: items.length };
  }
  const startIdx = Math.floor(((part - 1) * items.length) / parts);
  const endIdx = Math.floor((part * items.length) / parts);
  return { items: items.slice(startIdx, endIdx), startIdx, endIdx };
}

function renderGroupBanner(scope, partInfo) {
  const banner = $("#audit-group-banner");
  if (!banner) return;
  if (!activePart || !activeParts || activeParts <= 1) {
    banner.style.display = "none";
    return;
  }
  const items = partInfo.items;
  const firstId = items[0]?.id || "";
  const lastId = items[items.length - 1]?.id || "";
  let ok = 0;
  let doubt = 0;
  let flag = 0;
  for (const it of items) {
    const st = auditMap[it.id]?.status;
    if (st === "ok") ok += 1;
    else if (st === "doubt") doubt += 1;
    else if (st === "flag") flag += 1;
  }
  const scopeLabel = SCOPE_TITLES[scope] || scope;
  banner.style.display = "flex";
  banner.innerHTML = `
    <div>
      <strong>🎯 目前分組任務：${esc(scopeLabel)} 第 ${activePart} / ${activeParts} 組</strong>
      <span style="margin-left:8px;color:var(--ink-secondary);">本組共 ${items.length} 條（${esc(firstId)} ～ ${esc(lastId)}）｜本機進度 ✅ ${ok} · ❓ ${doubt} · 🚩 ${flag}</span>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <button type="button" class="btn btn-sm" id="banner-switch-group">👥 切換其他組</button>
      <button type="button" class="btn btn-sm" id="banner-clear-part">看全部條目</button>
    </div>
  `;
  $("#banner-switch-group")?.addEventListener("click", () => openGroupModal());
  $("#banner-clear-part")?.addEventListener("click", () => {
    activePart = 0;
    activeParts = 0;
    syncUrlParams();
    applyFilter({ resetPage: true });
  });
}

function syncUrlParams() {
  try {
    const url = new URL(window.location.href);
    const scope = $("#audit-scope").value;
    url.searchParams.set("scope", scope);
    if (activePart > 0 && activeParts > 1) {
      url.searchParams.set("part", String(activePart));
      url.searchParams.set("parts", String(activeParts));
    } else {
      url.searchParams.delete("part");
      url.searchParams.delete("parts");
    }
    window.history.replaceState({}, "", url.toString());
  } catch {
    // ignore
  }
}

function applyFilter({ resetPage = true } = {}) {
  const scope = $("#audit-scope").value;
  const statusFilter = $("#audit-status").value;
  const q = ($("#audit-search").value || "").trim().toLowerCase();

  const scopePool = getScopeItems(scope);
  const partInfo = slicePart(scopePool, activePart, activeParts);
  renderGroupBanner(scope, partInfo);

  filteredItems = partInfo.items.filter((item) => {
    const st = auditMap[item.id]?.status || "todo";
    if (statusFilter !== "all" && st !== statusFilter) return false;

    if (q) {
      const ex = item.exIdx >= 0 ? item.exs?.[item.exIdx] || "" : "";
      const note = auditMap[item.id]?.note || "";
      const rev = auditMap[item.id]?.reviewer || "";
      const hay = `${item.id} ${item.w} ${item.zy} ${item.zyPrimary} ${item.py} ${ex} ${note} ${rev}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (resetPage) page = 0;
  const maxPage = Math.max(0, Math.ceil(filteredItems.length / PAGE_SIZE) - 1);
  if (page > maxPage) page = maxPage;

  updateKpis();
  renderList();
}

function scrollRowIntoClearView(row) {
  if (!row) return;
  const stickyEl = document.querySelector(".audit-sticky");
  const topbarEl = document.querySelector(".topbar");
  const safeTop =
    Math.max(
      stickyEl ? stickyEl.getBoundingClientRect().bottom : 0,
      topbarEl ? topbarEl.getBoundingClientRect().bottom : 0
    ) + 14;
  const rect = row.getBoundingClientRect();
  const availH = Math.max(120, window.innerHeight - safeTop);
  const desiredTop = safeTop + Math.min(44, Math.max(8, (availH - rect.height) * 0.2));
  const targetY = window.scrollY + rect.top - desiredTop;
  window.scrollTo({ top: Math.max(0, targetY), behavior: "smooth" });
}

function setActiveRow(id, { scroll = false } = {}) {
  activeId = id;
  document.querySelectorAll(".audit-row.is-active").forEach((el) => el.classList.remove("is-active"));
  const row = document.querySelector(`.audit-row[data-row-id="${id}"]`);
  if (row) {
    row.classList.add("is-active");
    if (scroll) {
      scrollRowIntoClearView(row);
    }
  }
}

function setStatus(id, status, { focusNote = false, advanceOnOk = false } = {}) {
  const reviewer = getReviewerName();
  if (!status) {
    delete auditMap[id];
  } else {
    const prev = auditMap[id] || { note: "" };
    auditMap[id] = {
      status,
      note: prev.note || "",
      reviewer: reviewer || prev.reviewer || "",
      updatedAt: new Date().toISOString(),
    };
  }
  saveAuditMap();
  updateKpis();
  if (activePart > 0 && activeParts > 1) {
    const scope = $("#audit-scope").value;
    renderGroupBanner(scope, slicePart(getScopeItems(scope), activePart, activeParts));
  }

  const statusFilter = $("#audit-status").value;
  if (statusFilter !== "all") {
    applyFilter({ resetPage: false });
  } else {
    updateSingleRowDom(id);
  }

  if (focusNote) {
    const row = document.querySelector(`.audit-row[data-row-id="${id}"]`);
    if (row) scrollRowIntoClearView(row);
    const input = document.querySelector(`.audit-note-input[data-note-id="${id}"]`);
    if (input) {
      input.focus({ preventScroll: true });
      input.select();
    }
  } else if (advanceOnOk) {
    moveActive(1, { autoPlay: true });
  }
}

function updateSingleRowDom(id) {
  const row = document.querySelector(`.audit-row[data-row-id="${id}"]`);
  if (!row) return;
  const rec = auditMap[id] || {};
  row.classList.toggle("status-ok", rec.status === "ok");
  row.classList.toggle("status-doubt", rec.status === "doubt");
  row.classList.toggle("status-flag", rec.status === "flag");
  row.querySelector('[data-mark="ok"]')?.classList.toggle("active", rec.status === "ok");
  row.querySelector('[data-mark="doubt"]')?.classList.toggle("active", rec.status === "doubt");
  row.querySelector('[data-mark="flag"]')?.classList.toggle("active", rec.status === "flag");
  const noteWrap = row.querySelector("[data-note-wrap]");
  if (noteWrap) {
    noteWrap.style.display = rec.status === "flag" || rec.status === "doubt" || rec.note ? "flex" : "none";
  }
}

function moveActive(delta, { autoPlay = false } = {}) {
  if (filteredItems.length === 0) return;
  let idx = filteredItems.findIndex((it) => it.id === activeId);
  if (idx < 0) idx = page * PAGE_SIZE;
  else idx = Math.max(0, Math.min(filteredItems.length - 1, idx + delta));

  const targetPage = Math.floor(idx / PAGE_SIZE);
  if (targetPage !== page) {
    page = targetPage;
    renderList();
  }
  const item = filteredItems[idx];
  setActiveRow(item.id, { scroll: true });
  if (autoPlay) {
    playItemPreset(item);
  }
}

function renderList() {
  const listEl = $("#audit-list");
  const pagerEl = $("#audit-pager");

  if (filteredItems.length === 0) {
    listEl.innerHTML = `<p class="section-meta" style="padding:24px;text-align:center;">沒有符合篩選條件的條目。</p>`;
    pagerEl.innerHTML = "";
    return;
  }

  const start = page * PAGE_SIZE;
  const slice = filteredItems.slice(start, start + PAGE_SIZE);
  if (!slice.some((x) => x.id === activeId)) {
    activeId = slice[0].id;
  }

  listEl.innerHTML = slice
    .map((item) => {
      const rec = auditMap[item.id] || {};
      const ex = item.exIdx >= 0 ? item.exs?.[item.exIdx] || "" : "";
      const fixes = getAppliedFix(item);
      const rev = AUDIO_FILE_REVISIONS[item.id] || 0;
      const rowCls = [
        "audit-row",
        item.id === activeId ? "is-active" : "",
        rec.status === "ok" ? "status-ok" : "",
        rec.status === "doubt" ? "status-doubt" : "",
        rec.status === "flag" ? "status-flag" : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `
        <article class="${rowCls}" data-row-id="${esc(item.id)}">
          <div class="audit-row-top">
            <div class="audit-id-col">
              <button type="button" class="audit-id-btn" data-copy-id="${esc(item.id)}" title="點擊複製 ID">${esc(item.id)}</button>
              <span class="mini-badge">L${item.l}</span>
              <div class="audit-word">${renderRubyWord(item)}</div>
              ${item.flags?.hasXingYin ? `<span class="mini-badge xy">形音</span>` : ""}
              ${fixes.length ? `<span class="audit-fix-pill">導讀：${esc(fixes.join("、"))}</span>` : ""}
              ${rev ? `<span class="mini-badge mastered">v${rev} 已重錄</span>` : ""}
            </div>
            <div class="audit-zy-full">${esc(item.zy)}</div>
          </div>

          <p class="audit-ex-line">${highlightIdiomInExample(ex, item.w)}</p>
          ${item.xy ? `<p class="audit-ex-line" style="font-size:0.82rem;color:var(--warm);">⚠️ ${esc(item.xy)}</p>` : ""}

          <div class="audit-controls">
            <div class="audit-play-group">
              <button type="button" class="play-chip" data-id="${esc(item.id)}" data-voice="hsiaochen" data-kind="word">▶ 1 女詞</button>
              ${ex ? `<button type="button" class="play-chip" data-id="${esc(item.id)}" data-voice="hsiaochen" data-kind="ex">▶ 2 女例</button>` : ""}
              <button type="button" class="play-chip" data-id="${esc(item.id)}" data-voice="yunjhe" data-kind="word">▶ 3 男詞</button>
              ${ex ? `<button type="button" class="play-chip" data-id="${esc(item.id)}" data-voice="yunjhe" data-kind="ex">▶ 4 男例</button>` : ""}
            </div>

            <div class="audit-mark-group">
              <button type="button" class="mark-btn ok ${rec.status === "ok" ? "active" : ""}" data-mark="ok" data-mark-id="${esc(item.id)}">✅ OK</button>
              <button type="button" class="mark-btn doubt ${rec.status === "doubt" ? "active" : ""}" data-mark="doubt" data-mark-id="${esc(item.id)}">❓ 有疑慮</button>
              <button type="button" class="mark-btn flag ${rec.status === "flag" ? "active" : ""}" data-mark="flag" data-mark-id="${esc(item.id)}">🚩 錯音</button>
              <button type="button" class="mark-btn" data-mark="clear" data-mark-id="${esc(item.id)}" title="清除標記">↺</button>
            </div>
          </div>

          <div class="audit-note-wrap" data-note-wrap style="display: ${rec.status === "flag" || rec.status === "doubt" || rec.note ? "flex" : "none"};">
            <input
              type="text"
              class="audit-note-input"
              data-note-id="${esc(item.id)}"
              value="${esc(rec.note || "")}"
              placeholder="填寫疑慮或錯音說明（例如：僅男詞念錯、中要四聲、捲舌偏輕…）"
            />
          </div>
        </article>
      `;
    })
    .join("");

  // Bind row interactions
  listEl.querySelectorAll(".audit-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target.closest("button, input")) return;
      setActiveRow(row.dataset.rowId);
    });
  });

  listEl.querySelectorAll("[data-copy-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyId);
        showToast(`已複製 ${btn.dataset.copyId}`);
      } catch {
        showToast(btn.dataset.copyId);
      }
    });
  });

  listEl.querySelectorAll(".play-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopPlayback({ stopAuto: true });
      const item = store.getById(btn.dataset.id);
      if (!item) return;
      setActiveRow(item.id);
      playTrack(item, btn.dataset.voice, btn.dataset.kind, btn);
    });
  });

  listEl.querySelectorAll("[data-mark]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.markId;
      const act = btn.dataset.mark;
      setActiveRow(id);
      if (act === "clear") setStatus(id, "");
      else if (act === "flag") setStatus(id, "flag", { focusNote: true });
      else if (act === "doubt") setStatus(id, "doubt", { focusNote: true });
      else setStatus(id, "ok");
    });
  });

  listEl.querySelectorAll(".audit-note-input").forEach((inp) => {
    inp.addEventListener("input", () => {
      const id = inp.dataset.noteId;
      const prev = auditMap[id] || { status: "doubt" };
      auditMap[id] = {
        status: prev.status || "doubt",
        note: inp.value,
        reviewer: getReviewerName() || prev.reviewer || "",
        updatedAt: new Date().toISOString(),
      };
      saveAuditMap();
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        inp.blur();
        moveActive(1, { autoPlay: false });
      }
    });
  });

  // Pager
  const totalPages = Math.ceil(filteredItems.length / PAGE_SIZE);
  pagerEl.innerHTML = `
    <button type="button" class="btn btn-sm" id="pg-prev" ${page <= 0 ? "disabled" : ""}>← 上一頁</button>
    <span class="section-meta">第 ${page + 1} / ${totalPages} 頁（顯示第 ${start + 1}–${Math.min(start + PAGE_SIZE, filteredItems.length)} 條，共 ${filteredItems.length} 條）</span>
    <button type="button" class="btn btn-sm" id="pg-next" ${page >= totalPages - 1 ? "disabled" : ""}>下一頁 →</button>
  `;
  $("#pg-prev")?.addEventListener("click", () => {
    page = Math.max(0, page - 1);
    renderList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#pg-next")?.addEventListener("click", () => {
    page = Math.min(totalPages - 1, page + 1);
    renderList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function buildReportItems() {
  const scope = $("#audit-scope")?.value || "all";
  const targetPool =
    activePart > 0 && activeParts > 1 ? slicePart(getScopeItems(scope), activePart, activeParts).items : allItems;
  const flagged = [];
  const doubted = [];
  for (const item of targetPool) {
    const rec = auditMap[item.id];
    if (!rec) continue;
    const entry = {
      id: item.id,
      w: item.w,
      zyPrimary: item.zyPrimary,
      note: (rec.note || "").trim(),
    };
    if (rec.status === "flag") flagged.push(entry);
    else if (rec.status === "doubt") doubted.push(entry);
  }
  return { flagged, doubted };
}

function buildGroupShareUrl(scope, part = 0, parts = 0) {
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams();
  params.set("scope", scope);
  if (part > 0 && parts > 1) {
    params.set("part", String(part));
    params.set("parts", String(parts));
  }
  // 讓 LINE 群組點擊時自動喚起外部瀏覽器，避免內建瀏覽器音檔受限
  params.set("openExternalBrowser", "1");
  return `${base}?${params.toString()}`;
}

function buildGroupEntries(mode = groupModalMode) {
  const entries = [];
  if (mode === "levels6") {
    for (let lv = 1; lv <= 6; lv++) {
      const items = getScopeItems(String(lv));
      entries.push({
        title: `Level ${lv}（${SCOPE_TITLES[String(lv)].replace(/^Level \d+（|）$/g, "")}）`,
        scope: String(lv),
        part: 0,
        parts: 0,
        items,
        url: buildGroupShareUrl(String(lv), 0, 0),
      });
    }
    return entries;
  }

  const scope = mode === "all16" ? "all" : "polyphone";
  const parts = mode === "all16" ? 16 : 8;
  const labelPrefix = mode === "all16" ? "全庫" : "高風險破音字";
  const pool = getScopeItems(scope);

  for (let p = 1; p <= parts; p++) {
    const info = slicePart(pool, p, parts);
    entries.push({
      title: `${labelPrefix} 第 ${p} / ${parts} 組`,
      scope,
      part: p,
      parts,
      items: info.items,
      url: buildGroupShareUrl(scope, p, parts),
    });
  }
  return entries;
}

function renderGroupCards() {
  const wrap = $("#group-cards-wrap");
  if (!wrap) return;
  const curScope = $("#audit-scope").value;
  const entries = buildGroupEntries(groupModalMode);

  wrap.innerHTML = entries
    .map((g, idx) => {
      let ok = 0;
      let doubt = 0;
      let flag = 0;
      for (const it of g.items) {
        const st = auditMap[it.id]?.status;
        if (st === "ok") ok += 1;
        else if (st === "doubt") doubt += 1;
        else if (st === "flag") flag += 1;
      }
      const donePct = g.items.length ? Math.round(((ok + doubt + flag) / g.items.length) * 100) : 0;
      const firstW = g.items[0]?.w || "";
      const lastW = g.items[g.items.length - 1]?.w || "";
      const isCurrent =
        g.scope === curScope &&
        ((g.parts === 0 && activeParts === 0) || (g.part === activePart && g.parts === activeParts));

      return `
        <div class="group-card ${isCurrent ? "is-current" : ""}">
          <div class="group-card-head">
            <span>${esc(g.title)}</span>
            <span class="mini-badge ${donePct === 100 ? "mastered" : ""}">${donePct}%</span>
          </div>
          <div class="group-card-meta">
            共 ${g.items.length} 條（${esc(firstW)} ～ ${esc(lastW)}）｜✅ ${ok} · ❓ ${doubt} · 🚩 ${flag}
          </div>
          <div class="group-card-actions">
            <button type="button" class="btn btn-sm btn-primary" data-copy-group="${idx}">🔗 複製連結</button>
            <button type="button" class="btn btn-sm" data-enter-group="${idx}">▶ 進入此組</button>
          </div>
        </div>
      `;
    })
    .join("");

  wrap.querySelectorAll("[data-copy-group]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const g = entries[Number(btn.dataset.copyGroup)];
      if (!g) return;
      const text = `🎧 五分典讀音校對｜${g.title}（共 ${g.items.length} 條）\n${g.url}\n聽完若有不確定的音請按 ❓ 有疑慮或 🚩 錯音，最後按「📋 複製回報清單」貼回群組即可！`;
      try {
        await navigator.clipboard.writeText(text);
        showToast(`已複製「${g.title}」連結，可直接貼 LINE！`);
      } catch {
        showToast(g.url);
      }
    });
  });

  wrap.querySelectorAll("[data-enter-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = entries[Number(btn.dataset.enterGroup)];
      if (!g) return;
      $("#audit-scope").value = g.scope;
      activePart = g.part;
      activeParts = g.parts;
      syncUrlParams();
      closeGroupModal();
      applyFilter({ resetPage: true });
      showToast(`已切換至「${g.title}」`);
    });
  });
}

function openGroupModal() {
  renderGroupCards();
  $("#group-modal")?.classList.add("open");
}

function closeGroupModal() {
  $("#group-modal")?.classList.remove("open");
}

function bindEvents() {
  const themes = [
    { id: "paper", label: "宣紙" },
    { id: "dark", label: "夜間" },
    { id: "eink", label: "電子紙" },
  ];
  let themeIdx = 0;
  $("#audit-theme-btn").addEventListener("click", () => {
    themeIdx = (themeIdx + 1) % themes.length;
    document.documentElement.dataset.theme = themes[themeIdx].id;
    $("#audit-theme-btn").textContent = themes[themeIdx].label;
  });

  $("#btn-open-groups")?.addEventListener("click", openGroupModal);
  $("#group-modal-close")?.addEventListener("click", closeGroupModal);
  $("#group-modal")?.addEventListener("click", (e) => {
    if (e.target === $("#group-modal")) closeGroupModal();
  });

  document.querySelectorAll("#group-mode-tabs .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      groupModalMode = btn.dataset.gmode;
      document.querySelectorAll("#group-mode-tabs .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderGroupCards();
    });
  });

  $("#btn-copy-all-groups")?.addEventListener("click", async () => {
    const entries = buildGroupEntries(groupModalMode);
    const header =
      groupModalMode === "poly8"
        ? "🎧 五分典讀音校對任務（高風險破音字 8 組，每組約 51 條，請認領一組幫忙聽！）"
        : groupModalMode === "levels6"
          ? "🎧 五分典讀音校對任務（依 L1–L6 分 6 組，請認領一組幫忙聽！）"
          : "🎧 五分典讀音校對任務（全庫 1,664 條拆 16 組，每組約 104 條，請認領一組幫忙聽！）";
    const lines = entries.map((g, i) => `${i + 1}. ${g.title}（${g.items.length}條）\n${g.url}`);
    const payload = `${header}\n\n${lines.join("\n\n")}\n\n💡 每人點自己的連結只會存本機（不會互相蓋掉），聽完對怪怪的音按 ❓ 有疑慮 或 🚩 錯音，最後點「📋 複製回報清單」貼回群組即可！`;
    try {
      await navigator.clipboard.writeText(payload);
      showToast(`已複製全 ${entries.length} 組 LINE 群組認領表！`);
    } catch {
      showToast("複製失敗，請改用單組複製按鈕");
    }
  });

  $("#audit-reviewer")?.addEventListener("input", (e) => {
    setReviewerName(e.target.value);
  });

  let searchTimer = null;
  $("#audit-search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applyFilter({ resetPage: true }), 120);
  });
  $("#audit-scope").addEventListener("change", () => {
    activePart = 0;
    activeParts = 0;
    syncUrlParams();
    applyFilter({ resetPage: true });
  });
  $("#audit-status").addEventListener("change", () => applyFilter({ resetPage: true }));
  $("#btn-autoplay").addEventListener("click", toggleAutoplay);

  $("#btn-copy-flags").addEventListener("click", async () => {
    const { flagged, doubted } = buildReportItems();
    const total = flagged.length + doubted.length;
    if (total === 0) {
      showToast("目前尚未標記任何 🚩 錯音或 ❓ 有疑慮條目");
      return;
    }
    const reviewer = getReviewerName();
    const scope = $("#audit-scope").value;
    const groupTitle =
      activePart > 0 && activeParts > 1
        ? `${SCOPE_TITLES[scope] || scope} 第 ${activePart}/${activeParts} 組`
        : "全庫";

    const sections = [`🎧 五分典讀音回報（${groupTitle}${reviewer ? ` · 回報人：${reviewer}` : ""}）`];
    if (flagged.length) {
      sections.push(
        `\n🚩 確定錯音（${flagged.length} 條）：\n` +
          flagged.map((x) => `${x.id} ${x.w} (${x.zyPrimary})${x.note ? ` → ${x.note}` : ""}`).join("\n")
      );
    }
    if (doubted.length) {
      sections.push(
        `\n❓ 有疑慮待複核（${doubted.length} 條）：\n` +
          doubted.map((x) => `${x.id} ${x.w} (${x.zyPrimary})${x.note ? ` → ${x.note}` : ""}`).join("\n")
      );
    }
    const allIds = [...flagged, ...doubted].map((x) => x.id).join(" ");
    sections.push(`\nonly_ids: ${allIds}`);
    const payload = sections.join("\n");

    try {
      await navigator.clipboard.writeText(payload);
      showToast(`已複製回報清單（🚩 ${flagged.length} · ❓ ${doubted.length}），可直接貼回群組！`);
    } catch {
      const blob = new Blob([payload], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `five-idioms-audio-report-${new Date().toISOString().slice(0, 10)}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("已下載回報清單文字檔");
    }
  });

  $("#btn-export-audit").addEventListener("click", () => {
    const { flagged, doubted } = buildReportItems();
    const payload = {
      schema: "five-idioms-audio-audit-v1",
      exportedAt: new Date().toISOString(),
      reviewer: getReviewerName(),
      records: auditMap,
      flagged,
      doubted,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `five-idioms-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("已匯出全部校對紀錄 JSON");
  });

  $("#input-import-audit").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const incoming = data.records || data;
      if (!incoming || typeof incoming !== "object") throw new Error("格式無效");
      auditMap = { ...auditMap, ...incoming };
      saveAuditMap();
      applyFilter({ resetPage: false });
      showToast("已合併匯入校對紀錄！");
    } catch (err) {
      showToast(`匯入失敗：${err.message}`);
    } finally {
      e.target.value = "";
    }
  });

  // 鍵盤快速審核快捷鍵
  document.addEventListener("keydown", (e) => {
    if ($("#group-modal")?.classList.contains("open")) {
      if (e.key === "Escape") closeGroupModal();
      return;
    }
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const item = store.getById(activeId);

    if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") {
      e.preventDefault();
      moveActive(1, { autoPlay: false });
    } else if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") {
      e.preventDefault();
      moveActive(-1, { autoPlay: false });
    } else if (e.key === " " && item) {
      e.preventDefault();
      stopPlayback({ stopAuto: true });
      playItemPreset(item);
    } else if (item && /^[1-4]$/.test(e.key)) {
      e.preventDefault();
      stopPlayback({ stopAuto: true });
      const map = {
        1: ["hsiaochen", "word"],
        2: ["hsiaochen", "ex"],
        3: ["yunjhe", "word"],
        4: ["yunjhe", "ex"],
      };
      const [v, k] = map[e.key];
      playTrack(item, v, k);
    } else if ((e.key === "o" || e.key === "O") && item) {
      e.preventDefault();
      stopPlayback({ stopAuto: true });
      setStatus(item.id, "ok", { advanceOnOk: true });
    } else if ((e.key === "d" || e.key === "D" || e.key === "?") && item) {
      e.preventDefault();
      stopPlayback({ stopAuto: true });
      setStatus(item.id, "doubt", { focusNote: true });
    } else if ((e.key === "f" || e.key === "F") && item) {
      e.preventDefault();
      stopPlayback({ stopAuto: true });
      setStatus(item.id, "flag", { focusNote: true });
    }
  });
}

function applyUrlParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const scope = params.get("scope");
    if (scope && SCOPE_TITLES[scope]) {
      $("#audit-scope").value = scope;
    }
    const part = Number(params.get("part") || 0);
    const parts = Number(params.get("parts") || 0);
    if (Number.isInteger(part) && Number.isInteger(parts) && parts > 1 && part >= 1 && part <= parts) {
      activePart = part;
      activeParts = parts;
    }
  } catch {
    // ignore
  }
}

async function init() {
  const savedName = getReviewerName();
  if ($("#audit-reviewer") && savedName) {
    $("#audit-reviewer").value = savedName;
  }
  applyUrlParams();
  bindEvents();
  try {
    allItems = await store.loadAll();
    applyFilter({ resetPage: true });
  } catch (err) {
    $("#audit-list").innerHTML = `<p class="section-meta" style="color:var(--danger);">詞庫載入失敗：${esc(err.message)}</p>`;
  }
}

init();
