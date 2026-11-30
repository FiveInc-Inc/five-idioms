-- 五分典 FiveIdioms — 今日全台一起練人數（每日去重、零個資）

CREATE TABLE IF NOT EXISTS daily_learners (
  date TEXT NOT NULL,
  learner_hash TEXT NOT NULL,
  PRIMARY KEY (date, learner_hash)
);
