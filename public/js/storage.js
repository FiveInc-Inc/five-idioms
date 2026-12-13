/**
 * 五分典 FiveIdioms — 本機狀態持久化、每日連續紀錄與 JSON 備份
 */

const STORAGE_KEY = "fiveidioms_state_v1";

export const DEFAULT_SETTINGS = {
  voice: "hsiaochen",     // 'hsiaochen' (台灣女聲) | 'yunjhe' (台灣男聲)
  rate: 0.95,             // 0.8 | 0.95 | 1.0 | 1.15
  theme: "paper",         // 'paper' | 'dark' | 'eink'
  sessionSize: 15,        // 每次練習題數
  dailyGoal: 20,          // 每日目標複習數
  selectedScope: "sh-core", // 'jh' | 'sh-core' | 'sh-adv' | '1'..'6' | 'disc' | 'xingyin' | 'mistakes' | 'all'
  autoSpeak: false,       // 題目揭曉時自動朗讀
  showZhuyin: true,       // 題目與選項顯示逐字注音（Hash Key 友善，預設開啟）
  blindAudioCloze: false, // 語境挖空啟用盲聽例句模式（播放 Azure MP3）
  unpackAutoSpeak: true,  // 聽音解壓縮卡片進卡自動播音
  commutePattern: "standard", // 'standard' | 'story' | 'quick'
};

export function todayDateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function createEmptyState() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    progress: {}, // { [idiomId]: CardState }
    daily: {},    // { 'YYYY-MM-DD': { reviewed: number, correct: number, listened: number } }
    updatedAt: Date.now(),
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    return {
      version: 1,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      progress: parsed.progress && typeof parsed.progress === "object" ? parsed.progress : {},
      daily: parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {},
      updatedAt: parsed.updatedAt || Date.now(),
    };
  } catch {
    return createEmptyState();
  }
}

export function saveState(state) {
  state.updatedAt = Date.now();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 無痕模式或配額滿時靜默不中斷練習
  }
}

export function recordDailyActivity(state, { reviewed = 0, correct = 0, listened = 0 }) {
  const key = todayDateKey();
  const cur = state.daily[key] || { reviewed: 0, correct: 0, listened: 0 };
  cur.reviewed += reviewed;
  cur.correct += correct;
  cur.listened += listened;
  state.daily[key] = cur;
}

export function computeStreak(dailyMap, now = new Date()) {
  let streak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = todayDateKey(cursor);
  const todayAct = dailyMap[todayKey];
  const hasToday = todayAct && (todayAct.reviewed > 0 || todayAct.listened >= 3);

  if (!hasToday) {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let i = 0; i < 3650; i++) {
    const k = todayDateKey(cursor);
    const act = dailyMap[k];
    if (act && (act.reviewed > 0 || act.listened >= 3)) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function exportBackupJson(state) {
  return JSON.stringify(
    {
      app: "FiveIdioms",
      exportedAt: new Date().toISOString(),
      ...state,
    },
    null,
    2
  );
}

export function parseBackupJson(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== "object" || typeof parsed.progress !== "object") {
    throw new Error("備份檔格式不正確，請確認是五分典匯出的 JSON 檔案。");
  }
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
    progress: parsed.progress,
    daily: parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {},
    updatedAt: Date.now(),
  };
}
