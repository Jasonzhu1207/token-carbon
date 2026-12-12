-- 1.2.x only collected 2026. Existing rows stay intact and visible in that season.
ALTER TABLE users ADD COLUMN season INTEGER NOT NULL DEFAULT 2026;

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
