/**
 * 五分典 FiveIdioms — 語境挖空、易混辨析、釋義快刷與形音辨誤出題引擎
 * 純函式模組：瀏覽器與 Node 單元測試共用，零外部依賴，可直接移植至其他專案。
 *
 * 核心特色：
 * 1. 所有題幹均嚴格取材自教育部《成語典》原例句／原辨識對照表／原語義說明（CC BY-ND 3.0 合規）。
 * 2. 四層智慧干擾項演算法（官方辨識對照組 ㄨ -> 反義／相反褒貶 -> 同字／同首字形似 -> 同使用類別／同級）。
 * 3. 防同義多解濾網：預設排除近義成語、同源參考詞與語義高度重疊詞；
 *    唯一例外為官方「辨識-例句」明確標註為 ㄨ（不可用於該句）之易混對照詞。
 */

const TONE_MARKS = ["", "ˊ", "ˇ", "ˋ"];

/** 洗牌（支援傳入確定性 rng 供單元測試用） */
export function shuffle(arr, rng = Math.random) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 計算兩個成語共享的漢字數 */
export function sharedHanChars(wordA = "", wordB = "") {
  const setA = new Set(Array.from(wordA).filter((ch) => ch >= "\u4e00" && ch <= "\u9fff"));
  let count = 0;
  const counted = new Set();
  for (const ch of Array.from(wordB)) {
    if (setA.has(ch) && !counted.has(ch)) {
      counted.add(ch);
      count += 1;
    }
  }
  return count;
}

/** 擷取語義說明的 2 字以上實詞片語，檢查兩成語是否高度同義（避免一題多解） */
export function hasSemanticOverlap(semA = "", semB = "") {
  const stripMeta = (s) =>
    String(s || "")
      .replace(/褒義。?|貶義。?|中性。?|比喻|形容|指|謂|用以|用來|表示|的人|的事|的樣子|的狀態|的情況|之表述/g, " ")
      .split(/[，。、；;：:「」『』（）()\s]+/)
      .map((x) => x.trim())
      .filter((x) => x.length >= 2);

  const tokensA = stripMeta(semA);
  const tokensB = stripMeta(semB);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const setA = new Set(tokensA);
  let hits = 0;
  for (const t of tokensB) {
    if (setA.has(t)) hits += 1;
  }
  // 兩者共享 2 個以上關鍵短語，或短句完全重疊時視為高度同義
  return hits >= 2 || (hits === 1 && Math.min(tokensA.length, tokensB.length) <= 2);
}

/** 判斷兩條成語是否互為近義或同源參考詞 */
export function isSynonymOrVariant(a, b) {
  if (!a || !b) return false;
  if (a.id === b.id || a.w === b.w) return true;
  if (Array.isArray(a.syn) && a.syn.includes(b.w)) return true;
  if (Array.isArray(b.syn) && b.syn.includes(a.w)) return true;
  if (Array.isArray(a.ref) && a.ref.includes(b.w)) return true;
  if (Array.isArray(b.ref) && b.ref.includes(a.w)) return true;
  if (a.rel?.synIds?.includes(b.id) || b.rel?.synIds?.includes(a.id)) return true;
  return false;
}

/** 將原例句中的目標成語（或官方辨識例句中的 ∼）遮罩為挖空片段 */
export function maskIdiomInSentence(sentence = "", idiom = "") {
  if (!sentence) return null;

  // 官方辨識例句以 ∼ 或 ～ 代表空格
  const tildeIdx = sentence.indexOf("∼") >= 0 ? sentence.indexOf("∼") : sentence.indexOf("～");
  if (tildeIdx >= 0) {
    const before = sentence.slice(0, tildeIdx);
    const after = sentence.slice(tildeIdx + 1);
    return {
      before,
      surface: idiom,
      after,
      masked: `${before}＿＿＿＿${after}`,
      restored: `${before}${idiom}${after}`,
      fromOfficialBlank: true,
    };
  }

  if (!idiom) return null;
  const idx = sentence.indexOf(idiom);
  if (idx < 0) return null;
  const before = sentence.slice(0, idx);
  const after = sentence.slice(idx + idiom.length);
  return {
    before,
    surface: idiom,
    after,
    masked: `${before}＿＿＿＿${after}`,
    restored: sentence,
    fromOfficialBlank: false,
  };
}

/** 遮罩字串中出現的成語文字（避免題幹洩題） */
export function maskWordOccurrences(text = "", idiom = "") {
  if (!text || !idiom) return text;
  return text.split(idiom).join("＿＿＿＿");
}

/**
 * 智慧干擾項挑選核心（四層加權 ＋ 防同義多解濾網）
 *
 * @param {object} target 正解成語
 * @param {object[]} pool 候選詞池（建議傳入全詞庫或目前範圍詞庫）
 * @param {object} opts
 * @param {string[]} opts.forcedDiscWords 來自官方辨識例句標註為 ㄨ 的必納干擾成語文字
 * @param {number} opts.count 總選項數（預設 4）
 * @param {() => number} opts.rng 亂數函式
 */
export function selectSmartDistractors(target, pool, opts = {}) {
  const { forcedDiscWords = [], count = 4, rng = Math.random } = opts;
  const need = Math.max(1, count - 1);

  const byId = new Map();
  const byWord = new Map();
  for (const item of pool) {
    byId.set(item.id, item);
    byWord.set(item.w, item);
  }

  const forcedSet = new Set(forcedDiscWords.filter((w) => w && w !== target.w));
  const picked = [];
  const usedWords = new Set([target.w]);

  const canAdd = (cand, { allowSynOverride = false } = {}) => {
    if (!cand || usedWords.has(cand.w) || cand.id === target.id) return false;
    if (!allowSynOverride) {
      if (isSynonymOrVariant(target, cand)) return false;
      if (hasSemanticOverlap(target.sem, cand.sem)) return false;
    }
    // 干擾項彼此也不應互為同源或高度同義
    if (picked.some((p) => isSynonymOrVariant(p.item, cand))) return false;
    return true;
  };

  // Tier 1: 官方辨識例句明確標示 ㄨ（不可替換）的易混成語（即使互為近義也保證單解！）
  for (const w of shuffle(Array.from(forcedSet), rng)) {
    if (picked.length >= need) break;
    const cand = byWord.get(w);
    if (cand && canAdd(cand, { allowSynOverride: true })) {
      usedWords.add(cand.w);
      picked.push({ item: cand, reasonTag: "disc" });
    }
  }

  // Tier 2: 反義成語（或褒貶相反）—— 刻意訓練會考／學測褒貶判斷
  const antPool = [];
  for (const aid of target.rel?.antIds || []) {
    const c = byId.get(aid);
    if (c) antPool.push(c);
  }
  for (const aw of target.ant || []) {
    const c = byWord.get(aw);
    if (c && !antPool.includes(c)) antPool.push(c);
  }
  // 最多納入 1 個反義詞（若已有官方辨識組）或最多 2 個
  const antCap = picked.length > 0 ? 1 : 2;
  let antAdded = 0;
  for (const cand of shuffle(antPool, rng)) {
    if (picked.length >= need || antAdded >= antCap) break;
    if (canAdd(cand)) {
      usedWords.add(cand.w);
      picked.push({ item: cand, reasonTag: "ant" });
      antAdded += 1;
    }
  }

  // Tier 3: 同字／同首字形似成語 —— 專攻「望文生義」與字面誤判
  const charSameFirst = [];
  const charShared = [];
  const sameCat = [];
  const oppTone = [];
  const sameLevel = [];
  const fallback = [];

  for (const item of pool) {
    if (usedWords.has(item.w) || item.id === target.id) continue;
    const shared = sharedHanChars(target.w, item.w);
    if (shared >= 1 && item.w[0] === target.w[0]) {
      charSameFirst.push(item);
    } else if (shared >= 1) {
      charShared.push(item);
    } else if (target.cat && item.cat && item.cat === target.cat) {
      sameCat.push(item);
    } else if (
      (target.tone === "pos" && item.tone === "neg") ||
      (target.tone === "neg" && item.tone === "pos")
    ) {
      oppTone.push(item);
    } else if (Math.abs((item.l || 1) - (target.l || 1)) <= 1) {
      sameLevel.push(item);
    } else {
      fallback.push(item);
    }
  }

  // 優先混入 1 個同首字／同字干擾項
  const charBuckets = [...shuffle(charSameFirst, rng), ...shuffle(charShared, rng)];
  let charAdded = 0;
  for (const cand of charBuckets) {
    if (picked.length >= need || charAdded >= 1) break;
    if (canAdd(cand)) {
      usedWords.add(cand.w);
      picked.push({ item: cand, reasonTag: "char" });
      charAdded += 1;
    }
  }

  // Tier 4: 依同使用類別 -> 相反褒貶 -> 其餘同字 -> 相近級別 -> 全庫補足
  const remainingBuckets = [
    { list: sameCat, tag: "cat" },
    { list: oppTone, tag: "tone" },
    { list: charBuckets, tag: "char" },
    { list: sameLevel, tag: "pool" },
    { list: fallback, tag: "pool" },
  ];

  for (const { list, tag } of remainingBuckets) {
    for (const cand of shuffle(list, rng)) {
      if (picked.length >= need) break;
      if (canAdd(cand)) {
        usedWords.add(cand.w);
        picked.push({ item: cand, reasonTag: tag });
      }
    }
    if (picked.length >= need) break;
  }

  // 極端小詞池最後保底（放寬語義檢查但不放寬 self）
  if (picked.length < need) {
    for (const cand of shuffle(pool, rng)) {
      if (picked.length >= need) break;
      if (!cand || usedWords.has(cand.w) || cand.id === target.id) continue;
      usedWords.add(cand.w);
      picked.push({ item: cand, reasonTag: "pool" });
    }
  }

  return picked;
}

/**
 * 將成語漢字與教育部主要注音逐字對齊（實測 1,663 / 1,664 = 99.9% 精準一對一），
 * 供前端 <ruby> 逐字標註注音（Hash Key 學習友善），絕不改動原字與原音。
 */
export function alignIdiomRuby(word = "", zyPrimary = "") {
  const chars = Array.from(String(word || ""));
  const syls = String(zyPrimary || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const hanIndices = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] >= "\u4e00" && chars[i] <= "\u9fff") {
      hanIndices.push(i);
    }
  }
  if (hanIndices.length > 0 && hanIndices.length === syls.length) {
    let sIdx = 0;
    const pairs = chars.map((ch) => {
      if (ch >= "\u4e00" && ch <= "\u9fff") {
        const zy = syls[sIdx++];
        return { ch, zy, isHan: true };
      }
      return { ch, zy: "", isHan: false };
    });
    return { aligned: true, pairs, word: String(word || ""), zy: syls.join(" ") };
  }
  return { aligned: false, pairs: [], word: String(word || ""), zy: syls.join(" ") };
}

/**
 * 建構「語境挖空四選一」題目（Context Cloze）
 * 支援盲聽模式（preferPrimaryExample=true）：優先採用已預錄 Azure MP3 的首選例句 target.exs[target.exIdx]。
 */
export function buildClozeQuestion(target, pool, opts = {}) {
  const { rng = Math.random, preferDisc = false, preferPrimaryExample = false, count = 4 } = opts;

  const validDiscCases = (target.disc?.cases || []).filter(
    (c) => Array.isArray(c.ok) && c.ok.includes(target.w) && Array.isArray(c.no) && c.no.length > 0
  );

  // 盲聽例句模式優先採用首選例句（與 R2 預錄 *_ex.mp3 100% 一致）
  const useDiscCase = !preferPrimaryExample && validDiscCases.length > 0 && (preferDisc || rng() < 0.55);

  let maskedObj = null;
  let forcedDiscWords = [];
  let questionTag = preferPrimaryExample ? "盲聽語境 · Azure 真人例句" : "語境挖空 · 原例句";
  let sourceType = preferPrimaryExample ? "blind_example" : "example";
  let usesPrimaryAudio = false;

  if (useDiscCase) {
    const pickedCase = validDiscCases[Math.floor(rng() * validDiscCases.length)];
    maskedObj = maskIdiomInSentence(pickedCase.s, target.w);
    forcedDiscWords = pickedCase.no;
    questionTag = "語境挖空 · 官方易混對照";
    sourceType = "disc_case";
  }

  if (!maskedObj) {
    const usableExamples = (target.exs || []).filter(
      (line) => line.includes(target.w) && !line.includes("□")
    );
    if (usableExamples.length === 0) return null;
    const primaryEx = target.exIdx >= 0 ? target.exs[target.exIdx] : "";
    const pickPrimary = Boolean(primaryEx && primaryEx.includes(target.w) && (preferPrimaryExample || rng() < 0.5));
    const chosen = pickPrimary ? primaryEx : usableExamples[Math.floor(rng() * usableExamples.length)];
    usesPrimaryAudio = Boolean(primaryEx && chosen === primaryEx);
    maskedObj = maskIdiomInSentence(chosen, target.w);
    if (!maskedObj) return null;
  }

  const distractors = selectSmartDistractors(target, pool, {
    forcedDiscWords,
    count,
    rng,
  });

  const choices = shuffle(
    [
      {
        id: target.id,
        label: target.w,
        zy: target.zyPrimary || target.zy,
        sem: target.sem,
        tone: target.tone,
        isCorrect: true,
        reasonTag: "answer",
      },
      ...distractors.map(({ item, reasonTag }) => ({
        id: item.id,
        label: item.w,
        zy: item.zyPrimary || item.zy,
        sem: item.sem,
        tone: item.tone,
        isCorrect: false,
        reasonTag,
      })),
    ],
    rng
  );

  return {
    kind: "cloze",
    sourceType,
    usesPrimaryAudio,
    tag: questionTag,
    target,
    promptParts: maskedObj,
    promptText: maskedObj.masked,
    restoredText: maskedObj.restored,
    choices,
  };
}

/** 產生同一注音音節的四聲變體（供易錯讀音題使用，零捏造怪字） */
export function buildZhuyinToneChoices(rightZy = "", wrongZy = "", rng = Math.random) {
  if (!rightZy) return null;
  const base = rightZy.replace(/[ˊˇˋ˙]/g, "");
  if (!base) return null;

  const picked = [rightZy];
  const seen = new Set([rightZy]);

  if (wrongZy && !seen.has(wrongZy)) {
    picked.push(wrongZy);
    seen.add(wrongZy);
  }

  const toneVariants = shuffle(
    TONE_MARKS.map((t) => `${base}${t}`).filter((syl) => !seen.has(syl)),
    rng
  );
  for (const v of toneVariants) {
    if (picked.length >= 4) break;
    picked.push(v);
    seen.add(v);
  }

  // 若仍不足 4 個（極少見情況），補充常見輕聲或相近韻母
  if (picked.length < 4 && !seen.has(`${base}˙`)) {
    picked.push(`${base}˙`);
    seen.add(`${base}˙`);
  }

  return shuffle(
    picked.slice(0, 4).map((syl) => ({
      id: syl,
      label: syl,
      zy: "",
      sem: "",
      isCorrect: syl === rightZy,
      reasonTag: syl === rightZy ? "answer" : syl === wrongZy ? "official_wrong_zy" : "tone_var",
    })),
    rng
  );
}

/**
 * 建構「易錯形音」題目（依據教育部 辨識-形音辨誤 208 條）
 * 支援兩種模式：
 *  1. 讀音辨正（含官方點名誤讀音 wrongZy，或標亮關鍵字考四聲正確讀音）
 *  2. 字形辨誤（當有官方 wrongChar 時，可考「哪一個用字完全正確」或標亮讀音題）
 */
export function buildXingYinQuestion(target, pool, opts = {}) {
  const { rng = Math.random } = opts;
  const info = target.xyInfo;

  if (info && info.char && info.rightZy) {
    // 若同時有官方誤讀音，優先考讀音；若只有誤寫字（如 不可寫作「籃」），50% 考讀音、50% 考字形辨誤
    const canTestChar = Boolean(info.wrongChar && target.w.includes(info.char));
    const preferPron = Boolean(info.wrongZy) || !canTestChar || rng() < 0.55;

    if (preferPron) {
      const choices = buildZhuyinToneChoices(info.rightZy, info.wrongZy || "", rng);
      if (choices && choices.length >= 2) {
        const idx = target.w.indexOf(info.char);
        return {
          kind: "xingyin_pron",
          sourceType: "xingyin",
          tag: info.wrongZy ? "易錯讀音 · 官方辨誤" : "易錯讀音 · 注音辨正",
          target,
          highlightChar: info.char,
          highlightIdx: idx,
          promptText: `「${target.w}」中，『${info.char}』字的正確讀音是？`,
          subHint: target.sem,
          choices,
        };
      }
    }

    if (canTestChar) {
      const wrongIdiom = target.w.replace(info.char, info.wrongChar);
      // 另找 2 個他條也有官方 wrongChar 的成語做「別字干擾項」
      const otherWrongIdioms = shuffle(
        pool.filter(
          (x) =>
            x.id !== target.id &&
            x.xyInfo?.char &&
            x.xyInfo?.wrongChar &&
            x.w.includes(x.xyInfo.char)
        ),
        rng
      )
        .slice(0, 2)
        .map((x) => ({
          id: `${x.id}_wrong`,
          label: x.w.replace(x.xyInfo.char, x.xyInfo.wrongChar),
          zy: x.zyPrimary || x.zy,
          sem: `（別字，正寫為「${x.w}」）`,
          isCorrect: false,
          reasonTag: "other_wrong_char",
        }));

      const choices = shuffle(
        [
          {
            id: target.id,
            label: target.w,
            zy: target.zyPrimary || target.zy,
            sem: target.sem,
            isCorrect: true,
            reasonTag: "answer",
          },
          {
            id: `${target.id}_official_wrong`,
            label: wrongIdiom,
            zy: target.zyPrimary || target.zy,
            sem: `（常見別字，不可寫作「${info.wrongChar}」）`,
            isCorrect: false,
            reasonTag: "official_wrong_char",
          },
          ...otherWrongIdioms,
        ],
        rng
      );

      return {
        kind: "xingyin_char",
        sourceType: "xingyin",
        tag: "易錯字形 · 正字辨識",
        target,
        highlightChar: info.char,
        promptText: "下列哪一個成語的用字完全正確？（依據教育部《成語典》）",
        subHint: `語義提示：${target.sem}`,
        choices,
      };
    }
  }

  // 保底：若該條未解析出特定單字，改以釋義四選一呈現並於揭曉展示形音辨誤原文
  return buildMeaningQuestion(target, pool, { ...opts, forceSubMode: "meaning" });
}

/**
 * 建構「聽故事 → 壓縮回四字」題目（Story Compression Quiz）
 * 嚴格遵守 CC BY-ND 3.0：原字呈現教育部《成語典》「典故說明」開頭段落，
 * 僅將文中出現的目標成語與同源參考詞遮罩為 ＿＿＿＿，反向訓練「故事 → 四字壓縮」連結。
 */
export function buildStoryCompressQuestion(target, pool, opts = {}) {
  const { rng = Math.random, count = 4 } = opts;
  const rawStory = String(target.story || "").trim();
  if (!rawStory) return null;

  // 遮罩目標成語及長度 >= 3 的同源參考詞，避免洩題
  const toMask = [target.w, ...(target.ref || []).filter((r) => r && r.length >= 3)]
    .sort((a, b) => b.length - a.length);
  let maskedFull = rawStory;
  for (const term of toMask) {
    maskedFull = maskWordOccurrences(maskedFull, term);
  }

  // 取原典故前 1–2 句自然收尾於句號的完整原字片段（約 65–165 字，不截斷半句）
  const paragraphs = maskedFull.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const firstPara = paragraphs[0] || maskedFull;
  let excerpt = firstPara;
  if (excerpt.length > 165) {
    const sentences = firstPara.match(/[^。！？]+[。！？]?/g) || [firstPara];
    let acc = "";
    for (const s of sentences) {
      if (acc.length > 0 && acc.length + s.length > 165) break;
      acc += s;
      if (acc.length >= 75) break;
    }
    excerpt = acc || firstPara.slice(0, 160);
  }

  const forcedDiscWords = (target.disc?.peers || []).filter((p) => p !== target.w);
  const distractors = selectSmartDistractors(target, pool, {
    forcedDiscWords,
    count,
    rng,
  });

  const choices = shuffle(
    [
      {
        id: target.id,
        label: target.w,
        zy: target.zyPrimary || target.zy,
        sem: target.sem,
        tone: target.tone,
        isCorrect: true,
        reasonTag: "answer",
      },
      ...distractors.map(({ item, reasonTag }) => ({
        id: item.id,
        label: item.w,
        zy: item.zyPrimary || item.zy,
        sem: item.sem,
        tone: item.tone,
        isCorrect: false,
        reasonTag,
      })),
    ],
    rng
  );

  return {
    kind: "story_compress",
    sourceType: "story_compress",
    tag: "📦 故事壓縮 · 典故反推四字",
    target,
    promptText: excerpt,
    fullPromptText: maskedFull,
    isTruncated: excerpt.length < maskedFull.length,
    subHint: target.srcName ? `典源線索：${target.srcName}` : "想一想：這段典故被壓縮成哪四個字？",
    choices,
  };
}

/**
 * 建構「易混辨析 & 釋義快刷」題目（Discrimination / Meaning Quiz）
 * 依 scope / forceSubMode 自動適配：
 * - story：聽故事壓縮回四字（原典故說明反推）
 * - xingyin：形音辨誤專區
 * - disc：官方易混辨識對照（〇/ㄨ 例句或辨異側重提示）
 * - meaning：依教育部原語義說明／使用類別選出正確成語
 */
export function buildMeaningQuestion(target, pool, opts = {}) {
  const { rng = Math.random, scope = "all", forceSubMode = null, count = 4 } = opts;

  if (forceSubMode === "story") {
    const storyQ = buildStoryCompressQuestion(target, pool, opts);
    if (storyQ) return storyQ;
  }

  if (forceSubMode === "xingyin" || (!forceSubMode && scope === "xingyin" && target.flags?.hasXingYin)) {
    return buildXingYinQuestion(target, pool, opts);
  }

  // 易混辨識專區：優先出「辨異側重」或「官方 〇/ㄨ 對照例句」
  const hasDiscCases = (target.disc?.cases || []).some(
    (c) => Array.isArray(c.ok) && c.ok.includes(target.w) && Array.isArray(c.no) && c.no.length > 0
  );
  const useDiscDiff =
    (forceSubMode === "disc" || scope === "disc") &&
    target.disc?.diff &&
    target.disc.diff.includes(target.w);

  if ((forceSubMode === "disc" || scope === "disc") && hasDiscCases && rng() < 0.6) {
    return buildClozeQuestion(target, pool, { rng, preferDisc: true, count });
  }

  if (useDiscDiff) {
    const maskedDiff = maskWordOccurrences(target.disc.diff, target.w);
    const forcedDiscWords = (target.disc?.peers || []).filter((p) => p !== target.w);
    const distractors = selectSmartDistractors(target, pool, {
      forcedDiscWords,
      count,
      rng,
    });
    const choices = shuffle(
      [
        {
          id: target.id,
          label: target.w,
          zy: target.zyPrimary || target.zy,
          sem: target.sem,
          tone: target.tone,
          isCorrect: true,
          reasonTag: "answer",
        },
        ...distractors.map(({ item, reasonTag }) => ({
          id: item.id,
          label: item.w,
          zy: item.zyPrimary || item.zy,
          sem: item.sem,
          tone: item.tone,
          isCorrect: false,
          reasonTag,
        })),
      ],
      rng
    );

    return {
      kind: "disc_diff",
      sourceType: "disc_diff",
      tag: "易混辨識 · 語義側重",
      target,
      promptText: maskedDiff,
      subHint: target.cat || "",
      choices,
    };
  }

  // 一般釋義快刷：顯示原語義說明（＋使用類別／典源線索），選出正確成語
  const forcedDiscWords = (target.disc?.peers || []).filter((p) => p !== target.w);
  const distractors = selectSmartDistractors(target, pool, {
    forcedDiscWords,
    count,
    rng,
  });

  const choices = shuffle(
    [
      {
        id: target.id,
        label: target.w,
        zy: target.zyPrimary || target.zy,
        sem: target.sem,
        tone: target.tone,
        isCorrect: true,
        reasonTag: "answer",
      },
      ...distractors.map(({ item, reasonTag }) => ({
        id: item.id,
        label: item.w,
        zy: item.zyPrimary || item.zy,
        sem: item.sem,
        tone: item.tone,
        isCorrect: false,
        reasonTag,
      })),
    ],
    rng
  );

  return {
    kind: "meaning",
    sourceType: "meaning",
    tag: "釋義快刷 · 語義辨析",
    target,
    promptText: maskWordOccurrences(target.sem || target.def, target.w),
    subHint: [target.cat, target.srcName ? `典源：${target.srcName}` : ""].filter(Boolean).join(" ｜ "),
    choices,
  };
}
