/**
 * 五分典 FiveIdioms — 全台匿名成語練習熱度批次上報與排行榜讀取客戶端
 */

const QUEUE_STORAGE_KEY = "fiveidioms_stats_queue_v1";
const DAILY_TOKEN_STORAGE_KEY = "fiveidioms_daily_anon_v1";
const AUTO_FLUSH_THRESHOLD = 15;
const IDIOM_ID_RE = /^L[1-6]-\d{4}$/;
const LEARNER_TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** 計算台灣時區（UTC+8）日期鍵 YYYY-MM-DD */
export function taiwanDateKey(nowMs = Date.now()) {
  const tw = new Date(nowMs + 8 * 60 * 60 * 1000);
  const y = tw.getUTCFullYear();
  const m = String(tw.getUTCMonth() + 1).padStart(2, "0");
  const d = String(tw.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function generateRandomToken() {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 24);
}

function createEmptyQueue() {
  return {
    items: {}, // { [idiomId]: { count, mistakeCount } }
    quizCount: 0,
    commuteCount: 0,
  };
}

export class StatsCollector {
  constructor({
    endpoint = "/api/stats",
    storage = typeof localStorage !== "undefined" ? localStorage : null,
    nowFn = () => Date.now(),
  } = {}) {
    this.endpoint = endpoint;
    this.storage = storage;
    this.nowFn = nowFn;
    this.flushing = false;
    this._dailyToken = null;
    this.queue = this._loadQueue();
  }

  getDailyLearnerToken(nowMs = this.nowFn()) {
    const today = taiwanDateKey(nowMs);
    if (this._dailyToken && this._dailyToken.date === today && LEARNER_TOKEN_RE.test(this._dailyToken.token)) {
      return this._dailyToken.token;
    }

    if (this.storage) {
      try {
        const raw = this.storage.getItem(DAILY_TOKEN_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.date === today && typeof parsed.token === "string" && LEARNER_TOKEN_RE.test(parsed.token)) {
            this._dailyToken = { date: today, token: parsed.token };
            return parsed.token;
          }
        }
      } catch {
        // ignore
      }
    }

    const token = generateRandomToken();
    this._dailyToken = { date: today, token };
    if (this.storage) {
      try {
        this.storage.setItem(DAILY_TOKEN_STORAGE_KEY, JSON.stringify(this._dailyToken));
      } catch {
        // ignore
      }
    }
    return token;
  }

  _loadQueue() {
    if (!this.storage) return createEmptyQueue();
    try {
      const raw = this.storage.getItem(QUEUE_STORAGE_KEY);
      if (!raw) return createEmptyQueue();
      const parsed = JSON.parse(raw);
      return {
        items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
        quizCount: Number(parsed.quizCount || 0),
        commuteCount: Number(parsed.commuteCount || 0),
      };
    } catch {
      return createEmptyQueue();
    }
  }

  _saveQueue() {
    if (!this.storage) return;
    try {
      if (this.pendingCount() === 0) {
        this.storage.removeItem(QUEUE_STORAGE_KEY);
      } else {
        this.storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.queue));
      }
    } catch {
      // ignore
    }
  }

  pendingCount() {
    return this.queue.quizCount + this.queue.commuteCount;
  }

  record(idiomId, { isMistake = false, mode = "quiz" } = {}) {
    if (!IDIOM_ID_RE.test(String(idiomId || ""))) return;
    const prev = this.queue.items[idiomId] || { count: 0, mistakeCount: 0 };
    prev.count += 1;
    if (isMistake) prev.mistakeCount += 1;
    this.queue.items[idiomId] = prev;

    if (mode === "commute") this.queue.commuteCount += 1;
    else this.queue.quizCount += 1;

    this._saveQueue();
    if (this.pendingCount() >= AUTO_FLUSH_THRESHOLD) {
      this.flush();
    }
  }

  _takeSnapshotPayload() {
    const items = Object.entries(this.queue.items).map(([id, v]) => ({
      id,
      count: v.count,
      mistakeCount: v.mistakeCount,
    }));
    const payload = {
      items,
      quizCount: this.queue.quizCount,
      commuteCount: this.queue.commuteCount,
      learnerToken: this.getDailyLearnerToken(),
    };
    this.queue = createEmptyQueue();
    this._saveQueue();
    return payload;
  }

  _mergeBack(snapshot) {
    for (const entry of snapshot.items || []) {
      const prev = this.queue.items[entry.id] || { count: 0, mistakeCount: 0 };
      prev.count += entry.count;
      prev.mistakeCount += entry.mistakeCount;
      this.queue.items[entry.id] = prev;
    }
    this.queue.quizCount += snapshot.quizCount || 0;
    this.queue.commuteCount += snapshot.commuteCount || 0;
    this._saveQueue();
  }

  async flush({ useBeacon = false } = {}) {
    if (this.flushing || this.pendingCount() === 0) return false;

    const snapshot = this._takeSnapshotPayload();
    const bodyText = JSON.stringify(snapshot);
    const url = `${this.endpoint}/batch`;

    if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      try {
        const blob = new Blob([bodyText], { type: "application/json" });
        if (navigator.sendBeacon(url, blob)) return true;
      } catch {
        // fallback to fetch
      }
    }

    if (typeof fetch !== "function") {
      this._mergeBack(snapshot);
      return false;
    }

    this.flushing = true;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        keepalive: Boolean(useBeacon),
      });
      if (!res.ok) {
        this._mergeBack(snapshot);
        return false;
      }
      return true;
    } catch {
      this._mergeBack(snapshot);
      return false;
    } finally {
      this.flushing = false;
    }
  }

  async fetchTodayTrends() {
    if (typeof fetch !== "function") return null;
    try {
      const res = await fetch(`${this.endpoint}/today`);
      if (!res.ok) return null;
      const data = await res.json();
      return data && data.ok ? data : null;
    } catch {
      return null;
    }
  }
}
