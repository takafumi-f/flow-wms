-- 監査ログ（だれが・いつ・何をしたか）。アプリからは追加と参照だけを行い、変更と削除はできない
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id UUID NOT NULL,
  warehouse_id UUID,
  user_id UUID NOT NULL,
  user_name VARCHAR(255) NOT NULL,
  ip_address INET,
  action VARCHAR(50) NOT NULL,
  target_type VARCHAR(50),
  target_id UUID,
  target_label VARCHAR(255),
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant ON audit_logs(tenant_id, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION reject_audit_log_change()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION '監査ログは変更・削除できません';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_log_change();
