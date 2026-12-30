-- 契約会社の一覧（クライアント管理）を、FLOW WMS の運営会社の管理者だけが使えるようにする
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_platform_owner BOOLEAN NOT NULL DEFAULT false;

-- 適用後に、運営会社を1社だけ指定する（指定するまでは、だれもクライアント管理を開けない）
-- UPDATE tenants SET is_platform_owner = true WHERE id = '運営会社のID';
