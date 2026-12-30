-- それまでの監査ログはすべて消える。必要なら先に書き出しておく
DROP TABLE IF EXISTS audit_logs;
DROP FUNCTION IF EXISTS reject_audit_log_change();
