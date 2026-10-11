-- 工具"从夯到拉"榜: 每个用户的各工具用量, JSON 文本放在用户行里 (不建索引, 提交时写入行数不变)。
-- 已有的库执行一次: wrangler d1 execute token-carbon --remote --file=migrations/0001_agents.sql
-- 新建的库直接执行 schema.sql, 不要再跑本文件。
ALTER TABLE users ADD COLUMN agents TEXT;
