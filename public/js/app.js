/**
 * 五分典 FiveIdioms — 主應用程式控制器
 */

import { AudioEngine } from "./audio-engine.js";
import { buildAndroidIntentUrl, buildLineShareUrl, detectInAppBrowser } from "./browser-guard.js";
import { DataStore } from "./data-store.js";
import { alignIdiomRuby, buildClozeQuestion, buildMeaningQuestion } from "./quiz-engine.js";
import { createScreenInspector } from "./screen-code.js";
import { buildSessionQueue, computeStats, getMasteryState, reviewCard } from "./srs.js";
import { StatsCollector } from "./stats-client.js";
import {
  computeStreak,
  createEmptyState,
  exportBackupJson,
  loadState,
  parseBackupJson,
  recordDailyActivity,
  saveState,
  todayDateKey,
} from "./storage.js";
import { getSavedSyncCode, setSavedSyncCode, syncWithCloud } from "./sync-client.js";
import { generateSyncCode, isValidSyncCode, normalizeSyncCode } from "./sync-logic.js";

const SCOPE_LABELS = {
  "sh-core": "學測核心 L1–L4",
  jh: "國中會考 L1–L2",
  "sh-adv": "高中進階 L3–L6",
  disc: "易混辨識專區 (353)",
  xingyin: "易錯形音專區 (208)",
  mistakes: "錯題本",
  all: "全部 6 級",
  1: "Level 1 · 會考核心基礎",
  2: "Level 2 · 會考高頻進階",
  3: "Level 3 · 學測核心必考",
  4: "Level 4 · 學測進階辨析",
  5: "Level 5 · 文言典故延伸",
  6: "Level 6 · 深廣寫作精進",
};

const STAGE_BADGE_LABELS = {
  jh: "國中會考",
  "sh-core": "學測核心",
  "sh-adv": "高中進階",
};

const REASON_LABELS = {
  disc: "官方易混對照",
  ant: "反義褒貶干擾",
  char: "同字形似干擾",
  cat: "同使用類別",
  tone: "相反褒貶",
  official_wrong_zy: "官方常見誤讀音",
  official_wrong_char: "官方常見別字",
  tone_var: "聲調辨析",
};

const THEME_CYCLE = [
  { id: "paper", label: "宣紙" },
  { id: "dark", label: "夜間" },
  { id: "eink", label: "電子紙" },
];
const RATE_CYCLE = [0.8, 0.95, 1.0, 1.15];

const MOE_USAGE_NOTICE = `《成語典》公眾授權使用說明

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
(二) 教育部公開之資料與素材有侵害第三人智慧財產權、隱私權或其他權利之疑慮。`;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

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

const store = new DataStore();
const audio = new AudioEngine();
const statsCollector = new StatsCollector();
const screenInspector = createScreenInspector();

let state = loadState();
let currentTab = "home";
let activeModalCode = null;
let inAppBannerVisible = false;
let currentTrends = null;
let activeTrendTab = "hot";

function renderIdiomRubyHtml(word, zyPrimary, { forceShow = false, wrapSpan = true } = {}) {
  const show = forceShow || state.settings.showZhuyin !== false;
  if (!show || !zyPrimary) {
    return esc(word);
  }
  const res = alignIdiomRuby(word, zyPrimary);
  const inner = res.aligned
    ? res.pairs
        .map((p) => (p.isHan ? `<ruby>${esc(p.ch)}<rt>${esc(p.zy)}</rt></ruby>` : esc(p.ch)))
        .join("")
    : `<ruby>${esc(word)}<rt>${esc(res.zy)}</rt></ruby>`;
  return wrapSpan ? `<span class="idiom-ruby">${inner}</span>` : inner;
}

function refreshActiveRubyLabels() {
  for (const mode of ["cloze", "disc"]) {
    const q = quizState[mode].current;
    if (!q || q.kind === "xingyin_pron") continue;
    $$(`#${mode}-choices [data-choice-label]`).forEach((el) => {
      const c = q.choices[Number(el.dataset.choiceLabel)];
      if (c) el.innerHTML = renderIdiomRubyHtml(c.label, c.zy);
    });
  }
}

// 聽音解壓縮（Hash Key -> 故事解壓縮翻牌模式）
const unpack = {
  queue: [],
  index: 0,
  current: null,
  revealed: false,
  easyCount: 0,
  midCount: 0,
  hardItems: [],
  phase: "idle",
};

// 測驗狀態（語境挖空 / 易混辨析共用結構）
const quizState = {
  cloze: { queue: [], index: 0, current: null, answered: false, correctCount: 0, wrongItems: [], phase: "idle" },
  disc: {
    queue: [],
    index: 0,
    current: null,
    answered: false,
    correctCount: 0,
    wrongItems: [],
    phase: "idle",
    subMode: "auto",
  },
};

// 通勤連播狀態
const commute = {
  list: [],
  index: 0,
  playing: false,
  runId: 0,
  sleepMinutes: 0,
  sleepEndsAt: 0,
  sleepTimerId: null,
};

// 詞庫瀏覽狀態
const library = {
  filter: "all",
  query: "",
  limit: 40,
  hasAliasMatch: false,
};

let toastTimer = null;
function showToast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

function updateScreenBadge() {
  const qPhase =
    currentTab === "unpack"
      ? unpack.phase
      : currentTab === "cloze"
        ? quizState.cloze.phase
        : currentTab === "disc"
          ? quizState.disc.phase
          : "idle";
  const syncCode = getSavedSyncCode();
  const audioTag = audio.hasPrebuiltAudio(1) ? `MP3/${state.settings.voice === "yunjhe" ? "男" : "女"}` : "WebSpeech";
  screenInspector.update({
    tab: currentTab,
    quizState: qPhase,
    blindAudioMode: Boolean(state.settings.blindAudioCloze),
    commutePlaying: commute.playing,
    libraryFilter: library.filter,
    hasAliasMatch: library.hasAliasMatch,
    modalCode: activeModalCode,
    inAppBanner: inAppBannerVisible,
    audioTag,
    syncTag: syncCode ? "D1" : "Local",
  });
}

/* ==================== Theme & Audio Topbar ==================== */
function applySettingsToUi() {
  const theme = state.settings.theme || "paper";
  document.documentElement.dataset.theme = theme;
  const themeObj = THEME_CYCLE.find((t) => t.id === theme) || THEME_CYCLE[0];
  $("#btn-theme").textContent = themeObj.label;

  const showZhuyin = state.settings.showZhuyin !== false;
  const btnZhuyin = $("#btn-zhuyin");
  if (btnZhuyin) {
    btnZhuyin.textContent = showZhuyin ? "注音 開" : "注音 關";
    btnZhuyin.classList.toggle("is-on", showZhuyin);
  }

  const autoSpeak = state.settings.unpackAutoSpeak !== false;
  const btnAutoSpeak = $("#unpack-autospeak-btn");
  if (btnAutoSpeak) {
    btnAutoSpeak.textContent = autoSpeak ? "自動播音 開" : "自動播音 關";
    btnAutoSpeak.classList.toggle("is-on", autoSpeak);
  }

  const clozeMode = state.settings.blindAudioCloze ? "blind" : "read";
  $$("#cloze-mode-strip .chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.clozeMode === clozeMode);
  });

  const voice = state.settings.voice || "hsiaochen";
  $("#btn-voice").textContent = voice === "yunjhe" ? "男聲" : "女聲";

  const rate = Number(state.settings.rate || 0.95);
  $("#btn-rate").textContent = `${rate}x`;

  audio.setConfig({ voice, rate });
  $("#audio-engine-badge").textContent = audio.getEngineLabel(1);

  $$("#home-scope-strip .chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.scope === state.settings.selectedScope);
  });
  $$("#commute-pattern-strip .chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pattern === state.settings.commutePattern);
  });
}

function renderInAppBanner() {
  const info = detectInAppBrowser(navigator.userAgent);
  const banner = $("#inapp-banner");
  if (!info.isInApp || !banner) return;

  inAppBannerVisible = true;
  const appNames = { line: "LINE", facebook: "Facebook", instagram: "Instagram", wechat: "WeChat" };
  const appLabel = appNames[info.app] || "通訊軟體";
  const intentUrl = buildAndroidIntentUrl(window.location.href);
  const lineUrl = buildLineShareUrl(window.location.href);

  banner.innerHTML = `
    <strong>偵測到您正在使用 ${esc(appLabel)} 內建瀏覽器</strong>：內建瀏覽器可能限制台灣國語朗讀與背景通勤連播，建議改用外部瀏覽器（Chrome／Safari）開啟。
    <div class="inapp-banner-actions">
      ${
        info.isAndroid
          ? `<a class="btn btn-sm btn-primary" href="${esc(intentUrl)}">以 Chrome 開啟</a>`
          : `<a class="btn btn-sm btn-primary" href="${esc(lineUrl)}">點此跳外部瀏覽器</a>`
      }
      <button type="button" class="btn btn-sm" id="inapp-copy-url">複製網址</button>
      <button type="button" class="btn btn-sm" id="inapp-dismiss">稍後再說</button>
    </div>
  `;
  banner.style.display = "block";
  $("#inapp-copy-url")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("已複製網址，請貼到 Safari／Chrome 開啟");
    } catch {
      showToast("請點選右上角「以預設瀏覽器開啟」");
    }
  });
  $("#inapp-dismiss")?.addEventListener("click", () => {
    banner.style.display = "none";
    inAppBannerVisible = false;
    updateScreenBadge();
  });
}

/* ==================== Navigation ==================== */
async function switchTab(tab, { autoStart = false } = {}) {
  if (tab !== "commute" && commute.playing) {
    stopCommute();
  } else if (tab !== currentTab) {
    audio.stop();
  }
  currentTab = tab;
  $$(".view-panel").forEach((sec) => sec.classList.toggle("active", sec.id === `view-${tab}`));
  $$(".nav-item").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tab));

  if (tab === "home") {
    await renderHome();
  } else if (tab === "unpack") {
    if (autoStart || unpack.phase === "idle") {
      await startUnpack();
    }
  } else if (tab === "cloze") {
    if (autoStart || quizState.cloze.phase === "idle") {
      await startQuiz("cloze");
    }
  } else if (tab === "disc") {
    if (autoStart || quizState.disc.phase === "idle") {
      await startQuiz("disc");
    }
  } else if (tab === "commute") {
    await prepareCommuteQueue();
  } else if (tab === "library") {
    await renderLibrary();
    renderSyncStatus();
  }
  updateScreenBadge();
  window.scrollTo({ top: 0, behavior: "instant" });
}

/* ==================== Home Dashboard ==================== */
async function renderHome() {
  const all = await store.loadAll();
  const stats = computeStats(all, state.progress);
  const streak = computeStreak(state.daily);
  const today = state.daily[todayDateKey()] || { reviewed: 0, correct: 0, listened: 0 };
  const goal = state.settings.dailyGoal || 20;
  const pct = Math.min(100, Math.round((today.reviewed / goal) * 100));

  $("#home-streak").textContent = String(streak);
  $("#kpi-due").textContent = String(stats.due);
  $("#kpi-mistakes").textContent = String(stats.mistakes);
  $("#kpi-mastered").textContent = String(stats.mastered);
  $("#home-goal-text").textContent = `${today.reviewed} / ${goal} 題`;
  $("#home-goal-fill").style.width = `${pct}%`;

  if (today.reviewed >= goal) {
    $("#home-headline").textContent = "今日 5 分鐘成語目標已達標！";
  } else if (stats.mistakes > 0) {
    $("#home-headline").textContent = `有 ${stats.mistakes} 條錯題待攻克，再練 5 分鐘吧`;
  } else if (stats.due > 0) {
    $("#home-headline").textContent = `今天有 ${stats.due} 條成語到期複習`;
  } else {
    $("#home-headline").textContent = "準備好練成語辨析了嗎？";
  }

  const meta = await store.loadMeta();
  const levelList = $("#home-level-list");
  levelList.innerHTML = meta.levels
    .map((lv) => {
      const items = store.levels.get(lv.level) || [];
      const lvStats = computeStats(items, state.progress);
      const lvPct = items.length ? Math.round((lvStats.mastered / items.length) * 100) : 0;
      const stageTag = STAGE_BADGE_LABELS[lv.stage] || "";
      return `
        <div class="level-row" data-jump-level="${lv.level}" role="button" tabindex="0">
          <div class="level-row-top">
            <strong>Level ${lv.level} · ${esc(lv.label)}<span class="stage-tag">${esc(stageTag)}</span></strong>
            <span class="section-meta">精熟 ${lvStats.mastered} / ${lv.count}（易混 ${lv.discCount} · 形音 ${lv.xingYinCount}）</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${lvPct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  levelList.querySelectorAll(".level-row").forEach((row) => {
    const go = () => {
      state.settings.selectedScope = row.dataset.jumpLevel;
      saveState(state);
      applySettingsToUi();
      switchTab("cloze", { autoStart: true });
    };
    row.addEventListener("click", go);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        go();
      }
    });
  });
}

async function loadTrends() {
  const data = await statsCollector.fetchTodayTrends();
  currentTrends = data;
  renderTrends();
}

function renderTrends() {
  const listEl = $("#trends-item-list");
  if (!currentTrends || !currentTrends.configured) {
    $("#trends-learners-count").textContent = "—";
    $("#trends-total-count").textContent = "—";
    $("#trends-total-sub").textContent = "本機離線模式（部署 D1 後自動啟用全台熱度榜）";
    listEl.innerHTML = `<p class="section-meta" style="margin: 6px 0 0;">尚無今日統計資料，開始練習即可記錄！</p>`;
    return;
  }

  $("#trends-learners-count").textContent = String(currentTrends.activeLearners || 0);
  $("#trends-total-count").textContent = String(currentTrends.totalCount || 0);
  $("#trends-total-sub").textContent = `累計練習 ${Number(currentTrends.allTimeCount || 0).toLocaleString()} 題（${currentTrends.date}）`;

  const rows = activeTrendTab === "hard" ? currentTrends.hardItems || [] : currentTrends.hotItems || [];
  if (rows.length === 0) {
    listEl.innerHTML = `<p class="section-meta" style="margin: 6px 0 0;">今日尚未有排行資料，快來成為第一批練題的人！</p>`;
    return;
  }

  listEl.innerHTML = rows
    .map((r) => {
      const item = store.getById(r.id);
      if (!item) return "";
      const numLabel = activeTrendTab === "hard" ? `錯 ${r.mistakeCount}` : `${r.count} 次`;
      return `<button type="button" class="trend-pill" data-open-idiom="${esc(item.id)}">${esc(item.w)}<small>${esc(numLabel)}</small></button>`;
    })
    .join("");

  listEl.querySelectorAll("[data-open-idiom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = store.getById(btn.dataset.openIdiom);
      if (item) openIdiomDetail(item);
    });
  });
}

/* ==================== Unified MOE Idiom Detail Block (CC BY-ND Verbatim) ==================== */
function renderIdiomDetailHtml(item, { restoredSentence = "", choices = null, showSpeak = true } = {}) {
  const toneHtml =
    item.tone === "pos"
      ? `<span class="tone-badge pos">褒義</span>`
      : item.tone === "neg"
        ? `<span class="tone-badge neg">貶義</span>`
        : "";

  const xyHtml = item.xy
    ? `<div class="callout-warn"><strong>⚠️ 形音辨誤（教育部原文）</strong><div style="margin-top:4px;">${esc(item.xy)}</div></div>`
    : "";

  let discHtml = "";
  if (item.disc && (item.disc.same || item.disc.diff)) {
    const casesHtml =
      item.disc.cases && item.disc.cases.length
        ? `<ul class="disc-case-list">${item.disc.cases
            .map((c) => {
              const okStr = c.ok.map((w) => `〇 ${esc(w)}`).join(" ");
              const noStr = c.no.map((w) => `✕ ${esc(w)}`).join(" ");
              return `<li class="disc-case-item"><div><strong>${okStr}</strong> ｜ ${noStr}</div><div style="margin-top:3px;">${esc(c.s)}</div></li>`;
            })
            .join("")}</ul>`
        : "";
    discHtml = `
      <div class="callout-disc">
        <strong>⚖️ 官方易混辨識對照（教育部原文）</strong>
        ${item.disc.same ? `<div style="margin-top:4px;"><strong>同：</strong>${esc(item.disc.same)}</div>` : ""}
        ${item.disc.diff ? `<div style="margin-top:4px;"><strong>異：</strong>${esc(item.disc.diff)}</div>` : ""}
        ${casesHtml}
      </div>
    `;
  }

  const renderRelChips = (list) =>
    list
      .map((w) => {
        const hit = store.getByWord(w);
        if (hit) {
          return `<button type="button" class="rel-chip clickable" data-open-idiom="${esc(hit.id)}">${esc(w)}</button>`;
        }
        return `<span class="rel-chip">${esc(w)}</span>`;
      })
      .join("");

  const synAntHtml =
    item.syn?.length || item.ant?.length
      ? `
      <div class="detail-block">
        ${item.syn?.length ? `<div class="detail-label">近義成語</div><div class="rel-chips">${renderRelChips(item.syn)}</div>` : ""}
        ${item.ant?.length ? `<div class="detail-label" style="margin-top:8px;">反義成語</div><div class="rel-chips">${renderRelChips(item.ant)}</div>` : ""}
      </div>
    `
      : "";

  const distractorAnalysis =
    choices && choices.some((c) => !c.isCorrect && c.reasonTag && REASON_LABELS[c.reasonTag])
      ? `
      <div class="detail-block">
        <div class="detail-label">本題干擾項解析</div>
        <div class="rel-chips">
          ${choices
            .filter((c) => !c.isCorrect)
            .map((c) => {
              const tag = REASON_LABELS[c.reasonTag] ? `（${REASON_LABELS[c.reasonTag]}）` : "";
              const hit = store.getById(c.id);
              return hit
                ? `<button type="button" class="rel-chip clickable" data-open-idiom="${esc(hit.id)}">${esc(c.label)}${esc(tag)}</button>`
                : `<span class="rel-chip">${esc(c.label)}${esc(tag)}</span>`;
            })
            .join("")}
        </div>
      </div>
    `
      : "";

  const extraExamples =
    !restoredSentence && item.exs?.length
      ? `
      <div class="detail-block">
        <div class="detail-label">用法說明－例句（教育部原文）</div>
        <p class="detail-text">${esc(item.exs.slice(0, 4).join("\n"))}</p>
      </div>
    `
      : "";

  const storyHtml = item.story
    ? `
      <details class="story-details">
        <summary>📜 展開典源與典故說明${item.srcName ? `（${esc(item.srcName)}）` : ""}</summary>
        <p>${esc(item.story)}</p>
      </details>
    `
    : "";

  return `
    ${
      restoredSentence
        ? `<div class="detail-block" style="margin-top:0;padding-top:0;border-top:none;">
            <div class="detail-label">完整原句還原</div>
            <p class="detail-text" style="font-weight:700;">${esc(restoredSentence)}</p>
          </div>`
        : ""
    }
    <div class="idiom-head-row" style="margin-top:${restoredSentence ? "10px" : "0"};">
      <div>
        <h4 class="idiom-title-lg">${esc(item.w)}</h4>
        <div class="idiom-zhuyin">${esc(item.zy)}<span class="idiom-pinyin">${esc(item.py)}</span></div>
      </div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
        <span class="mini-badge">L${item.l}</span>
        ${toneHtml}
        ${showSpeak ? `<button type="button" class="btn btn-sm" data-speak-idiom="${esc(item.id)}">🔊 朗讀</button>` : ""}
      </div>
    </div>

    <div class="detail-block">
      <div class="detail-label">語義說明${item.cat ? ` ｜ ${esc(item.cat)}` : ""}</div>
      <p class="detail-text">${esc(item.sem)}</p>
    </div>

    <div class="detail-block">
      <div class="detail-label">教育部《成語典》完整釋義</div>
      <p class="detail-text">${esc(item.def)}</p>
    </div>

    ${xyHtml}
    ${discHtml}
    ${extraExamples}
    ${synAntHtml}
    ${distractorAnalysis}
    ${storyHtml}
  `;
}

function bindDetailInteractiveButtons(container) {
  container.querySelectorAll("[data-open-idiom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = store.getById(btn.dataset.openIdiom);
      if (target) openIdiomDetail(target);
    });
  });
  container.querySelectorAll("[data-speak-idiom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      audio.unlock();
      const target = store.getById(btn.dataset.speakIdiom);
      if (target) audio.speakIdiom(target);
    });
  });
}

/* ==================== Unpack Mode (Hash Key -> Story Decompression) ==================== */
async function startUnpack({ customQueue = null } = {}) {
  const scope = state.settings.selectedScope || "sh-core";
  await store.loadAll();
  const scopePool = await store.loadScope(scope);

  let queue = customQueue;
  if (!queue) {
    queue = buildSessionQueue(scopePool, state.progress, {
      sessionSize: state.settings.sessionSize || 15,
      onlyMistakes: scope === "mistakes",
      onlyDisc: scope === "disc",
      onlyXingYin: scope === "xingyin",
    });
  }

  unpack.queue = queue;
  unpack.index = 0;
  unpack.current = null;
  unpack.revealed = false;
  unpack.easyCount = 0;
  unpack.midCount = 0;
  unpack.hardItems = [];

  if (queue.length === 0) {
    unpack.phase = "empty";
    $("#unpack-stage-wrap").style.display = "none";
    const sum = $("#unpack-summary");
    sum.style.display = "block";
    sum.innerHTML = `
      <h3>目前範圍內沒有符合的成語</h3>
      <p class="section-meta">${scope === "mistakes" ? "太棒了！你的錯題本目前是空的。" : "請切換其他級別或專區後再試。"}</p>
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" data-back-home>回首頁切換範圍</button>
      </div>
    `;
    sum.querySelector("[data-back-home]")?.addEventListener("click", () => switchTab("home"));
    updateScreenBadge();
    return;
  }

  $("#unpack-summary").style.display = "none";
  $("#unpack-stage-wrap").style.display = "block";
  renderUnpackCard();
}

function renderUnpackCard() {
  const item = unpack.queue[unpack.index];
  if (!item) {
    renderUnpackSummary();
    return;
  }

  unpack.current = item;
  unpack.revealed = false;
  unpack.phase = "front";

  const total = unpack.queue.length;
  const scope = state.settings.selectedScope || "sh-core";
  $("#unpack-progress").textContent = `${unpack.index + 1} / ${total}`;
  $("#unpack-bar").style.width = `${Math.round((unpack.index / total) * 100)}%`;
  $("#unpack-tag").textContent = `🔑 讀音 Hash Key · L${item.l} ${SCOPE_LABELS[scope] || ""}`;
  $("#unpack-hero-word").innerHTML = renderIdiomRubyHtml(item.w, item.zyPrimary || item.zy, {
    forceShow: true,
    wrapSpan: false,
  });
  $("#unpack-pinyin").textContent = item.py || "";
  $("#unpack-front-actions").style.display = "flex";
  $("#unpack-back-content").style.display = "none";

  audio.prefetchIdiom(item);
  const nextItem = unpack.queue[unpack.index + 1];
  if (nextItem) audio.prefetchIdiom(nextItem);

  if (state.settings.unpackAutoSpeak !== false) {
    audio.speakIdiom(item);
  }
  updateScreenBadge();
}

function revealUnpack() {
  const item = unpack.current;
  if (!item || unpack.revealed) return;

  unpack.revealed = true;
  unpack.phase = "reveal";
  $("#unpack-front-actions").style.display = "none";
  $("#unpack-back-content").style.display = "block";

  const primaryEx = item.exIdx >= 0 ? item.exs?.[item.exIdx] : item.exs?.[0];
  $("#unpack-play-story").style.display = item.story ? "inline-flex" : "none";
  $("#unpack-play-ex").style.display = primaryEx ? "inline-flex" : "none";

  const toneHtml =
    item.tone === "pos"
      ? `<span class="tone-badge pos">褒義</span>`
      : item.tone === "neg"
        ? `<span class="tone-badge neg">貶義</span>`
        : "";

  const xyHtml = item.xy
    ? `<div class="callout-warn"><strong>⚠️ 形音辨誤（教育部原文）</strong><div style="margin-top:4px;">${esc(item.xy)}</div></div>`
    : "";

  let discHtml = "";
  if (item.disc && (item.disc.same || item.disc.diff)) {
    discHtml = `
      <div class="callout-disc">
        <strong>⚖️ 官方易混辨識（教育部原文）</strong>
        ${item.disc.same ? `<div style="margin-top:4px;"><strong>同：</strong>${esc(item.disc.same)}</div>` : ""}
        ${item.disc.diff ? `<div style="margin-top:4px;"><strong>異：</strong>${esc(item.disc.diff)}</div>` : ""}
      </div>
    `;
  }

  const renderRelChips = (list) =>
    list
      .map((w) => {
        const hit = store.getByWord(w);
        return hit
          ? `<button type="button" class="rel-chip clickable" data-open-idiom="${esc(hit.id)}">${esc(w)}</button>`
          : `<span class="rel-chip">${esc(w)}</span>`;
      })
      .join("");

  const synAntHtml =
    item.syn?.length || item.ant?.length
      ? `
      <div class="detail-block">
        ${item.syn?.length ? `<div class="detail-label">近義成語</div><div class="rel-chips">${renderRelChips(item.syn)}</div>` : ""}
        ${item.ant?.length ? `<div class="detail-label" style="margin-top:8px;">反義成語</div><div class="rel-chips">${renderRelChips(item.ant)}</div>` : ""}
      </div>
    `
      : "";

  const layersEl = $("#unpack-layers");
  layersEl.innerHTML = `
    <div class="unpack-layer">
      <div class="unpack-layer-head">
        <span class="unpack-layer-title">📦 第一層：字面原意與典源</span>
        ${item.srcName ? `<span class="mini-badge">${esc(item.srcName)}</span>` : ""}
      </div>
      <p class="detail-text">${esc(item.def)}</p>
    </div>

    ${
      item.story
        ? `
      <div class="unpack-layer story-layer">
        <div class="unpack-layer-head">
          <span class="unpack-layer-title">📖 第二層：典故故事（教育部《成語典》原文）</span>
        </div>
        <p class="detail-text">${esc(item.story)}</p>
      </div>
    `
        : ""
    }

    <div class="unpack-layer">
      <div class="unpack-layer-head">
        <span class="unpack-layer-title">🎯 第三層：現代語境與例句</span>
        <span style="display:inline-flex;gap:6px;align-items:center;">
          ${item.cat ? `<span class="mini-badge">${esc(item.cat)}</span>` : ""}
          ${toneHtml}
        </span>
      </div>
      <p class="detail-text">${esc(item.sem)}</p>
      ${
        primaryEx
          ? `<div class="detail-block"><div class="detail-label">原例句</div><p class="detail-text" style="font-weight:700;">${esc(primaryEx)}</p></div>`
          : ""
      }
      ${xyHtml}
      ${discHtml}
      ${synAntHtml}
    </div>
  `;

  bindDetailInteractiveButtons(layersEl);
  updateScreenBadge();
}

function rateUnpack(quality) {
  const item = unpack.current;
  if (!item || !unpack.revealed) return;

  const nextCard = reviewCard(state.progress[item.id], quality);
  state.progress[item.id] = nextCard;
  recordDailyActivity(state, { reviewed: 1, correct: quality >= 3 ? 1 : 0 });
  saveState(state);
  statsCollector.record(item.id, { isMistake: quality === 1, mode: "quiz" });

  if (quality >= 5) unpack.easyCount += 1;
  else if (quality >= 3) unpack.midCount += 1;
  else unpack.hardItems.push(item);

  audio.stop();
  unpack.index += 1;
  renderUnpackCard();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderUnpackSummary() {
  unpack.phase = "summary";
  const total = unpack.queue.length;
  $("#unpack-bar").style.width = "100%";
  $("#unpack-stage-wrap").style.display = "none";
  const sumEl = $("#unpack-summary");
  sumEl.style.display = "block";

  const hardHtml = unpack.hardItems.length
    ? `
      <div class="summary-mistakes">
        <div class="detail-label">沒印象的成語（已收錄至錯題本，點擊看詳解）：</div>
        ${unpack.hardItems
          .map(
            (item) => `
          <button type="button" class="idiom-row" data-open-idiom="${esc(item.id)}">
            <div>
              <span class="idiom-row-title">${esc(item.w)}</span>
              <span class="idiom-row-zy">${esc(item.zyPrimary)}</span>
              <div class="idiom-row-sem">${esc(item.sem)}</div>
            </div>
          </button>`
          )
          .join("")}
      </div>
    `
    : `<p class="section-meta" style="margin-top:10px;">🎉 本輪讀音 Hash Key 全數解壓縮成功！</p>`;

  const clozeEligible = unpack.queue.filter((x) => x.flags?.hasCloze);

  sumEl.innerHTML = `
    <div class="stage-pill">聽音解壓縮 · 本輪結算</div>
    <div class="summary-score">${unpack.easyCount + unpack.midCount} / ${total}</div>
    <p class="section-meta">⚡ 秒解壓縮 ${unpack.easyCount} 條 ｜ 🤔 想了一下 ${unpack.midCount} 條 ｜ 😵 沒印象 ${unpack.hardItems.length} 條</p>
    ${hardHtml}
    <div style="margin-top:18px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
      ${unpack.hardItems.length ? `<button type="button" class="btn btn-primary" id="unpack-retry-hard">重練沒印象的 ${unpack.hardItems.length} 條</button>` : ""}
      ${clozeEligible.length ? `<button type="button" class="btn btn-primary" id="unpack-verify-cloze">✍️ 用「語境挖空」驗收本輪成語</button>` : ""}
      <button type="button" class="btn" id="unpack-next-round">再練一輪解壓縮</button>
      <button type="button" class="btn" id="unpack-sum-home">回首頁</button>
    </div>
  `;

  bindDetailInteractiveButtons(sumEl);
  $("#unpack-retry-hard")?.addEventListener("click", () => startUnpack({ customQueue: unpack.hardItems.slice() }));
  $("#unpack-verify-cloze")?.addEventListener("click", async () => {
    const verifyQueue = clozeEligible.slice();
    await switchTab("cloze");
    await startQuiz("cloze", { customQueue: verifyQueue });
  });
  $("#unpack-next-round")?.addEventListener("click", () => startUnpack());
  $("#unpack-sum-home")?.addEventListener("click", () => switchTab("home"));

  statsCollector.flush();
  updateScreenBadge();
}

/* ==================== Quiz Modes (Cloze & Disc) ==================== */
async function startQuiz(mode, { customQueue = null } = {}) {
  const qs = quizState[mode];
  const scope = state.settings.selectedScope || "sh-core";
  const allPool = await store.loadAll();
  const scopePool = await store.loadScope(scope);

  let queue = customQueue;
  if (!queue) {
    const queueOpts = {
      sessionSize: state.settings.sessionSize || 15,
      onlyMistakes: scope === "mistakes",
      onlyDisc: scope === "disc" || (mode === "disc" && qs.subMode === "disc"),
      onlyXingYin: scope === "xingyin" || (mode === "disc" && qs.subMode === "xingyin"),
      requireCloze: mode === "cloze",
    };
    let basePool =
      mode === "disc" && (qs.subMode === "disc" || qs.subMode === "xingyin") ? allPool : scopePool;
    if (mode === "disc" && qs.subMode === "story") {
      basePool = basePool.filter((x) => Boolean(x.story && x.story.trim()));
    }
    queue = buildSessionQueue(basePool, state.progress, queueOpts);
  }

  qs.queue = queue;
  qs.index = 0;
  qs.correctCount = 0;
  qs.wrongItems = [];
  qs.answered = false;
  qs.current = null;

  const scopeLabel =
    mode === "disc" && qs.subMode === "disc"
      ? "易混辨識專區 (353)"
      : mode === "disc" && qs.subMode === "xingyin"
        ? "易錯形音專區 (208)"
        : mode === "disc" && qs.subMode === "story"
          ? `${SCOPE_LABELS[scope] || scope} · 故事壓縮`
          : SCOPE_LABELS[scope] || scope;
  $(`#${mode}-scope-label`).textContent = scopeLabel;

  if (queue.length === 0) {
    qs.phase = "empty";
    $(`#${mode}-stage-wrap`).style.display = "none";
    const sum = $(`#${mode}-summary`);
    sum.style.display = "block";
    sum.innerHTML = `
      <h3>目前範圍內沒有符合的題目</h3>
      <p class="section-meta">${scope === "mistakes" ? "太棒了！你的錯題本目前是空的。" : "請切換其他級別或專區後再試。"}</p>
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" data-back-home>回首頁切換範圍</button>
      </div>
    `;
    sum.querySelector("[data-back-home]")?.addEventListener("click", () => switchTab("home"));
    updateScreenBadge();
    return;
  }

  $(`#${mode}-summary`).style.display = "none";
  $(`#${mode}-stage-wrap`).style.display = "block";
  renderQuizQuestion(mode, allPool);
}

function renderQuizQuestion(mode, allPool) {
  const qs = quizState[mode];
  const target = qs.queue[qs.index];
  if (!target) {
    renderQuizSummary(mode);
    return;
  }

  const scope = state.settings.selectedScope || "sh-core";
  const isBlindCloze = mode === "cloze" && Boolean(state.settings.blindAudioCloze);
  const question =
    mode === "cloze"
      ? buildClozeQuestion(target, allPool, {
          preferDisc: scope === "disc",
          preferPrimaryExample: isBlindCloze,
        })
      : buildMeaningQuestion(target, allPool, {
          scope,
          forceSubMode: qs.subMode === "auto" ? null : qs.subMode,
        });

  if (!question) {
    qs.index += 1;
    renderQuizQuestion(mode, allPool);
    return;
  }

  qs.current = question;
  qs.answered = false;
  qs.phase = "question";

  const total = qs.queue.length;
  $(`#${mode}-progress`).textContent = `${qs.index + 1} / ${total}`;
  $(`#${mode}-bar`).style.width = `${Math.round((qs.index / total) * 100)}%`;
  $(`#${mode}-tag`).textContent = question.tag;
  $(`#${mode}-reveal`).style.display = "none";

  if (mode === "cloze") {
    const p = question.promptParts;
    const sentenceEl = $("#cloze-sentence");
    const blindBox = $("#cloze-blind-box");
    const peekBtn = $("#cloze-peek-btn");
    const blindCap = $("#cloze-blind-caption");

    sentenceEl.innerHTML = `${esc(p.before)}<span class="blank-slot" id="cloze-blank">＿＿＿＿</span>${esc(p.after)}`;
    if (isBlindCloze) {
      blindBox.style.display = "block";
      sentenceEl.style.display = "none";
      peekBtn.style.display = "inline-flex";
      blindCap.textContent =
        audio.hasPrebuiltAudio(target.l) && question.usesPrimaryAudio
          ? "🎧 正在播放 Azure 真人例句，聽出並選出對應成語（點圓鈕可重播）"
          : "🎧 聆聽例句，選出聽到的成語（點圓鈕可重播）";
      audio.speakExample(target, question.restoredText);
    } else {
      blindBox.style.display = "none";
      sentenceEl.style.display = "block";
    }
  } else {
    const spotEl = $("#disc-spotlight");
    if (question.kind === "xingyin_pron" && question.highlightChar) {
      const chars = Array.from(target.w).map((ch, idx) =>
        idx === question.highlightIdx ? `<span class="hl-char">${esc(ch)}</span>` : esc(ch)
      );
      spotEl.innerHTML = chars.join("");
      spotEl.style.display = "block";
    } else {
      spotEl.style.display = "none";
    }

    if (question.kind === "cloze" && question.promptParts) {
      const p = question.promptParts;
      $("#disc-prompt").innerHTML = `${esc(p.before)}<span class="blank-slot" id="disc-blank">＿＿＿＿</span>${esc(p.after)}`;
    } else {
      $("#disc-prompt").textContent = question.promptText;
    }

    const expandWrap = $("#disc-expand-wrap");
    if (expandWrap) {
      expandWrap.style.display = question.kind === "story_compress" && question.isTruncated ? "block" : "none";
    }
    $("#disc-subhint").textContent = question.subHint || "";
  }

  const isPronChoice = question.kind === "xingyin_pron";
  const choicesEl = $(`#${mode}-choices`);
  choicesEl.innerHTML = question.choices
    .map((c, i) => {
      const labelHtml = isPronChoice ? esc(c.label) : renderIdiomRubyHtml(c.label, c.zy);
      const previewBtnHtml = isPronChoice
        ? ""
        : `<button type="button" class="choice-audio-btn" data-preview-idx="${i}" aria-label="試聽 ${esc(c.label)}" title="先聽讀音（不作答）">🔊</button>`;
      return `
        <div class="choice-card-wrap">
          <button type="button" class="choice-btn" data-choice-idx="${i}">
            <span class="choice-key">${i + 1}</span>
            <span class="choice-body">
              <span class="choice-label" data-choice-label="${i}">${labelHtml}</span>
              <span class="choice-meta" data-choice-meta></span>
            </span>
          </button>
          ${previewBtnHtml}
        </div>
      `;
    })
    .join("");

  choicesEl.querySelectorAll(".choice-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleQuizAnswer(mode, Number(btn.dataset.choiceIdx)));
  });

  choicesEl.querySelectorAll(".choice-audio-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      audio.unlock();
      const c = question.choices[Number(btn.dataset.previewIdx)];
      if (!c) return;
      const item = store.getById(c.id);
      if (item) audio.speakIdiom(item);
      else audio.speakText(c.label);
    });
  });

  // 背景預載 MP3（正解與下題）
  audio.prefetchIdiom(target);
  const nextTarget = qs.queue[qs.index + 1];
  if (nextTarget) audio.prefetchIdiom(nextTarget);
  updateScreenBadge();
}

function handleQuizAnswer(mode, choiceIdx) {
  const qs = quizState[mode];
  if (qs.answered || !qs.current) return;
  qs.answered = true;
  qs.phase = "reveal";

  const question = qs.current;
  const picked = question.choices[choiceIdx];
  if (!picked) return;

  const isCorrect = Boolean(picked.isCorrect);
  const target = question.target;
  const prevCard = state.progress[target.id];
  const wasMistake = Boolean(prevCard?.mistake);
  const nextCard = reviewCard(prevCard, isCorrect ? 4 : 1);
  state.progress[target.id] = nextCard;
  recordDailyActivity(state, { reviewed: 1, correct: isCorrect ? 1 : 0 });
  saveState(state);

  statsCollector.record(target.id, { isMistake: !isCorrect, mode: "quiz" });

  if (isCorrect) {
    qs.correctCount += 1;
  } else {
    qs.wrongItems.push(target);
  }

  // 標記選項對錯與簡短釋義提示
  $$(`#${mode}-choices .choice-btn`).forEach((btn, idx) => {
    const c = question.choices[idx];
    btn.disabled = true;
    if (c.isCorrect) btn.classList.add("is-correct");
    else if (idx === choiceIdx) btn.classList.add("is-wrong");
    const metaEl = btn.querySelector("[data-choice-meta]");
    if (metaEl && c.sem) {
      metaEl.textContent = c.sem.length > 26 ? `${c.sem.slice(0, 26)}…` : c.sem;
    }
  });

  // 盲聽模式作答後還原顯示完整例句
  if (mode === "cloze" && state.settings.blindAudioCloze) {
    $("#cloze-sentence").style.display = "block";
    $("#cloze-peek-btn").style.display = "none";
    $("#cloze-blind-caption").textContent = "已揭曉完整例句（點上方圓鈕可重聽）";
  }

  // 填入挖空處
  const blankEl = $(`#${mode}-blank`);
  if (blankEl) {
    blankEl.textContent = target.w;
    blankEl.classList.add("filled");
  }

  let verdictMsg = isCorrect ? "答對了！" : `答錯了，正確答案是「${target.w}」（已加入錯題本）`;
  if (isCorrect && wasMistake && !nextCard.mistake) {
    verdictMsg = "連續答對 2 次，已自動移出錯題本！";
  } else if (isCorrect && nextCard.mistake) {
    verdictMsg = "答對第 1 次！再答對 1 次即可移出錯題本";
  }

  const revealEl = $(`#${mode}-reveal`);
  revealEl.innerHTML = `
    <div class="verdict-row">
      <span class="verdict-pill ${isCorrect ? "ok" : "wrong"}">${isCorrect ? "✓" : "✕"} ${esc(verdictMsg)}</span>
      <span class="section-meta">下次複習：${nextCard.intervalDays > 0 ? `${nextCard.intervalDays} 天後` : "10 分鐘後"}</span>
    </div>
    ${renderIdiomDetailHtml(target, {
      restoredSentence: question.restoredText || "",
      choices: question.choices,
    })}
    <div class="next-action-bar">
      <button type="button" class="btn btn-primary" id="${mode}-next-btn">
        ${qs.index + 1 >= qs.queue.length ? "查看本輪結算 (Enter)" : "下一題 (Enter) →"}
      </button>
    </div>
  `;
  revealEl.style.display = "block";
  bindDetailInteractiveButtons(revealEl);

  $(`#${mode}-next-btn`)?.addEventListener("click", () => advanceQuiz(mode));
  updateScreenBadge();
}

function advanceQuiz(mode) {
  const qs = quizState[mode];
  audio.stop();
  qs.index += 1;
  if (qs.index >= qs.queue.length) {
    renderQuizSummary(mode);
  } else {
    renderQuizQuestion(mode, store.getAllCached() || []);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function renderQuizSummary(mode) {
  const qs = quizState[mode];
  qs.phase = "summary";
  const total = qs.queue.length;
  const pct = total ? Math.round((qs.correctCount / total) * 100) : 0;

  $(`#${mode}-bar`).style.width = "100%";
  $(`#${mode}-stage-wrap`).style.display = "none";
  const sumEl = $(`#${mode}-summary`);
  sumEl.style.display = "block";

  const wrongHtml = qs.wrongItems.length
    ? `
      <div class="summary-mistakes">
        <div class="detail-label">本輪答錯成語（已收錄至錯題本，點擊看詳解）：</div>
        ${qs.wrongItems
          .map(
            (item) => `
          <button type="button" class="idiom-row" data-open-idiom="${esc(item.id)}">
            <div>
              <span class="idiom-row-title">${esc(item.w)}</span>
              <span class="idiom-row-zy">${esc(item.zyPrimary)}</span>
              <div class="idiom-row-sem">${esc(item.sem)}</div>
            </div>
          </button>`
          )
          .join("")}
      </div>
    `
    : `<p class="section-meta" style="margin-top:10px;">🎉 本輪全數答對！</p>`;

  sumEl.innerHTML = `
    <div class="stage-pill">本輪結算</div>
    <div class="summary-score">${qs.correctCount} / ${total}（${pct}%）</div>
    <p class="section-meta">所有作答已更新至 SM-2 遺忘曲線排程</p>
    ${wrongHtml}
    <div style="margin-top:18px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
      ${qs.wrongItems.length ? `<button type="button" class="btn btn-primary" id="${mode}-retry-wrong">重練本輪 ${qs.wrongItems.length} 條錯題</button>` : ""}
      <button type="button" class="btn btn-primary" id="${mode}-next-round">再練一輪</button>
      <button type="button" class="btn" id="${mode}-sum-home">回首頁</button>
    </div>
  `;

  bindDetailInteractiveButtons(sumEl);
  $(`#${mode}-retry-wrong`)?.addEventListener("click", () => startQuiz(mode, { customQueue: qs.wrongItems.slice() }));
  $(`#${mode}-next-round`)?.addEventListener("click", () => startQuiz(mode));
  $(`#${mode}-sum-home`)?.addEventListener("click", () => switchTab("home"));

  statsCollector.flush();
  updateScreenBadge();
}

/* ==================== Commute Audio Loop ==================== */
async function prepareCommuteQueue() {
  const scope = state.settings.selectedScope || "sh-core";
  const scopePool = await store.loadScope(scope);
  commute.list = buildSessionQueue(scopePool, state.progress, {
    sessionSize: 60,
    onlyMistakes: scope === "mistakes",
    onlyDisc: scope === "disc",
    onlyXingYin: scope === "xingyin",
  });
  if (commute.list.length === 0) {
    commute.list = await store.loadLevels([1, 2]);
  }
  if (commute.index >= commute.list.length) commute.index = 0;
  renderCommuteCard("待命中 · 點擊播放開始免看螢幕連播");
}

function renderCommuteCard(stepText) {
  const item = commute.list[commute.index];
  $("#commute-step-badge").textContent = stepText;
  $("#commute-toggle-btn").textContent = commute.playing ? "⏸" : "▶";

  if (!item) {
    $("#commute-word").textContent = "尚無可播清單";
    $("#commute-zy").textContent = "";
    $("#commute-sem").textContent = "";
    $("#commute-ex").textContent = "";
    $("#commute-counter").textContent = "0 / 0";
    return;
  }

  $("#commute-word").textContent = item.w;
  $("#commute-zy").textContent = item.zyPrimary || item.zy;
  $("#commute-sem").textContent = item.sem;
  const ex = item.exIdx >= 0 ? item.exs?.[item.exIdx] : item.exs?.[0];
  $("#commute-ex").textContent = ex ? `例句：${ex}` : "";
  $("#commute-counter").textContent = `${commute.index + 1} / ${commute.list.length} ｜ ${SCOPE_LABELS[state.settings.selectedScope] || ""} ｜ 支援鎖屏線控`;

  audio.updateMediaSession({
    title: `${item.w}（${item.zyPrimary || ""}）`,
    subtitle: item.sem,
    playing: commute.playing,
    onPlay: () => startCommute(),
    onPause: () => stopCommute(),
    onPrev: () => stepCommute(-1),
    onNext: () => stepCommute(1),
  });
}

function setCommuteSleepTimer(minutes) {
  commute.sleepMinutes = minutes;
  clearInterval(commute.sleepTimerId);
  commute.sleepTimerId = null;

  $$("#commute-sleep-strip .chip").forEach((b) => b.classList.toggle("active", Number(b.dataset.sleep) === minutes));

  if (minutes <= 0) {
    commute.sleepEndsAt = 0;
    $("#commute-sleep-status").textContent = "睡眠定時：關閉";
    return;
  }

  commute.sleepEndsAt = Date.now() + minutes * 60 * 1000;
  const tick = () => {
    const leftMs = commute.sleepEndsAt - Date.now();
    if (leftMs <= 0) {
      clearInterval(commute.sleepTimerId);
      commute.sleepTimerId = null;
      $("#commute-sleep-status").textContent = "睡眠定時已到，已自動暫停";
      stopCommute();
      return;
    }
    const mins = Math.ceil(leftMs / 60000);
    $("#commute-sleep-status").textContent = `睡眠定時：剩餘約 ${mins} 分鐘`;
  };
  tick();
  commute.sleepTimerId = setInterval(tick, 15000);
}

async function startCommute() {
  audio.unlock();
  if (commute.list.length === 0) await prepareCommuteQueue();
  if (commute.list.length === 0) return;

  commute.playing = true;
  commute.runId += 1;
  const myRun = commute.runId;
  updateScreenBadge();

  while (commute.playing && myRun === commute.runId) {
    const item = commute.list[commute.index];
    if (!item) break;
    const nextItem = commute.list[(commute.index + 1) % commute.list.length];
    if (nextItem) audio.prefetchIdiom(nextItem);

    const pattern = state.settings.commutePattern || "standard";

    // Step 1: 朗讀成語
    renderCommuteCard("1 / 朗讀成語");
    await audio.speakIdiom(item, { interrupt: true });
    if (!commute.playing || myRun !== commute.runId) break;

    // Step 2: 停頓回想
    if (pattern !== "story") {
      renderCommuteCard("2 / 停頓回想…");
      await sleep(pattern === "quick" ? 1500 : 1800);
      if (!commute.playing || myRun !== commute.runId) break;
    }

    // Step 3: 語義說明
    renderCommuteCard("3 / 語義說明");
    await audio.speakText(item.sem || item.def, { interrupt: false });
    if (!commute.playing || myRun !== commute.runId) break;

    // Step 4: 原例句或典故說明
    if (pattern === "standard") {
      const ex = item.exIdx >= 0 ? item.exs?.[item.exIdx] : item.exs?.[0];
      if (ex) {
        await sleep(500);
        if (!commute.playing || myRun !== commute.runId) break;
        renderCommuteCard("4 / 朗讀原例句");
        await audio.speakExample(item, ex, { interrupt: false });
      }
    } else if (pattern === "story" && item.story) {
      await sleep(500);
      if (!commute.playing || myRun !== commute.runId) break;
      renderCommuteCard("4 / 朗讀典故說明");
      await audio.speakText(item.story, { interrupt: false });
    }

    if (!commute.playing || myRun !== commute.runId) break;

    recordDailyActivity(state, { listened: 1 });
    saveState(state);
    statsCollector.record(item.id, { isMistake: false, mode: "commute" });

    await sleep(900);
    if (!commute.playing || myRun !== commute.runId) break;
    commute.index = (commute.index + 1) % commute.list.length;
  }
}

function stopCommute() {
  commute.playing = false;
  commute.runId += 1;
  audio.stop();
  renderCommuteCard("已暫停 · 點擊繼續連播");
  statsCollector.flush();
  updateScreenBadge();
}

function stepCommute(delta) {
  if (commute.list.length === 0) return;
  const wasPlaying = commute.playing;
  stopCommute();
  commute.index = (commute.index + delta + commute.list.length) % commute.list.length;
  renderCommuteCard(wasPlaying ? "切換中…" : "已切換條目");
  if (wasPlaying) startCommute();
}

/* ==================== Library & Search (5,489 Entries) ==================== */
async function renderLibrary() {
  const all = await store.loadAll();
  const q = library.query.trim().toLowerCase();

  // 有搜尋字串時按需載入 3,825 條非主條別名表
  const aliasWrap = $("#lib-alias-hits");
  library.hasAliasMatch = false;
  if (q.length >= 1) {
    const aliases = await store.loadAliases();
    const aliasHits = aliases
      .filter(
        (a) =>
          a.w.includes(q) ||
          (a.zy && a.zy.includes(q)) ||
          (a.py && a.py.toLowerCase().includes(q))
      )
      .slice(0, 8);

    if (aliasHits.length > 0) {
      library.hasAliasMatch = true;
      aliasWrap.style.display = "block";
      aliasWrap.innerHTML = `
        <div class="callout-disc" style="margin-top:0;">
          <strong>🔎 命中異形／同源非主條成語（點擊查看主條完整詳解）</strong>
          <div class="rel-chips" style="margin-top:8px;">
            ${aliasHits
              .map(
                (a) =>
                  `<button type="button" class="rel-chip clickable" data-open-idiom="${esc(a.mainId)}">${esc(a.w)} → ${esc(a.mainW)}</button>`
              )
              .join("")}
          </div>
        </div>
      `;
      bindDetailInteractiveButtons(aliasWrap);
    } else {
      aliasWrap.style.display = "none";
    }
  } else {
    aliasWrap.style.display = "none";
  }

  const filtered = all.filter((item) => {
    const card = state.progress[item.id];
    const st = getMasteryState(card);

    if (library.filter === "mistakes" && st !== "mistake") return false;
    if (library.filter === "mastered" && st !== "mastered") return false;
    if (library.filter === "disc" && !item.flags?.hasDisc) return false;
    if (library.filter === "xingyin" && !item.flags?.hasXingYin) return false;
    if (/^[1-6]$/.test(library.filter) && item.l !== Number(library.filter)) return false;

    if (q) {
      const hay = `${item.w} ${item.zy} ${item.py} ${item.sem} ${item.def} ${(item.disc?.peers || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  $("#lib-count-meta").textContent = `符合 ${filtered.length} / ${all.length} 主條（含 3,825 別名檢索）`;

  const slice = filtered.slice(0, library.limit);
  const listEl = $("#lib-list");

  if (slice.length === 0) {
    listEl.innerHTML = `<p class="section-meta" style="padding:16px 4px;">沒有符合條件的成語。</p>`;
    $("#lib-load-more").style.display = "none";
  } else {
    listEl.innerHTML = slice
      .map((item) => {
        const st = getMasteryState(state.progress[item.id]);
        const badges = [
          `<span class="mini-badge">L${item.l}</span>`,
          item.flags?.hasDisc ? `<span class="mini-badge disc">易混</span>` : "",
          item.flags?.hasXingYin ? `<span class="mini-badge xy">形音</span>` : "",
          st === "mistake" ? `<span class="mini-badge mistake">錯題</span>` : "",
          st === "mastered" ? `<span class="mini-badge mastered">精熟</span>` : "",
        ].join("");

        return `
          <button type="button" class="idiom-row" data-open-idiom="${esc(item.id)}">
            <div style="min-width:0;flex:1;">
              <div>
                <span class="idiom-row-title">${esc(item.w)}</span>
                <span class="idiom-row-zy">${esc(item.zyPrimary)}</span>
              </div>
              <div class="idiom-row-sem">${esc(item.sem)}</div>
            </div>
            <div class="idiom-badges">${badges}</div>
          </button>
        `;
      })
      .join("");

    bindDetailInteractiveButtons(listEl);
    $("#lib-load-more").style.display = filtered.length > library.limit ? "inline-flex" : "none";
  }
  updateScreenBadge();
}

/* ==================== Modals ==================== */
function openModal(title, bodyHtml, screenCode = "FIM-DIALOG") {
  activeModalCode = screenCode;
  $("#modal-title").textContent = title;
  const body = $("#modal-body");
  body.innerHTML = bodyHtml;
  $("#app-modal").classList.add("open");
  bindDetailInteractiveButtons(body);
  updateScreenBadge();
}

function closeModal() {
  activeModalCode = null;
  $("#app-modal").classList.remove("open");
  updateScreenBadge();
}

function openConfirmModal(title, message, onConfirm, screenCode = "FIM-DIALOG") {
  openModal(
    title,
    `<p style="margin:0 0 16px;">${esc(message)}</p>
     <div style="display:flex;gap:8px;justify-content:flex-end;">
       <button type="button" class="btn btn-sm" id="confirm-cancel">取消</button>
       <button type="button" class="btn btn-sm btn-danger" id="confirm-ok">確認執行</button>
     </div>`,
    screenCode
  );
  $("#confirm-cancel")?.addEventListener("click", closeModal);
  $("#confirm-ok")?.addEventListener("click", () => {
    closeModal();
    onConfirm();
  });
}

function openIdiomDetail(item) {
  openModal(`${item.w} · 成語完整詳解`, renderIdiomDetailHtml(item), "FIM-IDIOM");
}

function openLicensesModal() {
  openModal(
    "開源授權與教育部《成語典》版權聲明",
    `
      <p style="margin-top:0;font-size:0.9rem;">
        <strong>五分典 FiveIdioms</strong> 程式碼採 <strong>MIT License</strong> 開源；成語條目內容完整依據中華民國教育部公眾授權資料庫原字呈現，絕不改作。
      </p>
      <pre class="license-pre">${esc(MOE_USAGE_NOTICE)}</pre>
      <p class="section-meta" style="margin-bottom:0;">
        分級交叉比對參考（僅比對收錄集合，未複製內文）：教育部《國語辭典簡編本》（2014_20260929）、《國語小字典》（2019_20260929）。
      </p>
    `,
    "FIM-LICENSE"
  );
}

/* ==================== Sync UI ==================== */
function renderSyncStatus() {
  const code = getSavedSyncCode();
  const display = $("#sync-code-display");
  const badge = $("#sync-status-badge");
  const btnNow = $("#btn-sync-now");
  const btnUnlink = $("#btn-sync-unlink");

  if (code) {
    display.textContent = code;
    display.style.display = "block";
    badge.textContent = "已綁定匿名同步碼";
    btnNow.style.display = "inline-flex";
    btnUnlink.style.display = "inline-flex";
  } else {
    display.style.display = "none";
    badge.textContent = "僅本機儲存";
    btnNow.style.display = "none";
    btnUnlink.style.display = "none";
  }
}

async function runCloudSync(code) {
  try {
    showToast("正在同步進度…");
    const res = await syncWithCloud(code, state);
    state = res.state;
    saveState(state);
    setSavedSyncCode(code);
    applySettingsToUi();
    renderSyncStatus();
    await renderHome();
    showToast(res.existedOnCloud ? "已完成雙向合併同步！" : "已建立雲端同步快照！");
  } catch (err) {
    showToast(err.message || "同步失敗");
  }
}

/* ==================== Global Event Wiring ==================== */
function bindEvents() {
  // Topbar controls
  $("#btn-zhuyin")?.addEventListener("click", () => {
    state.settings.showZhuyin = !(state.settings.showZhuyin !== false);
    saveState(state);
    applySettingsToUi();
    refreshActiveRubyLabels();
    showToast(state.settings.showZhuyin ? "已開啟選項逐字注音（Hash Key 友善）" : "已關閉選項注音（模擬無注音考場）");
  });

  $("#btn-voice").addEventListener("click", () => {
    state.settings.voice = state.settings.voice === "yunjhe" ? "hsiaochen" : "yunjhe";
    saveState(state);
    applySettingsToUi();
    updateScreenBadge();
  });

  $("#btn-rate").addEventListener("click", () => {
    const idx = RATE_CYCLE.indexOf(Number(state.settings.rate));
    state.settings.rate = RATE_CYCLE[(idx + 1) % RATE_CYCLE.length];
    saveState(state);
    applySettingsToUi();
  });

  $("#btn-theme").addEventListener("click", () => {
    const idx = THEME_CYCLE.findIndex((t) => t.id === state.settings.theme);
    state.settings.theme = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length].id;
    saveState(state);
    applySettingsToUi();
  });

  // Bottom nav
  $$(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Home scope & mode buttons
  $$("#home-scope-strip .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.settings.selectedScope = btn.dataset.scope;
      saveState(state);
      applySettingsToUi();
    });
  });

  $("#start-unpack-btn")?.addEventListener("click", () => {
    audio.unlock();
    switchTab("unpack", { autoStart: true });
  });
  $("#start-cloze-btn").addEventListener("click", () => {
    audio.unlock();
    switchTab("cloze", { autoStart: true });
  });
  $("#start-story-btn")?.addEventListener("click", () => {
    audio.unlock();
    quizState.disc.subMode = "story";
    $$("#disc-submode-strip .chip").forEach((b) =>
      b.classList.toggle("active", b.dataset.discMode === "story")
    );
    switchTab("disc", { autoStart: true });
  });
  $("#start-disc-btn").addEventListener("click", () => {
    if (quizState.disc.subMode === "story") {
      quizState.disc.subMode = "auto";
      $$("#disc-submode-strip .chip").forEach((b) =>
        b.classList.toggle("active", b.dataset.discMode === "auto")
      );
    }
    switchTab("disc", { autoStart: true });
  });
  $("#start-commute-btn").addEventListener("click", () => switchTab("commute"));
  $("#open-library-btn").addEventListener("click", () => switchTab("library"));

  // Unpack controls
  $("#unpack-back-btn")?.addEventListener("click", () => switchTab("home"));
  $("#unpack-autospeak-btn")?.addEventListener("click", () => {
    state.settings.unpackAutoSpeak = !(state.settings.unpackAutoSpeak !== false);
    saveState(state);
    applySettingsToUi();
  });
  $("#unpack-play-btn")?.addEventListener("click", () => {
    audio.unlock();
    if (unpack.current) audio.speakIdiom(unpack.current);
  });
  $("#unpack-reveal-btn")?.addEventListener("click", () => revealUnpack());
  $("#unpack-replay-word")?.addEventListener("click", () => {
    audio.unlock();
    if (unpack.current) audio.speakIdiom(unpack.current);
  });
  $("#unpack-play-story")?.addEventListener("click", () => {
    audio.unlock();
    if (unpack.current?.story) audio.speakText(unpack.current.story);
  });
  $("#unpack-play-ex")?.addEventListener("click", () => {
    audio.unlock();
    if (!unpack.current) return;
    const ex = unpack.current.exIdx >= 0 ? unpack.current.exs?.[unpack.current.exIdx] : unpack.current.exs?.[0];
    if (ex) audio.speakExample(unpack.current, ex);
  });
  $$("[data-unpack-rate]").forEach((btn) => {
    btn.addEventListener("click", () => rateUnpack(Number(btn.dataset.unpackRate)));
  });

  // Trends tabs
  $$("[data-trend-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTrendTab = btn.dataset.trendTab;
      $$("[data-trend-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      renderTrends();
    });
  });

  // License & LINE share
  $("#btn-open-licenses").addEventListener("click", openLicensesModal);
  $("#btn-share-line").addEventListener("click", async () => {
    const shareUrl = buildLineShareUrl(window.location.href);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("已複製 LINE 分享連結（點開會自動跳外部瀏覽器）");
    } catch {
      openModal(
        "複製 LINE 分享連結",
        `<p style="margin-top:0;">請複製以下網址貼到 LINE，點擊時會自動喚起外部瀏覽器：</p>
         <div class="sync-code-box">${esc(shareUrl)}</div>`,
        "FIM-LINE-SHARE"
      );
    }
  });

  // Quiz back & speak
  $("#cloze-back-btn").addEventListener("click", () => switchTab("home"));
  $("#disc-back-btn").addEventListener("click", () => switchTab("home"));

  // Cloze read vs blind audio mode switch
  $$("#cloze-mode-strip .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      audio.unlock();
      state.settings.blindAudioCloze = btn.dataset.clozeMode === "blind";
      saveState(state);
      applySettingsToUi();
      startQuiz("cloze");
    });
  });

  $("#cloze-blind-play-orb")?.addEventListener("click", () => {
    audio.unlock();
    const q = quizState.cloze.current;
    if (q) audio.speakExample(q.target, q.restoredText);
  });

  $("#cloze-peek-btn")?.addEventListener("click", () => {
    $("#cloze-sentence").style.display = "block";
    $("#cloze-peek-btn").style.display = "none";
  });

  $("#cloze-speak-btn").addEventListener("click", () => {
    audio.unlock();
    const q = quizState.cloze.current;
    if (!q) return;
    if (quizState.cloze.answered || state.settings.blindAudioCloze) {
      audio.speakExample(q.target, q.restoredText);
    } else {
      audio.speakText(q.promptText.replace(/＿＿＿＿/g, "空白"));
    }
  });

  $("#disc-expand-story")?.addEventListener("click", () => {
    const q = quizState.disc.current;
    if (!q || !q.fullPromptText) return;
    $("#disc-prompt").textContent = q.fullPromptText;
    $("#disc-expand-wrap").style.display = "none";
  });

  $("#disc-speak-btn").addEventListener("click", () => {
    audio.unlock();
    const q = quizState.disc.current;
    if (!q) return;
    if (quizState.disc.answered) audio.speakIdiom(q.target);
    else if (q.kind === "xingyin_pron") audio.speakText(q.subHint || q.promptText);
    else audio.speakText(($("#disc-prompt").textContent || q.promptText).replace(/＿＿＿＿/g, "空白"));
  });

  // Disc submode chips
  $$("#disc-submode-strip .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      quizState.disc.subMode = btn.dataset.discMode;
      $$("#disc-submode-strip .chip").forEach((b) => b.classList.toggle("active", b === btn));
      startQuiz("disc");
    });
  });

  // Commute controls
  $("#commute-toggle-btn").addEventListener("click", () => {
    if (commute.playing) stopCommute();
    else startCommute();
  });
  $("#commute-prev-btn").addEventListener("click", () => stepCommute(-1));
  $("#commute-next-btn").addEventListener("click", () => stepCommute(1));

  $$("#commute-pattern-strip .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.settings.commutePattern = btn.dataset.pattern;
      saveState(state);
      applySettingsToUi();
    });
  });
  $$("#commute-sleep-strip .chip").forEach((btn) => {
    btn.addEventListener("click", () => setCommuteSleepTimer(Number(btn.dataset.sleep)));
  });

  // Library search & filter
  let searchTimer = null;
  $("#lib-search").addEventListener("input", (e) => {
    library.query = e.target.value;
    library.limit = 40;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderLibrary(), 120);
  });

  $$("#lib-filter-strip .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      library.filter = btn.dataset.libFilter;
      library.limit = 40;
      $$("#lib-filter-strip .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderLibrary();
    });
  });

  $("#lib-load-more").addEventListener("click", () => {
    library.limit += 40;
    renderLibrary();
  });

  // Sync & Backup
  $("#btn-sync-generate").addEventListener("click", () => {
    const code = generateSyncCode();
    $("#sync-code-input").value = code;
    runCloudSync(code);
  });
  $("#btn-sync-bind").addEventListener("click", () => {
    const code = normalizeSyncCode($("#sync-code-input").value);
    if (!isValidSyncCode(code)) {
      showToast("同步碼格式錯誤（應為 FI-XXXX-XXXX-XXXX）");
      return;
    }
    runCloudSync(code);
  });
  $("#btn-sync-now").addEventListener("click", () => {
    const code = getSavedSyncCode();
    if (code) runCloudSync(code);
  });
  $("#btn-sync-unlink").addEventListener("click", () => {
    openConfirmModal(
      "解除跨裝置同步",
      "確定要解除此裝置的同步碼綁定嗎？本機進度仍會保留，不會刪除。",
      () => {
        setSavedSyncCode("");
        renderSyncStatus();
        updateScreenBadge();
        showToast("已解除同步碼綁定");
      },
      "FIM-CONFIRM-SYNC"
    );
  });

  $("#btn-export-json").addEventListener("click", () => {
    const blob = new Blob([exportBackupJson(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `five-idioms-backup-${todayDateKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("已匯出 JSON 備份檔");
  });

  $("#input-import-json").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      state = parseBackupJson(text);
      saveState(state);
      applySettingsToUi();
      await renderLibrary();
      await renderHome();
      showToast("已成功還原學習進度！");
    } catch (err) {
      showToast(err.message || "匯入失敗");
    } finally {
      e.target.value = "";
    }
  });

  $("#btn-reset-progress").addEventListener("click", () => {
    openConfirmModal(
      "清除本機學習進度",
      "這將清空此裝置上的所有熟練度、錯題本與連續天數紀錄（建議先匯出 JSON 備份）。確定要清除嗎？",
      async () => {
        const keepSettings = { ...state.settings };
        state = createEmptyState();
        state.settings = keepSettings;
        saveState(state);
        await renderLibrary();
        await renderHome();
        showToast("已清除本機學習進度");
      },
      "FIM-CONFIRM-RESET"
    );
  });

  // Modal close
  $("#modal-close-btn").addEventListener("click", closeModal);
  $("#app-modal").addEventListener("click", (e) => {
    if (e.target === $("#app-modal")) closeModal();
  });

  // Keyboard shortcuts (1-4, Space, Enter, Escape)
  document.addEventListener("keydown", (e) => {
    if (activeModalCode) {
      if (e.key === "Escape") closeModal();
      return;
    }
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (currentTab === "unpack") {
      if (e.key === " " && unpack.current) {
        e.preventDefault();
        audio.unlock();
        audio.speakIdiom(unpack.current);
      } else if (e.key === "Enter" && unpack.phase === "front") {
        e.preventDefault();
        revealUnpack();
      } else if (unpack.phase === "reveal" && /^[1-3]$/.test(e.key)) {
        e.preventDefault();
        rateUnpack(e.key === "1" ? 1 : e.key === "2" ? 3 : 5);
      }
      return;
    }

    if (currentTab === "cloze" || currentTab === "disc") {
      const qs = quizState[currentTab];
      if (qs.phase === "question" && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        handleQuizAnswer(currentTab, Number(e.key) - 1);
      } else if (e.key === " ") {
        e.preventDefault();
        $(`#${currentTab}-speak-btn`)?.click();
      } else if (e.key === "Enter" && qs.phase === "reveal") {
        e.preventDefault();
        advanceQuiz(currentTab);
      }
    }
  });

  // Page leave stats flush
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      statsCollector.flush({ useBeacon: true });
    }
  });
  window.addEventListener("pagehide", () => {
    statsCollector.flush({ useBeacon: true });
  });
}

/* ==================== Bootstrap ==================== */
async function init() {
  screenInspector.init();
  applySettingsToUi();
  renderInAppBanner();
  bindEvents();

  audio.onManifestLoaded = () => {
    $("#audio-engine-badge").textContent = audio.getEngineLabel(1);
    updateScreenBadge();
  };
  audio.onSilentHint = (msg) => showToast(msg);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  try {
    await store.loadMeta();
    await renderHome();
    loadTrends();
  } catch (err) {
    showToast(`詞庫載入失敗：${err.message}`);
  }
  updateScreenBadge();
}

init();
