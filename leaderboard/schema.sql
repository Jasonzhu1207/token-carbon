-- token-carbon 排行榜 D1 表结构
-- 新建库直接执行本文件; 已有的库只需执行 migrations/ 里还没跑过的文件 (本文件和迁移不要对同一个库都跑)。
-- 每个 GitHub 用户一行, 重复提交是覆盖更新(不是累加), 所以删除一行不会破坏其它数据, 排名始终实时查询得出。
--
-- 人工介入示例 (wrangler d1 execute token-carbon --remote --command "..."):
--   封禁并删除:  INSERT OR REPLACE INTO banned (github_id, login, reason, banned_at) VALUES (123, 'x', 'fake', strftime('%s','now'));
--                DELETE FROM users WHERE github_id = 123;
--                UPDATE meta SET v = v - 1 WHERE k = 'total_users';
--   解封:        DELETE FROM banned WHERE github_id = 123;

CREATE TABLE IF NOT EXISTS users (
  github_id       INTEGER PRIMARY KEY,
  login           TEXT    NOT NULL,
  created_at      INTEGER NOT NULL,   -- 首次上榜 (epoch 秒)
  submitted_at    INTEGER NOT NULL,   -- 最近一次提交 (epoch 秒)
  submit_day      TEXT    NOT NULL,   -- 最近一次提交的 UTC 日期 (YYYY-MM-DD), 用于"每天一次"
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
  tokens_all      INTEGER NOT NULL,   -- input + output
  tokens_30d      INTEGER NOT NULL,
  kwh_all         REAL    NOT NULL,   -- 服务端用 physics.mjs 重新计算, 不信任客户端的派生值
  kwh_30d         REAL    NOT NULL,
  agents          TEXT                -- 各工具用量 JSON: {"all":{"codex":[tokens,turns]},"d30":{...}}, 只含白名单工具; 老客户端提交的为 NULL
);

CREATE INDEX IF NOT EXISTS idx_users_kwh_all ON users (kwh_all DESC);
CREATE INDEX IF NOT EXISTS idx_users_kwh_30d ON users (kwh_30d DESC);

-- 封禁名单: 被封的 GitHub id 无法登录/提交, 避免被删后第二天又回到榜上
CREATE TABLE IF NOT EXISTS banned (
  github_id INTEGER PRIMARY KEY,
  login     TEXT,
  reason    TEXT,
  banned_at INTEGER NOT NULL
);

-- 计数器: 'total_users' 用户总数; 'day:YYYY-MM-DD' 当日提交数(全局写入保护, 防止 D1 免费写入额度被耗尽)
-- 用计数器代替 COUNT(*), 因为 D1 按扫描行数计费
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL
);
