import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

test("Worker /audio/* 驗證台灣聲線白名單並支援 HTTP 206 Range 切片", async () => {
  const payload = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const r2 = {
    async head(key) {
      if (key === "hsiaochen/L1-0001.mp3") return { size: payload.byteLength };
      return null;
    },
    async get(key, opts) {
      if (key === "hsiaochen/L1-0001.mp3") {
        if (opts?.range) {
          const slice = payload.slice(opts.range.offset, opts.range.offset + opts.range.length);
          return { size: slice.byteLength, body: slice, httpEtag: '"etag-1"' };
        }
        return { size: payload.byteLength, body: payload, httpEtag: '"etag-1"' };
      }
      return null;
    },
  };

  // 非法路徑（例如沿用五分聽 us/ 或路徑穿越）應回 404
  const badRes = await worker.fetch(
    new Request("https://five-idioms.fiveinc.studio/audio/us/L1-0001.mp3"),
    { AUDIO_BUCKET: r2 },
    {}
  );
  assert.equal(badRes.status, 404);

  // iOS Safari 常見 bytes=0-1 Range 請求應回 206 Partial Content
  const rangeRes = await worker.fetch(
    new Request("https://five-idioms.fiveinc.studio/audio/hsiaochen/L1-0001.mp3", {
      headers: { Range: "bytes=0-1" },
    }),
    { AUDIO_BUCKET: r2 },
    {}
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get("Content-Range"), "bytes 0-1/10");
  assert.equal(rangeRes.headers.get("Content-Length"), "2");
  const bytes = new Uint8Array(await rangeRes.arrayBuffer());
  assert.deepEqual(Array.from(bytes), [0, 1]);
});

test("Worker /audio/manifest.json 在未綁定 R2 時優雅退回靜態 ASSETS", async () => {
  const res = await worker.fetch(
    new Request("https://five-idioms.fiveinc.studio/audio/manifest.json"),
    {
      ASSETS: {
        async fetch() {
          return new Response(JSON.stringify({ baseUrl: "", available: { hsiaochen: [], yunjhe: [] } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    },
    {}
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.available.hsiaochen, []);
});
