import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

function createMockSyncDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes("SELECT payload_json")) {
                return rows.get(args[0]) || null;
              }
              return null;
            },
            async run() {
              if (sql.includes("INSERT INTO sync_profiles")) {
                rows.set(args[0], { payload_json: args[1], updated_at: args[2], created_at: args[3] });
              }
              return { success: true };
            },
          };
        },
      };
    },
  };
}

test("Worker /api/sync 未綁定 D1 時回傳 503 configured=false", async () => {
  const req = new Request("https://five-idioms.fiveinc.studio/api/sync", {
    headers: { "X-Sync-Code": "FI-ABCD-EFGH-2345" },
  });
  const res = await worker.fetch(req, {}, {});
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.equal(data.configured, false);
});

test("Worker /api/sync 拒絕 FL- 同步碼並僅以 SHA-256 雜湊儲存 FI- 進度", async () => {
  const db = createMockSyncDb();

  const badReq = new Request("https://five-idioms.fiveinc.studio/api/sync", {
    headers: { "X-Sync-Code": "FL-ABCD-EFGH-2345" },
  });
  const badRes = await worker.fetch(badReq, { DB: db }, {});
  assert.equal(badRes.status, 400);

  const code = "FI-ABCD-EFGH-2345";
  const putReq = new Request("https://five-idioms.fiveinc.studio/api/sync", {
    method: "PUT",
    headers: { "X-Sync-Code": code, "Content-Type": "application/json" },
    body: JSON.stringify({ progress: { "L1-0001": { reps: 2 } }, daily: {}, settings: { theme: "dark" } }),
  });
  const putRes = await worker.fetch(putReq, { DB: db }, {});
  assert.equal(putRes.status, 200);

  // 驗證資料庫不存明文同步碼
  assert.equal(db.rows.has(code), false);
  assert.equal(db.rows.size, 1);

  const getReq = new Request("https://five-idioms.fiveinc.studio/api/sync", {
    headers: { "X-Sync-Code": code },
  });
  const getRes = await worker.fetch(getReq, { DB: db }, {});
  assert.equal(getRes.status, 200);
  const body = await getRes.json();
  assert.equal(body.exists, true);
  assert.equal(body.state.progress["L1-0001"].reps, 2);
});
