import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { __resetStatsSchemaCacheForTests, normalizeBatchPayload } from "../functions/api/stats.js";

test("normalizeBatchPayload 嚴格過濾非法 ID 並限制批次上限", () => {
  const res = normalizeBatchPayload({
    items: [
      { id: "L1-0001", count: 3, mistakeCount: 1 },
      { id: "L1-0001", count: 2, mistakeCount: 1 },
      { id: "INVALID", count: 5, mistakeCount: 5 },
      { id: "L6-0100", count: 999, mistakeCount: 999 },
    ],
    quizCount: 5,
    learnerToken: "anon_token_123456",
  });
  assert.equal(res.valid, true);
  assert.equal(res.items.length, 2);
  assert.deepEqual(res.items[0], { id: "L1-0001", count: 5, mistakeCount: 2 });
  assert.equal(res.items[1].count, 20);
  assert.equal(res.items[1].mistakeCount, 20);
});

test("Worker /api/stats/batch 與 /api/stats/today 支援自動建表與匿名統計聚合", async () => {
  __resetStatsSchemaCacheForTests();
  let schemaReady = false;
  const totals = new Map();
  const learners = new Set();
  const itemStats = new Map();

  const db = {
    prepare(sql) {
      return {
        sql,
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
      };
    },
    async batch(stmts) {
      if (stmts[0].sql.startsWith("CREATE TABLE") || stmts[0].sql.startsWith("CREATE INDEX")) {
        schemaReady = true;
        return stmts.map(() => ({ results: [] }));
      }
      if (!schemaReady) {
        throw new Error("no such table: daily_totals");
      }
      return stmts.map((s) => {
        if (s.sql.includes("INSERT INTO daily_totals")) {
          const [date, q, c, ts] = s.args;
          const prev = totals.get(date) || { quiz_count: 0, commute_count: 0, updated_at: ts };
          prev.quiz_count += q;
          prev.commute_count += c;
          prev.updated_at = ts;
          totals.set(date, prev);
          return { results: [] };
        }
        if (s.sql.includes("INSERT OR IGNORE INTO daily_learners")) {
          learners.add(`${s.args[0]}:${s.args[1]}`);
          return { results: [] };
        }
        if (s.sql.includes("INSERT INTO daily_idiom_stats")) {
          const [date, id, cnt, mis] = s.args;
          const k = `${date}:${id}`;
          const prev = itemStats.get(k) || { idiom_id: id, count: 0, mistake_count: 0 };
          prev.count += cnt;
          prev.mistake_count += mis;
          itemStats.set(k, prev);
          return { results: [] };
        }
        if (s.sql.includes("FROM daily_totals WHERE date")) {
          const row = totals.get(s.args[0]);
          return { results: row ? [row] : [] };
        }
        if (s.sql.includes("FROM daily_learners")) {
          return { results: [{ count: learners.size }] };
        }
        if (s.sql.includes("SUM(quiz_count + commute_count)")) {
          let sum = 0;
          for (const v of totals.values()) sum += v.quiz_count + v.commute_count;
          return { results: [{ total: sum }] };
        }
        if (s.sql.includes("FROM daily_idiom_stats")) {
          return { results: Array.from(itemStats.values()) };
        }
        return { results: [] };
      });
    },
  };

  const postRes = await worker.fetch(
    new Request("https://five-idioms.fiveinc.studio/api/stats/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ id: "L1-0001", count: 2, mistakeCount: 1 }],
        quizCount: 2,
        learnerToken: "learner_abc12345",
      }),
    }),
    { DB: db },
    {}
  );
  assert.equal(postRes.status, 200);
  const postData = await postRes.json();
  assert.equal(postData.acceptedItems, 1);

  const getRes = await worker.fetch(
    new Request("https://five-idioms.fiveinc.studio/api/stats/today"),
    { DB: db },
    {}
  );
  assert.equal(getRes.status, 200);
  const today = await getRes.json();
  assert.equal(today.activeLearners, 1);
  assert.equal(today.totalCount, 2);
  assert.equal(today.hotItems[0].id, "L1-0001");
  assert.equal(today.hardItems[0].mistakeCount, 1);
});
