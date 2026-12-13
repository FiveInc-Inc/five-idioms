import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  alignIdiomRuby,
  buildClozeQuestion,
  buildMeaningQuestion,
  buildStoryCompressQuestion,
  buildXingYinQuestion,
  buildZhuyinToneChoices,
  hasSemanticOverlap,
  maskIdiomInSentence,
  selectSmartDistractors,
  sharedHanChars,
} from "../public/js/quiz-engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "..", "public", "data");
const level1 = JSON.parse(fs.readFileSync(path.join(dataDir, "level-1.json"), "utf8"));
const level3 = JSON.parse(fs.readFileSync(path.join(dataDir, "level-3.json"), "utf8"));
const samplePool = [...level1, ...level3];

function makeDeterministicRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test("maskIdiomInSentence 支援原例句與官方辨識空格 ∼", () => {
  const m1 = maskIdiomInSentence("他就像隻鐵公雞，一毛不拔。", "一毛不拔");
  assert.equal(m1.before, "他就像隻鐵公雞，");
  assert.equal(m1.after, "。");
  assert.equal(m1.masked, "他就像隻鐵公雞，＿＿＿＿。");
  assert.equal(m1.restored, "他就像隻鐵公雞，一毛不拔。");

  const m2 = maskIdiomInSentence("他就像隻鐵公雞，∼。", "一毛不拔");
  assert.equal(m2.fromOfficialBlank, true);
  assert.equal(m2.masked, "他就像隻鐵公雞，＿＿＿＿。");
  assert.equal(m2.restored, "他就像隻鐵公雞，一毛不拔。");
});

test("sharedHanChars 與 hasSemanticOverlap 基本語義檢查", () => {
  assert.equal(sharedHanChars("一毛不拔", "一丘之貉"), 1);
  assert.equal(sharedHanChars("朝三暮四", "朝秦暮楚"), 2);
  assert.equal(sharedHanChars("一毛不拔", "水落石出"), 0);

  assert.equal(hasSemanticOverlap("形容人非常吝嗇、愛錢。", "比喻人極度吝嗇、愛錢。"), true);
  assert.equal(hasSemanticOverlap("形容人非常吝嗇。", "比喻夫妻離散後重圓。"), false);
});

test("selectSmartDistractors 排除一般近義詞但允許官方辨識 ㄨ 對照詞", () => {
  const target = level1.find((x) => x.w === "一毛不拔") || level1.find((x) => x.flags?.hasDiscCases);
  assert.ok(target, "應能在 L1 找到具官方辨識對照題的成語");

  // 一般模式：不應包含近義詞
  const normalDistractors = selectSmartDistractors(target, samplePool, {
    forcedDiscWords: [],
    count: 4,
    rng: makeDeterministicRng(7),
  });
  assert.equal(normalDistractors.length, 3);
  for (const d of normalDistractors) {
    assert.notEqual(d.item.id, target.id);
    assert.ok(!target.syn.includes(d.item.w), `一般例句不應選入近義詞 ${d.item.w}`);
  }

  // 官方辨識 〇/ㄨ 模式：若對照詞在詞池中，應優先納入並標記 reasonTag = "disc"
  const peerCase = target.disc?.cases?.find((c) => c.ok.includes(target.w) && c.no.length > 0);
  if (peerCase) {
    const inPoolPeer = peerCase.no.find((w) => samplePool.some((x) => x.w === w));
    if (inPoolPeer) {
      const discDistractors = selectSmartDistractors(target, samplePool, {
        forcedDiscWords: peerCase.no,
        count: 4,
        rng: makeDeterministicRng(11),
      });
      const hit = discDistractors.find((d) => d.item.w === inPoolPeer);
      assert.ok(hit, `官方辨識例句應強制納入對照詞 ${inPoolPeer}`);
      assert.equal(hit.reasonTag, "disc");
    }
  }
});

test("buildClozeQuestion 在真實詞庫上穩定產生 4 個不重複選項且恰有 1 個正解", () => {
  const rng = makeDeterministicRng(101);
  for (const item of level1.slice(0, 30)) {
    const q = buildClozeQuestion(item, samplePool, { rng });
    assert.ok(q, `${item.w} 應可產生挖空題`);
    assert.equal(q.choices.length, 4);
    assert.equal(q.choices.filter((c) => c.isCorrect).length, 1);
    assert.equal(new Set(q.choices.map((c) => c.label)).size, 4);
    assert.ok(q.promptText.includes("＿＿＿＿"));
    assert.ok(!q.promptText.includes(item.w), "題幹不應洩漏答案成語");
  }
});

test("buildZhuyinToneChoices 與 buildXingYinQuestion 正確建構易錯形音題", () => {
  const zyChoices = buildZhuyinToneChoices("ㄈㄥˋ", "ㄈㄥˊ", makeDeterministicRng(5));
  assert.equal(zyChoices.length, 4);
  assert.equal(zyChoices.filter((c) => c.isCorrect).length, 1);
  assert.ok(zyChoices.some((c) => c.label === "ㄈㄥˊ" && c.reasonTag === "official_wrong_zy"));

  const xyItems = samplePool.filter((x) => x.flags?.hasXingYin);
  assert.ok(xyItems.length >= 100);
  const rng = makeDeterministicRng(23);
  for (const item of xyItems.slice(0, 20)) {
    const q = buildXingYinQuestion(item, samplePool, { rng });
    assert.ok(q);
    assert.ok(q.choices.length >= 2 && q.choices.length <= 4);
    assert.equal(q.choices.filter((c) => c.isCorrect).length, 1);
  }
});

test("buildMeaningQuestion 支援易混專區、形音專區與釋義快刷", () => {
  const rng = makeDeterministicRng(99);
  const discItem = samplePool.find((x) => x.flags?.hasDiscCases);
  const qDisc = buildMeaningQuestion(discItem, samplePool, { scope: "disc", rng });
  assert.equal(qDisc.choices.filter((c) => c.isCorrect).length, 1);

  const qMeaning = buildMeaningQuestion(level1[0], samplePool, { forceSubMode: "meaning", rng });
  assert.equal(qMeaning.kind, "meaning");
  assert.equal(qMeaning.choices.length, 4);
  assert.ok(!qMeaning.promptText.includes(level1[0].w));
});

test("alignIdiomRuby 精準逐字對齊漢字與注音並提供無法對齊之保底", () => {
  const ok = alignIdiomRuby("一毛不拔", "ㄧ ㄇㄠˊ ㄅㄨˋ ㄅㄚˊ");
  assert.equal(ok.aligned, true);
  assert.deepEqual(
    ok.pairs.map((p) => [p.ch, p.zy]),
    [
      ["一", "ㄧ"],
      ["毛", "ㄇㄠˊ"],
      ["不", "ㄅㄨˋ"],
      ["拔", "ㄅㄚˊ"],
    ]
  );

  // 含標點（如「五十步，笑百步」）仍僅對齊漢字
  const punct = alignIdiomRuby("五十步，笑百步", "ㄨˇ ㄕˊ ㄅㄨˋ ㄒㄧㄠˋ ㄅㄞˇ ㄅㄨˋ");
  assert.equal(punct.aligned, true);
  assert.equal(punct.pairs[3].isHan, false);
  assert.equal(punct.pairs[3].ch, "，");

  // 音節數不符時優雅降級
  const fallback = alignIdiomRuby("一毛不拔", "ㄧ ㄇㄠˊ");
  assert.equal(fallback.aligned, false);
  assert.equal(fallback.zy, "ㄧ ㄇㄠˊ");
});

test("buildClozeQuestion 盲聽模式 preferPrimaryExample 優先命中首選例句音檔", () => {
  const rng = makeDeterministicRng(77);
  const candidates = level1.filter((x) => x.exIdx >= 0 && x.exs?.[x.exIdx]?.includes(x.w)).slice(0, 25);
  assert.ok(candidates.length >= 20);
  for (const item of candidates) {
    const q = buildClozeQuestion(item, samplePool, { rng, preferPrimaryExample: true });
    assert.ok(q);
    assert.equal(q.usesPrimaryAudio, true, `${item.w} 盲聽模式應優先命中已預錄的 *_ex.mp3 首選例句`);
    assert.equal(q.restoredText, item.exs[item.exIdx]);
    assert.equal(q.choices.length, 4);
    assert.equal(q.choices.filter((c) => c.isCorrect).length, 1);
  }
});

test("buildStoryCompressQuestion 與 buildMeaningQuestion(story) 原字遮罩典故且不洩題", () => {
  const rng = makeDeterministicRng(135);
  const storyItems = samplePool.filter((x) => x.story && x.story.trim().length > 40).slice(0, 25);
  assert.ok(storyItems.length >= 20);

  for (const item of storyItems) {
    const q = buildStoryCompressQuestion(item, samplePool, { rng });
    assert.ok(q);
    assert.equal(q.kind, "story_compress");
    assert.equal(q.choices.length, 4);
    assert.equal(q.choices.filter((c) => c.isCorrect).length, 1);
    assert.equal(new Set(q.choices.map((c) => c.label)).size, 4);
    assert.ok(!q.promptText.includes(item.w), `${item.w} 故事題幹不應洩漏答案成語`);
    assert.ok(!q.fullPromptText.includes(item.w), `${item.w} 展開完整故事也不應洩漏答案成語`);
  }

  const routed = buildMeaningQuestion(storyItems[0], samplePool, { forceSubMode: "story", rng });
  assert.equal(routed.kind, "story_compress");
});
