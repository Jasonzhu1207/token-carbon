-- token-carbon 排行榜 D1 表结构
-- 新建库直接执行本文件; 已有的库只需执行 migrations/ 里还没跑过的文件 (本文件和迁移不要对同一个库都跑)。
-- 每个 GitHub 用户一行, 重复提交是覆盖更新(不是累加), 所以删除一行不会破坏其它数据, 排名始终实时查询得出。
--
-- 人工介入示例 (wrangler d1 execute token-carbon --remote --command "..."):
--   封禁并删除:  INSERT OR REPLACE INTO banned (github_id, login, reason, banned_at) VALUES (123, 'x', 'fake', strftime('%s','now'));
--                DELETE FROM users WHERE github_id = 123;
--   解封:        DELETE FROM banned WHERE github_id = 123;

CREATE TABLE IF NOT EXISTS users (
  github_id       INTEGER PRIMARY KEY,
  login           TEXT    NOT NULL,
  created_at      INTEGER NOT NULL,   -- 首次上榜 (epoch 秒)
  submitted_at    INTEGER NOT NULL,   -- 最近一次提交 (epoch 秒)
  submit_day      TEXT    NOT NULL,   -- 最近一次提交的 UTC 日期 (YYYY-MM-DD), 用于"每天一次"
  season          INTEGER NOT NULL DEFAULT 2026,
  input_all       INTEGER NOT NULL,
  output_all      INTEGER NOT NULL,
  cache_read_all  INTEGER NOT NULL,
  cache_write_all INTEGER NOT NULL,
  turns_all       INTEGER NOT NULL,
  active_days_all INTEGER NOT NULL,
  input_30d       INTEGER NOT NULL,
  output_30d      INTEGER NOT NULL,
  cache_read_30d  INTEGER NOT NULL,
  cache_write_30d INTEGER NOT NULL,
  turns_30d       INTEGER NOT NULL,
  active_days_30d INTEGER NOT NULL,
  tokens_all      INTEGER NOT NULL,   -- input + output + cache_write
  tokens_30d      INTEGER NOT NULL,
  kwh_all         REAL    NOT NULL,   -- 服务端用 physics.mjs 重新计算, 不信任客户端的派生值
  kwh_30d         REAL    NOT NULL,
  agents          TEXT                -- 各工具用量 JSON: {"all":{"codex":[tokens,turns]},"d30":{...}}, 只含白名单工具; 老客户端提交的为 NULL
);


-- 封禁名单: 被封的 GitHub id 无法登录/提交, 避免被删后第二天又回到榜上
CREATE TABLE IF NOT EXISTS banned (
  github_id INTEGER PRIMARY KEY,
  login     TEXT,
  reason    TEXT,
  banned_at INTEGER NOT NULL
);

-- Refresh leases. Legacy counters are ignored.
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_season_energy ON users (season, kwh_all DESC, github_id);
CREATE INDEX IF NOT EXISTS idx_season_recent ON users (season, kwh_30d DESC, github_id, submit_day) WHERE tokens_30d > 0;

-- Counts by last submission date. Reading a year's totals costs at most 366 rows.
-- writes stays put when a participant updates or withdraws. The other counts move.
CREATE TABLE IF NOT EXISTS daily_counts (
  season INTEGER NOT NULL,
  day TEXT NOT NULL,
  listed INTEGER NOT NULL DEFAULT 0 CHECK (listed >= 0),
  recent INTEGER NOT NULL DEFAULT 0 CHECK (recent >= 0),
  writes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season, day)
);

INSERT OR IGNORE INTO daily_counts (season, day, listed, recent, writes)
  SELECT season, submit_day, COUNT(*), SUM(tokens_30d > 0), COUNT(*) FROM users GROUP BY season, submit_day;

CREATE TRIGGER IF NOT EXISTS count_new AFTER INSERT ON users
BEGIN
  INSERT INTO daily_counts (season, day, listed, recent, writes)
  VALUES (NEW.season, NEW.submit_day, 1, NEW.tokens_30d > 0, 1)
  ON CONFLICT(season, day) DO UPDATE SET listed = listed + 1, recent = recent + excluded.recent, writes = writes + 1;
END;

CREATE TRIGGER IF NOT EXISTS count_update AFTER UPDATE OF submit_day, season, tokens_30d ON users
BEGIN
  UPDATE daily_counts SET listed = listed - 1, recent = recent - (OLD.tokens_30d > 0)
    WHERE season = OLD.season AND day = OLD.submit_day;
  INSERT INTO daily_counts (season, day, listed, recent, writes)
  VALUES (NEW.season, NEW.submit_day, 1, NEW.tokens_30d > 0, 1)
  ON CONFLICT(season, day) DO UPDATE SET listed = listed + 1, recent = recent + excluded.recent, writes = writes + 1;
END;

CREATE TRIGGER IF NOT EXISTS count_delete AFTER DELETE ON users
BEGIN
  UPDATE daily_counts SET listed = listed - 1, recent = recent - (OLD.tokens_30d > 0)
    WHERE season = OLD.season AND day = OLD.submit_day;
END;

-- Short-lived digests only. Tickets and same-day withdrawal guards expire independently.
CREATE TABLE IF NOT EXISTS spent (
  digest TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spent_expiry ON spent (expires);

-- Private, opt-in support messages. One editable and erasable message per account.
CREATE TABLE IF NOT EXISTS feedback (
  github_id INTEGER PRIMARY KEY,
  login TEXT NOT NULL,
  message TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_updated ON feedback (updated_at);
