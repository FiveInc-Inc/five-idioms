/**
 * 五分典 FiveIdioms — 六級成語詞庫與 3,825 條非主條別名快取載入層
 */

export class DataStore {
  constructor() {
    this.meta = null;
    this.levels = new Map(); // level(1..6) -> IdiomItem[]
    this.byId = new Map();
    this.byWord = new Map();
    this.aliases = null; // AliasItem[] | null
  }

  async loadMeta() {
    if (this.meta) return this.meta;
    const res = await fetch("data/meta.json");
    if (!res.ok) throw new Error(`無法載入詞庫總覽 (${res.status})`);
    this.meta = await res.json();
    return this.meta;
  }

  async loadLevel(level) {
    const lvl = Number(level);
    if (this.levels.has(lvl)) return this.levels.get(lvl);
    const res = await fetch(`data/level-${lvl}.json`);
    if (!res.ok) throw new Error(`無法載入 Level ${lvl} 成語詞庫 (${res.status})`);
    const items = await res.json();
    this.levels.set(lvl, items);
    for (const item of items) {
      this.byId.set(item.id, item);
      this.byWord.set(item.w, item);
    }
    return items;
  }

  async loadLevels(levelList) {
    const chunks = await Promise.all(levelList.map((l) => this.loadLevel(l)));
    return chunks.flat();
  }

  async loadAll() {
    return this.loadLevels([1, 2, 3, 4, 5, 6]);
  }

  async loadAliases() {
    if (this.aliases) return this.aliases;
    const res = await fetch("data/aliases.json");
    if (!res.ok) return [];
    this.aliases = await res.json();
    return this.aliases;
  }

  /** 若 6 級皆已載入快取，同步回傳全部主條成語（保留 Safari 手勢同步朗讀） */
  getAllCached() {
    if (this.levels.size < 6) return null;
    const out = [];
    for (let lvl = 1; lvl <= 6; lvl++) {
      const chunk = this.levels.get(lvl);
      if (!chunk) return null;
      out.push(...chunk);
    }
    return out;
  }

  /** 依學習範圍代碼載入對應成語清單 */
  async loadScope(scope) {
    if (scope === "jh") return this.loadLevels([1, 2]);
    if (scope === "sh-core") return this.loadLevels([1, 2, 3, 4]);
    if (scope === "sh-adv") return this.loadLevels([3, 4, 5, 6]);
    if (scope === "all" || scope === "mistakes" || scope === "disc" || scope === "xingyin") {
      return this.loadAll();
    }
    const lvl = Number(scope);
    if (lvl >= 1 && lvl <= 6) {
      return this.loadLevel(lvl);
    }
    return this.loadLevels([1, 2, 3, 4]);
  }

  getById(id) {
    return this.byId.get(id) || null;
  }

  getByWord(word) {
    return this.byWord.get(word) || null;
  }
}
