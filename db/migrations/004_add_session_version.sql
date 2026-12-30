-- パスワードを変えたときに、それまでのログインをすべて無効にする
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
