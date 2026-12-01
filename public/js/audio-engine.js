/**
 * 五分典 FiveIdioms — 雙引擎台灣中文語音播放層（含 Safari / iOS 相容修復與破音字校正）
 *
 * 優先順序：
 *   1. 若存在 R2 預錄神經語音（public/audio/manifest.json 標記可用級別）：
 *      優先播放 MP3（支援 zh-TW-HsiaoChenNeural 女聲 / zh-TW-YunJheNeural 男聲、
 *      本機 Cache Storage 持久化與 LRU Blob 預載）。
 *   2. 否則無縫切換至瀏覽器內建 zh-TW Web Speech API（離線即用、零版權風險）。
 *
 * 破音字朗讀校正：
 *   畫面文字 100% 原字保留教育部《成語典》（遵守 CC BY-ND 3.0 臺灣）；
 *   僅於送入 TTS 語音引擎之朗讀輸入層，對常見易誤讀之文言破音字做同音字導讀，
 *   兼顧神經語音自然三聲連讀變調與教育部審定讀音準確性。
 */

export const TTS_PRONUNCIATION_FIXES = Object.freeze({
  // 例句與語境常見破音詞（如「降」讀 ㄒㄧㄤˊ）
  未戰而降: "未戰而詳",
  不戰而降: "不戰而詳",
  降服: "詳服",
  降伏: "詳伏",
  剛直不阿: "剛直不婀",
  // 教育部《成語典》主條審定讀音校正
  一暴十寒: "一曝十寒",
  大腹便便: "大腹駢駢",
  圖窮匕見: "圖窮匕現",
  瑕瑜互見: "瑕瑜互現",
  捉襟見肘: "捉襟現肘",
  虛與委蛇: "虛與威儀",
  不省人事: "不醒人事",
  發人深省: "發人深醒",
  曲高和寡: "曲高賀寡",
  隨聲附和: "隨聲附賀",
  如法炮製: "如法袍製",
  力能扛鼎: "力能剛鼎",
  自怨自艾: "自怨自意",
  心廣體胖: "心廣體盤",
  否極泰來: "痞極泰來",
  少不更事: "少不耕事",
  數見不鮮: "碩見不顯",
  寡廉鮮恥: "寡廉顯恥",
  拾級而上: "社級而上",
  乳臭未乾: "乳秀未乾",
  鬼哭神號: "鬼哭神豪",
  長歌當哭: "長歌盪哭",
  安步當車: "安步當居",
  身無長物: "身無丈物",
  天衣無縫: "天衣無鳳",
  妄自菲薄: "妄自匪博",
  葉公好龍: "社公耗龍",
  聲名狼藉: "聲名狼籍",
  杯盤狼藉: "杯盤狼籍",
  曾參殺人: "曾申殺人",
  郢書燕說: "郢書煙說",
  削足適履: "穴足適履",
  間不容髮: "建不容法",
  載歌載舞: "再歌再舞",
  量體裁衣: "亮體裁衣",
  強詞奪理: "搶詞奪理",
  牽強附會: "牽搶附會",
  參差不齊: "稱雌不齊",
  阿諛奉承: "婀魚奉承",
  差強人意: "插強人意",
  屏氣凝神: "餅氣凝神",
  重蹈覆轍: "蟲蹈覆轍",
});

/** 僅用於送入 TTS 語音合成引擎的破音字導讀轉換（絕不修改畫面顯示文字） */
export function applyTtsPronunciationFixes(text = "") {
  let out = String(text || "");
  if (!out) return out;
  for (const [orig, spoken] of Object.entries(TTS_PRONUNCIATION_FIXES)) {
    if (orig !== spoken && out.includes(orig)) {
      out = out.split(orig).join(spoken);
    }
  }
  return out;
}

function detectSafari() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS|OPR|Android/i.test(ua);
}

function detectIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

export class AudioEngine {
  constructor() {
    this.voice = "hsiaochen"; // 'hsiaochen' (台灣女聲) | 'yunjhe' (台灣男聲)
    this.rate = 0.95;
    this.voices = [];
    this.audioManifest = { available: {}, baseUrl: "" };
    this.activeAudio = null;
    this._activeUtterance = null;
    this._unlocked = false;
    this._safeDefaultVoiceMode = false;
    this._blobCache = new Map();
    this._activeStallTimer = null;
    this.isSafari = detectSafari();
    this.isIOS = detectIOS();
    this.speakSeq = 0;
    this.onStateChange = null;
    this.onManifestLoaded = null;

    this._initVoices();
    this._loadManifest();
  }

  _initVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refresh = () => {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    };
    refresh();
    window.speechSynthesis.addEventListener?.("voiceschanged", refresh);
    if (this.isSafari) {
      setTimeout(refresh, 300);
      setTimeout(refresh, 1200);
    }
  }

  async _loadManifest() {
    try {
      const res = await fetch("audio/manifest.json");
      if (res.ok) {
        const data = await res.json();
        this.audioManifest = { available: {}, baseUrl: "", ...data };
        this.onManifestLoaded?.(this.audioManifest);
      }
    } catch {
      // 尚未上傳預錄音檔屬正常狀態，預設使用 zh-TW Web Speech API
    }
  }

  _audioUrl(relPath) {
    const base = (this.audioManifest?.baseUrl || "").replace(/\/+$/, "");
    return base ? `${base}/${relPath}` : `audio/${relPath}`;
  }

  async _fetchAudioBlobWithDiskCache(url) {
    const AUDIO_CACHE = "fiveidioms-audio-v1";
    let diskCache = null;

    if (typeof caches !== "undefined" && typeof caches.open === "function") {
      try {
        diskCache = await caches.open(AUDIO_CACHE);
        const hit = await diskCache.match(url);
        if (hit && hit.ok) return await hit.blob();
      } catch {
        diskCache = null;
      }
    }

    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    if (diskCache && typeof res.clone === "function") {
      try {
        await diskCache.put(url, res.clone());
        if (typeof diskCache.keys === "function") {
          const keys = await diskCache.keys();
          if (keys.length > 600) {
            const excess = keys.slice(0, keys.length - 550);
            await Promise.all(excess.map((k) => diskCache.delete(k)));
          }
        }
      } catch {
        // ignore quota errors
      }
    }
    return await res.blob();
  }

  prefetchUrl(url) {
    if (typeof fetch !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      return Promise.resolve(url);
    }
    const hit = this._blobCache.get(url);
    if (hit) {
      this._blobCache.delete(url);
      this._blobCache.set(url, hit);
      return hit.blobUrl ? Promise.resolve(hit.blobUrl) : hit.promise;
    }

    const entry = { blobUrl: null, promise: null };
    entry.promise = this._fetchAudioBlobWithDiskCache(url)
      .then((blob) => {
        const blobUrl = URL.createObjectURL(blob);
        entry.blobUrl = blobUrl;
        while (this._blobCache.size > 36) {
          const oldestKey = this._blobCache.keys().next().value;
          const oldest = this._blobCache.get(oldestKey);
          this._blobCache.delete(oldestKey);
          if (oldest?.blobUrl) {
            try {
              URL.revokeObjectURL(oldest.blobUrl);
            } catch {
              // ignore
            }
          }
        }
        return blobUrl;
      })
      .catch(() => {
        this._blobCache.delete(url);
        return url;
      });

    this._blobCache.set(url, entry);
    return entry.promise;
  }

  prefetchIdiom(item) {
    if (!item || !this.hasPrebuiltAudio(item.l)) return;
    this.prefetchUrl(this._audioUrl(`${this.voice}/${item.id}.mp3`));
    if (item.exIdx >= 0 && item.exs?.[item.exIdx]) {
      this.prefetchUrl(this._audioUrl(`${this.voice}/${item.id}_ex.mp3`));
    }
  }

  setConfig({ voice, rate }) {
    if (voice) this.voice = voice;
    if (typeof rate === "number") this.rate = rate;
  }

  isSupported() {
    return typeof window !== "undefined" && ("speechSynthesis" in window || typeof Audio !== "undefined");
  }

  unlock() {
    if (this._unlocked) return;
    this._unlocked = true;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.resume?.();
    } catch {
      // ignore
    }
  }

  hasPrebuiltAudio(level, voice = this.voice) {
    const list = this.audioManifest?.available?.[voice];
    return Array.isArray(list) && list.includes(level);
  }

  getEngineLabel(level) {
    const label = this.voice === "yunjhe" ? "男聲" : "女聲";
    if (this.hasPrebuiltAudio(level)) {
      return `自然語音 MP3 (${label})`;
    }
    return `系統台灣國語 (${label})`;
  }

  stop() {
    this.speakSeq += 1;
    clearTimeout(this._activeStallTimer);
    this._activeStallTimer = null;
    if (this.activeAudio) {
      try {
        this.activeAudio.onended = null;
        this.activeAudio.onerror = null;
        this.activeAudio.pause();
      } catch {
        // ignore
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
      } catch {
        // ignore
      }
    }
    this._activeUtterance = null;
    this.onStateChange?.(false);
  }

  _pickZhTwVoice() {
    if (!this.voices || this.voices.length === 0) return null;
    const twVoices = this.voices.filter((v) => /^zh[-_]TW/i.test(v.lang || ""));
    const pool = twVoices.length > 0 ? twVoices : this.voices.filter((v) => /^zh/i.test(v.lang || ""));
    if (pool.length === 0) return null;

    const preferFemale = this.voice !== "yunjhe";
    const nameMatchers = preferFemale
      ? [/HsiaoChen|Meijia|Mei-Jia|Google 國語|Yaoyao|Female/i]
      : [/YunJhe|Kangkang|Sin-ji|Male/i];

    for (const re of nameMatchers) {
      const hit = pool.find((v) => re.test(v.name || ""));
      if (hit) return hit;
    }
    const localHit = pool.find((v) => v.localService);
    return localHit || pool[0];
  }

  _playMp3(url, seq, playbackRate = this.rate) {
    return new Promise((resolve, reject) => {
      if (seq !== this.speakSeq || typeof Audio === "undefined") {
        resolve(false);
        return;
      }
      const audio = this.activeAudio || new Audio();
      this.activeAudio = audio;
      audio.preload = "auto";
      audio.src = url;
      audio.playbackRate = Math.max(0.6, Math.min(1.5, playbackRate));

      const cleanup = () => {
        audio.onended = null;
        audio.onerror = null;
      };

      audio.onended = () => {
        cleanup();
        if (seq === this.speakSeq) this.onStateChange?.(false);
        resolve(true);
      };
      audio.onerror = () => {
        cleanup();
        reject(new Error(`MP3 播放失敗: ${url}`));
      };

      this.onStateChange?.(true);
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch((err) => {
          cleanup();
          reject(err);
        });
      }
    });
  }

  speakText(rawText, { rate = this.rate, interrupt = true } = {}) {
    const text = applyTtsPronunciationFixes(rawText);
    if (!text) return Promise.resolve(false);

    if (interrupt) this.stop();
    const seq = this.speakSeq;

    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      if (seq !== this.speakSeq) {
        resolve(false);
        return;
      }

      const synth = window.speechSynthesis;
      const runUtterance = (useDefaultVoice) => {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "zh-TW";
        utter.rate = Math.max(0.6, Math.min(1.5, rate));
        if (!useDefaultVoice && !this._safeDefaultVoiceMode) {
          const picked = this._pickZhTwVoice();
          if (picked) utter.voice = picked;
        }
        this._activeUtterance = utter;

        let started = false;
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          clearTimeout(this._activeStallTimer);
          this._activeStallTimer = null;
          if (seq === this.speakSeq) {
            this._activeUtterance = null;
            this.onStateChange?.(false);
          }
          resolve(ok);
        };

        utter.onstart = () => {
          started = true;
          clearTimeout(this._activeStallTimer);
          if (seq === this.speakSeq) this.onStateChange?.(true);
        };
        utter.onend = () => finish(true);
        utter.onerror = () => finish(false);

        if (this.isSafari && !useDefaultVoice && !this._safeDefaultVoiceMode) {
          this._activeStallTimer = setTimeout(() => {
            if (!started && seq === this.speakSeq && !settled) {
              this._safeDefaultVoiceMode = true;
              try {
                if (synth.speaking || synth.pending) synth.cancel();
              } catch {
                // ignore
              }
              runUtterance(true);
            }
          }, 800);
        }

        try {
          synth.speak(utter);
        } catch {
          finish(false);
        }
      };

      runUtterance(false);
    });
  }

  /** 朗讀成語詞目（優先 R2 MP3，失敗或無檔時自動退回 zh-TW Web Speech） */
  async speakIdiom(item, { rate = this.rate, interrupt = true } = {}) {
    if (!item) return false;
    if (interrupt) this.stop();
    const seq = this.speakSeq;

    if (this.hasPrebuiltAudio(item.l)) {
      const url = this._audioUrl(`${this.voice}/${item.id}.mp3`);
      try {
        const src = await this.prefetchUrl(url);
        if (seq !== this.speakSeq) return false;
        return await this._playMp3(src, seq, rate);
      } catch {
        if (seq !== this.speakSeq) return false;
      }
    }
    return this.speakText(item.w, { rate, interrupt: false });
  }

  /** 朗讀首選例句（優先 R2 MP3，否則退回 zh-TW Web Speech） */
  async speakExample(item, sentenceOverride = "", { rate = this.rate, interrupt = true } = {}) {
    if (!item) return false;
    if (interrupt) this.stop();
    const seq = this.speakSeq;

    const sentence = sentenceOverride || (item.exIdx >= 0 ? item.exs?.[item.exIdx] : item.exs?.[0]) || "";
    if (!sentence) return false;

    const isDefaultEx = !sentenceOverride || sentenceOverride === item.exs?.[item.exIdx];
    if (isDefaultEx && this.hasPrebuiltAudio(item.l)) {
      const url = this._audioUrl(`${this.voice}/${item.id}_ex.mp3`);
      try {
        const src = await this.prefetchUrl(url);
        if (seq !== this.speakSeq) return false;
        return await this._playMp3(src, seq, rate);
      } catch {
        if (seq !== this.speakSeq) return false;
      }
    }
    return this.speakText(sentence, { rate, interrupt: false });
  }

  /** 更新手機鎖屏 Media Session 資訊（通勤聽典故專用） */
  updateMediaSession({ title, subtitle, playing, onPlay, onPause, onPrev, onNext }) {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      if (typeof MediaMetadata !== "undefined") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: title || "五分典 FiveIdioms",
          artist: subtitle || "通勤聽典故 · 教育部《成語典》",
          album: "五分典 FiveIdioms",
        });
      }
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", onPlay || null);
      navigator.mediaSession.setActionHandler("pause", onPause || null);
      navigator.mediaSession.setActionHandler("previoustrack", onPrev || null);
      navigator.mediaSession.setActionHandler("nexttrack", onNext || null);
    } catch {
      // ignore unsupported Media Session action
    }
  }
}
