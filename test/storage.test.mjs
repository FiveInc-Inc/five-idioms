import test from "node:test";
import assert from "node:assert/strict";
import {
  computeStreak,
  createEmptyState,
  exportBackupJson,
  parseBackupJson,
  recordDailyActivity,
  todayDateKey,
} from "../public/js/storage.js";

test("computeStreak 正確計算連續練習天數", () => {
  const base = new Date(2026, 9, 10); // 2026-10-10
  const daily = {
    "2026-10-08": { reviewed: 10, correct: 8, listened: 0 },
    "2026-10-09": { reviewed: 0, correct: 0, listened: 5 },
    "2026-10-10": { reviewed: 5, correct: 4, listened: 0 },
  };
  assert.equal(computeStreak(daily, base), 3);

  // 今天尚未練時，應從昨天往回算
  const dailyNoToday = {
    "2026-10-08": { reviewed: 10, correct: 8, listened: 0 },
    "2026-10-09": { reviewed: 5, correct: 5, listened: 0 },
  };
  assert.equal(computeStreak(dailyNoToday, base), 2);
});

test("exportBackupJson 與 parseBackupJson 完整往返", () => {
  const st = createEmptyState();
  recordDailyActivity(st, { reviewed: 3, correct: 2, listened: 1 });
  st.progress["L1-0001"] = { reps: 2, intervalDays: 4, ease: 2.5, dueAt: 100, lastReviewedAt: 50, lapses: 0, streakCorrect: 2, mistake: false };

  const json = exportBackupJson(st);
  assert.ok(json.includes('"app": "FiveIdioms"'));
  const restored = parseBackupJson(json);
  assert.equal(restored.progress["L1-0001"].reps, 2);
  assert.equal(restored.daily[todayDateKey()].reviewed, 3);
  assert.throws(() => parseBackupJson("{}"), /備份檔格式不正確/);
});
