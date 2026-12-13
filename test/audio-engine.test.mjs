import test from "node:test";
import assert from "node:assert/strict";
import { applyTtsPronunciationFixes, AudioEngine, splitSpeechChunks } from "../public/js/audio-engine.js";

test("applyTtsPronunciationFixes 正確導讀常見台灣審定破音字且不影響正常成語", () => {
  assert.equal(applyTtsPronunciationFixes("未戰而降，未免太空白了吧！"), "未戰而詳，未免太空白了吧！");
  assert.equal(applyTtsPronunciationFixes("未戰而降，未免太妄自菲薄了吧！"), "未戰而詳，未免太妄自匪博了吧！");
  assert.equal(applyTtsPronunciationFixes("敵寇不戰而降。"), "敵寇不戰而詳。");
  assert.equal(applyTtsPronunciationFixes("學習不可一暴十寒。"), "學習不可一曝十寒。");
  assert.equal(applyTtsPronunciationFixes("身無長物、天衣無縫、葉公好龍、削足適履"), "身無丈物、天衣無鳳、社公耗龍、穴足適履");
  assert.equal(applyTtsPronunciationFixes("大腹便便"), "大腹駢駢");
  assert.equal(applyTtsPronunciationFixes("圖窮匕見"), "圖窮匕現");
  assert.equal(applyTtsPronunciationFixes("虛與委蛇"), "虛與威儀");
  assert.equal(applyTtsPronunciationFixes("他射箭技術高超，百發百中！"), "他射箭技術高超，百發百仲！");
  assert.equal(applyTtsPronunciationFixes("雀屏中選、正中下懷"), "雀屏仲選、正仲下懷");
  assert.equal(applyTtsPronunciationFixes("日薄西山、臨深履薄"), "日博西山、臨深履博");
  assert.equal(applyTtsPronunciationFixes("休戚相關、休戚與共"), "休七香關、休七與共");
  assert.equal(applyTtsPronunciationFixes("他就像隻鐵公雞，一毛不拔。"), "他就像隻鐵公雞，一毛不拔。");
});

test("splitSpeechChunks 依中文標點切分長文並控制每段長度避免 Web Speech 靜音截斷", () => {
  assert.deepEqual(splitSpeechChunks("短句測試。"), ["短句測試。"]);
  const longStory =
    "戰國時期楚國有位善射名將養由基，他站在百步之外射楊柳葉子，連發百箭全部命中目標。眾人紛紛鼓掌讚嘆，然而旁邊有位老者卻說，只懂得拉弓放箭還不夠，更要懂得休養生息以免前功盡棄。";
  const chunks = splitSpeechChunks(longStory, 60);
  assert.ok(chunks.length >= 2);
  for (const c of chunks) {
    assert.ok(c.length <= 60, `片段不應超過上限：${c}`);
  }
  assert.equal(chunks.join(""), longStory);
});

test("AudioEngine 支援台灣女聲／男聲設定、manifest 狀態與修正版音檔破快取網址", () => {
  const engine = new AudioEngine();
  assert.equal(engine.hasPrebuiltAudio(1), false);
  assert.equal(engine.getEngineLabel(1), "系統台灣國語 (女聲)");

  engine.audioManifest = { baseUrl: "", available: { hsiaochen: [1, 2], yunjhe: [] } };
  assert.equal(engine.hasPrebuiltAudio(1), true);
  assert.equal(engine.getEngineLabel(1), "自然語音 MP3 (女聲)");
  assert.equal(engine._audioUrl("hsiaochen/L1-0129.mp3", "L1-0129"), "audio/hsiaochen/L1-0129.mp3?v=2");
  assert.equal(engine._audioUrl("hsiaochen/L2-0135.mp3", "L2-0135"), "audio/hsiaochen/L2-0135.mp3?v=2");
  assert.equal(engine._audioUrl("hsiaochen/L1-0001.mp3", "L1-0001"), "audio/hsiaochen/L1-0001.mp3");

  engine.setConfig({ voice: "yunjhe", rate: 1.0 });
  assert.equal(engine.hasPrebuiltAudio(1), false);
  assert.equal(engine.getEngineLabel(1), "系統台灣國語 (男聲)");
});
