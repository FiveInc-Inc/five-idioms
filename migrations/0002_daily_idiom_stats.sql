-- 五分典 FiveIdioms — 全台匿名成語練習熱度與每日統計（免帳號、零個資）

CREATE TABLE IF NOT EXISTS daily_idiom_stats (
  date TEXT NOT NULL,
  idiom_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  mistake_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, idiom_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_idiom_stats_date_count
  ON daily_idiom_stats (date, count DESC);

CREATE INDEX IF NOT EXISTS idx_daily_idiom_stats_date_mistake
  ON daily_idiom_stats (date, mistake_count DESC);

CREATE TABLE IF NOT EXISTS daily_totals (
  date TEXT PRIMARY KEY,
  quiz_count INTEGER NOT NULL DEFAULT 0,
  commute_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
