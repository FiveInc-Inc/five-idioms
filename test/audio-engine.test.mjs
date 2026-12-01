import test from "node:test";
import assert from "node:assert/strict";
import { applyTtsPronunciationFixes, AudioEngine } from "../public/js/audio-engine.js";

test("applyTtsPronunciationFixes 正確導讀常見台灣審定破音字且不影響正常成語", () => {
  assert.equal(applyTtsPronunciationFixes("未戰而降，未免太空白了吧！"), "未戰而詳，未免太空白了吧！");
  assert.equal(applyTtsPronunciationFixes("未戰而降，未免太妄自菲薄了吧！"), "未戰而詳，未免太妄自匪博了吧！");
  assert.equal(applyTtsPronunciationFixes("敵寇不戰而降。"), "敵寇不戰而詳。");
  assert.equal(applyTtsPronunciationFixes("學習不可一暴十寒。"), "學習不可一曝十寒。");
  assert.equal(applyTtsPronunciationFixes("身無長物、天衣無縫、葉公好龍、削足適履"), "身無丈物、天衣無鳳、社公耗龍、穴足適履");
  assert.equal(applyTtsPronunciationFixes("大腹便便"), "大腹駢駢");
  assert.equal(applyTtsPronunciationFixes("圖窮匕見"), "圖窮匕現");
  assert.equal(applyTtsPronunciationFixes("虛與委蛇"), "虛與威儀");
  assert.equal(applyTtsPronunciationFixes("他就像隻鐵公雞，一毛不拔。"), "他就像隻鐵公雞，一毛不拔。");
});

test("AudioEngine 支援台灣女聲／男聲設定與 manifest 狀態判定", () => {
  const engine = new AudioEngine();
  assert.equal(engine.hasPrebuiltAudio(1), false);
  assert.equal(engine.getEngineLabel(1), "系統台灣國語 (女聲)");

  engine.audioManifest = { baseUrl: "", available: { hsiaochen: [1, 2], yunjhe: [] } };
  assert.equal(engine.hasPrebuiltAudio(1), true);
  assert.equal(engine.getEngineLabel(1), "自然語音 MP3 (女聲)");

  engine.setConfig({ voice: "yunjhe", rate: 1.0 });
  assert.equal(engine.hasPrebuiltAudio(1), false);
  assert.equal(engine.getEngineLabel(1), "系統台灣國語 (男聲)");
});
