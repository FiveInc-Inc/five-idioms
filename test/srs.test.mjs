import test from "node:test";
import assert from "node:assert/strict";
import { buildSessionQueue, computeStats, DAY_MS, getMasteryState, reviewCard } from "../public/js/srs.js";

test("reviewCard 答錯自動入錯題本，連續答對兩次自動移出錯題本", () => {
  const t0 = 1_700_000_000_000;
  const c1 = reviewCard(undefined, 1, t0);
  assert.equal(c1.mistake, true);
  assert.equal(c1.lapses, 1);
  assert.equal(c1.streakCorrect, 0);
  assert.equal(c1.dueAt, t0 + 10 * 60 * 1000);
  assert.equal(getMasteryState(c1), "mistake");

  const c2 = reviewCard(c1, 4, t0 + 60_000);
  assert.equal(c2.mistake, true, "只答對 1 次仍應留在錯題本");
  assert.equal(c2.streakCorrect, 1);

  const c3 = reviewCard(c2, 4, t0 + DAY_MS);
  assert.equal(c3.mistake, false, "連續答對 2 次應自動移出錯題本");
  assert.equal(c3.streakCorrect, 2);
  assert.equal(getMasteryState(c3), "learning");
});

test("reviewCard 連續答對推進至精熟狀態 (mastered)", () => {
  let card;
  let now = 1_700_000_000_000;
  for (let i = 0; i < 4; i++) {
    card = reviewCard(card, 4, now);
    now += card.intervalDays * DAY_MS;
  }
  assert.ok(card.intervalDays >= 14);
  assert.equal(getMasteryState(card), "mastered");
});

test("buildSessionQueue 依優先序與專區過濾排程", () => {
  const now = 1_700_000_000_000;
  const items = [
    { id: "L1-0001", flags: { hasCloze: true, hasDisc: true, hasXingYin: false } },
    { id: "L1-0002", flags: { hasCloze: true, hasDisc: false, hasXingYin: true } },
    { id: "L1-0003", flags: { hasCloze: false, hasDisc: false, hasXingYin: false } },
  ];
  const progress = {
    "L1-0002": reviewCard(undefined, 1, now - 20 * 60 * 1000), // 錯題到期
  };

  const qAll = buildSessionQueue(items, progress, { now, requireCloze: true, randomize: false });
  assert.deepEqual(qAll.map((x) => x.id), ["L1-0002", "L1-0001"]);

  const qDisc = buildSessionQueue(items, progress, { now, onlyDisc: true, randomize: false });
  assert.deepEqual(qDisc.map((x) => x.id), ["L1-0001"]);

  const qXy = buildSessionQueue(items, progress, { now, onlyXingYin: true, randomize: false });
  assert.deepEqual(qXy.map((x) => x.id), ["L1-0002"]);

  const stats = computeStats(items, progress, now);
  assert.equal(stats.mistakes, 1);
  assert.equal(stats.due, 1);
  assert.equal(stats.unseen, 2);
});

test("buildSessionQueue 預設隨機：不再依詞庫順序出題，但仍遵守優先層級與配額", () => {
  const now = 1_700_000_000_000;
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: `L1-${String(i + 1).padStart(4, "0")}`,
    flags: { hasCloze: true, hasDisc: false, hasXingYin: false },
  }));
  const ids = items.map((x) => x.id);

  const orders = new Set();
  for (let i = 0; i < 20; i++) {
    const q = buildSessionQueue(items, {}, { now, sessionSize: 10 });
    assert.equal(q.length, 10);
    assert.equal(new Set(q.map((x) => x.id)).size, 10);
    orders.add(q.map((x) => x.id).join());
  }
  assert.ok(orders.size > 1, "多次出題的順序應不同");
  assert.notDeepEqual(
    buildSessionQueue(items, {}, { now, sessionSize: 10, rng: () => 0 }).map((x) => x.id),
    ids.slice(0, 10)
  );

  // 錯題到期仍然優先入選（即使最終順序被打亂）
  const progress = { "L1-0030": reviewCard(undefined, 1, now - 20 * 60 * 1000) };
  for (let i = 0; i < 20; i++) {
    const q = buildSessionQueue(items, progress, { now, sessionSize: 3, dailyNewLimit: 10 });
    assert.ok(q.some((x) => x.id === "L1-0030"));
  }
});
