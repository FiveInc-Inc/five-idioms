import test from "node:test";
import assert from "node:assert/strict";
import { generateSyncCode, isValidSyncCode, mergeStates, normalizeSyncCode } from "../public/js/sync-logic.js";

test("同步碼使用 FI- 前綴並拒絕五分聽 FL- 前綴", () => {
  const code = generateSyncCode();
  assert.match(code, /^FI-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
  assert.equal(isValidSyncCode(code), true);
  assert.equal(isValidSyncCode("FL-ABCD-EFGH-JKMN"), false);

  assert.equal(normalizeSyncCode("fi abcd efgh 2345"), "FI-ABCD-EFGH-2345");
  assert.equal(normalizeSyncCode("ABCDEFGH2345"), "FI-ABCD-EFGH-2345");
  assert.equal(normalizeSyncCode("too-short"), "");
});

test("mergeStates 雙向無損合併進度與每日統計", () => {
  const local = {
    version: 1,
    settings: { theme: "paper", voice: "hsiaochen" },
    progress: {
      "L1-0001": { reps: 1, lastReviewedAt: 1000 },
      "L1-0002": { reps: 3, lastReviewedAt: 5000 },
    },
    daily: { "2026-10-01": { reviewed: 10, correct: 8, listened: 2 } },
    updatedAt: 5000,
  };
  const remote = {
    version: 1,
    settings: { theme: "dark" },
    progress: {
      "L1-0001": { reps: 2, lastReviewedAt: 3000 },
      "L2-0010": { reps: 1, lastReviewedAt: 2000 },
    },
    daily: { "2026-10-01": { reviewed: 6, correct: 9, listened: 5 } },
    updatedAt: 9000,
  };

  const merged = mergeStates(local, remote);
  assert.equal(merged.progress["L1-0001"].reps, 2);
  assert.equal(merged.progress["L1-0002"].reps, 3);
  assert.equal(merged.progress["L2-0010"].reps, 1);
  assert.deepEqual(merged.daily["2026-10-01"], { reviewed: 10, correct: 9, listened: 5 });
  assert.equal(merged.settings.theme, "dark");
});
