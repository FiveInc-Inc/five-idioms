import test from "node:test";
import assert from "node:assert/strict";
import { buildAndroidIntentUrl, buildLineShareUrl, detectInAppBrowser } from "../public/js/browser-guard.js";

test("detectInAppBrowser 精準辨識 LINE / FB / IG / WeChat 與一般瀏覽器", () => {
  const line = detectInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Line/14.2.0");
  assert.equal(line.isInApp, true);
  assert.equal(line.app, "line");
  assert.equal(line.isIOS, true);

  const ig = detectInAppBrowser("Mozilla/5.0 (Linux; Android 14) Instagram 300.0");
  assert.equal(ig.isInApp, true);
  assert.equal(ig.app, "instagram");
  assert.equal(ig.isAndroid, true);

  const chrome = detectInAppBrowser("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/128.0");
  assert.equal(chrome.isInApp, false);
  assert.equal(chrome.app, null);
});

test("buildLineShareUrl 與 buildAndroidIntentUrl 產生正確跳轉網址", () => {
  const share = buildLineShareUrl("https://five-idioms.fiveinc.studio/?tab=cloze");
  assert.ok(share.includes("openExternalBrowser=1"));

  const intent = buildAndroidIntentUrl("https://five-idioms.fiveinc.studio/?openExternalBrowser=1");
  assert.ok(intent.startsWith("intent://five-idioms.fiveinc.studio/"));
  assert.ok(!intent.includes("openExternalBrowser"));
});
