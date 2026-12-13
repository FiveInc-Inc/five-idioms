import test from "node:test";
import assert from "node:assert/strict";
import {
  formatCatalogMarkdown,
  parseDebugQuery,
  resolveScreenInfo,
  SCREEN_CATALOG,
} from "../public/js/screen-code.js";

test("SCREEN_CATALOG 全部使用 FI- / FIM- 前綴且無重複、不與五分聽 FL- 撞碼", () => {
  const codes = SCREEN_CATALOG.map((x) => x.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.length >= 24);
  for (const code of codes) {
    assert.match(code, /^FIM?-/);
    assert.ok(!code.startsWith("FL"));
  }
});

test("parseDebugQuery 解析常見 Debug 參數", () => {
  assert.deepEqual(parseDebugQuery("?debug=1"), { action: "on", key: "debug" });
  assert.deepEqual(parseDebugQuery("?debug=list"), { action: "list", key: "debug" });
  assert.deepEqual(parseDebugQuery("?screen=print"), { action: "print", key: "screen" });
  assert.deepEqual(parseDebugQuery("?debug=0"), { action: "off", key: "debug" });
  assert.deepEqual(parseDebugQuery("?foo=bar"), { action: "none", key: null });
});

test("resolveScreenInfo 正確推導各模式與疊加彈窗編碼", () => {
  assert.equal(resolveScreenInfo({ tab: "home" }).codeText, "FI-HOME");
  assert.equal(resolveScreenInfo({ tab: "unpack", quizState: "front" }).codeText, "FI-UNPACK-01");
  assert.equal(resolveScreenInfo({ tab: "unpack", quizState: "reveal" }).codeText, "FI-UNPACK-02");
  assert.equal(resolveScreenInfo({ tab: "unpack", quizState: "summary" }).codeText, "FI-UNPACK-03");
  assert.equal(resolveScreenInfo({ tab: "unpack", quizState: "empty" }).codeText, "FI-UNPACK-00");
  assert.equal(resolveScreenInfo({ tab: "cloze", quizState: "question", blindAudioMode: false }).codeText, "FI-CLOZE-01");
  assert.equal(resolveScreenInfo({ tab: "cloze", quizState: "question", blindAudioMode: true }).codeText, "FI-CLOZE-04");
  assert.equal(resolveScreenInfo({ tab: "cloze", quizState: "reveal", blindAudioMode: true }).codeText, "FI-CLOZE-02");
  assert.equal(resolveScreenInfo({ tab: "disc", quizState: "summary" }).codeText, "FI-DISC-03");
  assert.equal(resolveScreenInfo({ tab: "commute", commutePlaying: true }).codeText, "FI-COMM-02");
  assert.equal(resolveScreenInfo({ tab: "library", libraryFilter: "xingyin" }).codeText, "FI-LIB-04");
  assert.equal(resolveScreenInfo({ tab: "library", hasAliasMatch: true }).codeText, "FI-LIB-06");
  assert.equal(
    resolveScreenInfo({ tab: "library", libraryFilter: "disc", modalCode: "FIM-IDIOM", inAppBanner: true }).codeText,
    "FI-LIB-03 / FIM-INAPP / FIM-IDIOM"
  );

  const md = formatCatalogMarkdown();
  assert.ok(md.includes("`FI-HOME`") && md.includes("`FI-UNPACK-01`") && md.includes("`FI-CLOZE-04`") && md.includes("`FIM-LICENSE`"));
});
