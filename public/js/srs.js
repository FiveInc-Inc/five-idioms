/**
 * 五分典 FiveIdioms — 間隔重複演算法（改進版 SM-2）與錯題本排程
 * 純函式模組：瀏覽器與 Node 單元測試共用，零外部依賴。
 *
 * 評分等級 (quality):
 *   1 = 答錯（立刻打回重練，自動加入錯題本，10 分鐘後到期）
 *   3 = 猶豫答對（短間隔複習）
 *   4 = 正常答對（標準遺忘曲線推進）
 *   5 = 秒殺答對（加速拉長間隔）
 *
 * 錯題本機制：
 *   答錯自動標記 mistake = true；連續答對 2 次（streakCorrect >= 2）自動移出錯題本。
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export function createInitialCard(now = Date.now()) {
  return {
    reps: 0,
    intervalDays: 0,
    ease: 2.5,
    dueAt: now,
    lastReviewedAt: 0,
    lapses: 0,
    streakCorrect: 0,
    mistake: false,
  };
}

/**
 * 依據本次作答表現更新成語記憶卡片。
 * @param {object | undefined} prev 現有卡片（若無代表新成語）
 * @param {1 | 3 | 4 | 5} quality 評分
 * @param {number} now 毫秒時間戳
 */
export function reviewCard(prev, quality, now = Date.now()) {
  const card = { ...createInitialCard(now), ...(prev || {}) };
  const q = Math.max(1, Math.min(5, Math.round(quality)));

  let { reps, intervalDays, ease, lapses, streakCorrect, mistake } = card;

  if (q < 3) {
    reps = 0;
    intervalDays = 0;
    lapses += 1;
    streakCorrect = 0;
    mistake = true;
    ease = Math.max(1.3, +(ease - 0.2).toFixed(2));
    return {
      reps,
      intervalDays,
      ease,
      dueAt: now + 10 * 60 * 1000,
      lastReviewedAt: now,
      lapses,
      streakCorrect,
      mistake,
    };
  }

  if (reps === 0) {
    intervalDays = q === 5 ? 3 : 1;
  } else if (reps === 1) {
    intervalDays = q === 5 ? 6 : q === 4 ? 4 : 2;
  } else {
    const mult = q === 3 ? 0.85 : q === 5 ? 1.25 : 1.0;
    intervalDays = Math.max(1, Math.round(intervalDays * ease * mult));
  }

  reps += 1;
  streakCorrect += 1;
  // 連續答對 2 次自動移出錯題本
  if (mistake && streakCorrect >= 2) {
    mistake = false;
  }

  ease = +(ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2);
  if (ease < 1.3) ease = 1.3;
  if (ease > 3.0) ease = 3.0;

  return {
    reps,
    intervalDays,
    ease,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    lapses,
    streakCorrect,
    mistake,
  };
}

/** 判斷成語目前熟練度狀態 */
export function getMasteryState(card) {
  if (!card || card.lastReviewedAt === 0) return "new";
  if (card.mistake) return "mistake";
  if (card.intervalDays >= 14 && card.reps >= 3) return "mastered";
  return "learning";
}

/** 判斷卡片是否已到期需要複習 */
export function isDue(card, now = Date.now()) {
  if (!card || card.lastReviewedAt === 0) return false;
  return card.dueAt <= now;
}

/** 洗牌（支援傳入確定性 rng 供單元測試用） */
function shuffled(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 依今日配額組出練習佇列：
 * 優先順序：1. 錯題到期 -> 2. 一般到期複習 -> 3. 新成語（上限 dailyNewLimit）
 * 預設 randomize=true：各優先層級內隨機抽取，且最終出題順序也隨機打亂；
 * 設為 false 時維持固定順序（依到期時間／詞庫順序），供測試或除錯使用。
 */
export function buildSessionQueue(idioms, progressMap, options = {}) {
  const {
    now = Date.now(),
    sessionSize = 15,
    dailyNewLimit = 10,
    onlyMistakes = false,
    onlyDue = false,
    onlyDisc = false,
    onlyXingYin = false,
    requireCloze = false,
    randomize = true,
    rng = Math.random,
  } = options;

  let pool = idioms;
  if (requireCloze) {
    pool = pool.filter((item) => item.flags?.hasCloze || item.flags?.hasDiscCases);
  }
  if (onlyDisc) {
    pool = pool.filter((item) => item.flags?.hasDisc);
  }
  if (onlyXingYin) {
    pool = pool.filter((item) => item.flags?.hasXingYin);
  }

  const mistakesDue = [];
  const mistakesOther = [];
  const dueCards = [];
  const newItems = [];
  const fallbackItems = [];

  for (const item of pool) {
    const card = progressMap[item.id];
    if (!card || card.lastReviewedAt === 0) {
      newItems.push(item);
    } else if (card.mistake) {
      if (card.dueAt <= now) mistakesDue.push({ item, due: card.dueAt });
      else mistakesOther.push({ item, due: card.dueAt });
    } else if (card.dueAt <= now) {
      dueCards.push({ item, due: card.dueAt });
    } else {
      fallbackItems.push({ item, due: card.dueAt });
    }
  }

  let tierMistakesDue;
  let tierMistakesOther;
  let tierDue;
  let tierNew;
  let tierFallback;
  if (randomize) {
    tierMistakesDue = shuffled(mistakesDue, rng).map((x) => x.item);
    tierMistakesOther = shuffled(mistakesOther, rng).map((x) => x.item);
    tierDue = shuffled(dueCards, rng).map((x) => x.item);
    tierNew = shuffled(newItems, rng);
    tierFallback = shuffled(fallbackItems, rng).map((x) => x.item);
  } else {
    const byDue = (a, b) => a.due - b.due;
    tierMistakesDue = mistakesDue.sort(byDue).map((x) => x.item);
    tierMistakesOther = mistakesOther.sort(byDue).map((x) => x.item);
    tierDue = dueCards.sort(byDue).map((x) => x.item);
    tierNew = newItems;
    tierFallback = fallbackItems.sort(byDue).map((x) => x.item);
  }
  const finalize = (list) => (randomize ? shuffled(list, rng) : list);

  if (onlyMistakes) {
    return finalize([...tierMistakesDue, ...tierMistakesOther].slice(0, sessionSize));
  }

  if (onlyDue) {
    return finalize([...tierMistakesDue, ...tierDue].slice(0, sessionSize));
  }

  const queue = [];
  for (const item of tierMistakesDue) {
    if (queue.length >= sessionSize) break;
    queue.push(item);
  }
  for (const item of tierDue) {
    if (queue.length >= sessionSize) break;
    queue.push(item);
  }
  let addedNew = 0;
  for (const item of tierNew) {
    if (queue.length >= sessionSize || addedNew >= dailyNewLimit) break;
    queue.push(item);
    addedNew += 1;
  }
  for (const item of tierMistakesOther) {
    if (queue.length >= sessionSize) break;
    queue.push(item);
  }
  for (const item of tierNew.slice(addedNew)) {
    if (queue.length >= sessionSize) break;
    queue.push(item);
  }
  for (const item of tierFallback) {
    if (queue.length >= sessionSize) break;
    queue.push(item);
  }

  return finalize(queue);
}

/** 計算指定詞庫的整體統計 */
export function computeStats(idioms, progressMap, now = Date.now()) {
  let mastered = 0;
  let learning = 0;
  let mistakes = 0;
  let due = 0;
  let unseen = 0;

  for (const item of idioms) {
    const card = progressMap[item.id];
    const st = getMasteryState(card);
    if (st === "new") unseen += 1;
    else if (st === "mastered") mastered += 1;
    else if (st === "mistake") mistakes += 1;
    else learning += 1;

    if (isDue(card, now)) due += 1;
  }

  return {
    total: idioms.length,
    mastered,
    learning,
    mistakes,
    due,
    unseen,
    studied: idioms.length - unseen,
  };
}
