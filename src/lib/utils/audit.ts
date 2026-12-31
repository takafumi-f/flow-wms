import { PLAN_LABELS } from '@/lib/utils/tenant';

type Values = Record<string, unknown>;

export const AUDIT_ACTION_LABELS = {
  login: 'ログイン',
  login_failed: 'ログイン失敗',
  logout: 'ログアウト',
  password_change: 'パスワード変更',
  signup: 'アカウント作成',
  create: '登録',
  import: '一括取込',
  update: '更新',
  cancel: 'キャンセル・中止',
  inspect: '入荷検品',
  complete: '完了・確定',
  pick: 'ピッキング',
  ship: '出荷確定',
  move: '在庫移動',
  count: '棚卸カウント',
} as const;

export const AUDIT_TARGET_LABELS = {
  user: 'ユーザー',
  item: '商品',
  partner: '取引先',
  location: 'ロケーション',
  receiving_order: '入荷予定',
  shipping_order: '出荷指示',
  inventory: '在庫',
  stocktake: '棚卸',
  warehouse: '倉庫',
  tenant: '契約会社',
} as const;

export type AuditAction = keyof typeof AUDIT_ACTION_LABELS;
export type AuditTargetType = keyof typeof AUDIT_TARGET_LABELS;

const FIELD_LABELS: Record<string, string> = {
  code: 'コード', name: '名前', email: 'メールアドレス', role: '権限', warehouse: '担当倉庫',
  is_active: '有効', password: 'パスワード', reason: '理由', company: '会社名',
  name_kana: 'カナ', category: 'カテゴリ', unit: '単位', weight_g: '重量(g)', barcode: 'バーコード',
  lot_managed: 'ロット管理', serial_managed: 'シリアル管理', expiry_managed: '期限管理',
  reorder_point: '発注点', reorder_qty: '発注数', unit_price: '単価',
  type: '種別', postal_code: '郵便番号', address: '住所', tel: '電話番号', contact_name: '担当者名',
  zone: 'ゾーン', aisle: '通路', bay: '列', level: '段', location_type: '棚の種類',
  capacity_weight_g: '耐荷重(g)',
  status: '状態', note: '備考', expected_date: '入荷予定日', required_date: '出荷期日',
  order_number: '番号', supplier: '仕入先', customer: '顧客', lines: '明細', priority: '優先度',
  picking_method: 'ピッキング方式', ship_to: '配送先',
  line_count: '明細数', total_qty: '数量合計', shortage_lines: '不足の明細数',
  shipping_carrier: '配送業者', tracking_number: '追跡番号',
  item: '商品', location: '棚', from_location: '移動元', to_location: '移動先', quantity: '数量',
  lot_number: 'ロット', expiry_date: '期限',
  plan: 'プラン', max_orders_per_month: '受注数の上限(月)', max_users: 'ユーザー数の上限',
  max_warehouses: '倉庫数の上限',
  target_date: '対象日', counted_qty: '実棚数', system_qty: '帳簿数', adjusted_lines: '差異の明細数',
};

const VALUE_LABELS: Record<string, Record<string, string>> = {
  role: { admin: '管理者', manager: 'マネージャー', operator: 'オペレーター', viewer: '閲覧者' },
  type: { supplier: '仕入先', customer: '出荷先', both: '仕入先・出荷先' },
  plan: PLAN_LABELS,
  location_type: {
    picking: 'ピッキング', bulk: '保管', staging: '仮置き', receiving: '入荷', shipping: '出荷',
  },
  picking_method: {
    single: 'シングル', batch: 'バッチ', zone: 'ゾーン', wave: 'ウェーブ',
  },
  shipping_carrier: { yamato: 'ヤマト運輸', sagawa: '佐川急便', japanpost: '日本郵便' },
  status: {
    pending: '未処理', in_progress: '処理中', picking: 'ピッキング中', packed: '出荷待ち',
    completed: '完了', shipped: '出荷済み', cancelled: 'キャンセル',
  },
  reason: { wrong_password: 'パスワードの誤り', inactive: '無効なユーザー' },
};

// 記録する意味のない項目（IDや、自動で変わる日時）
const isRecorded = (key: string) => (
  key !== 'id' && !key.endsWith('_id') && !key.endsWith('_at') && key !== 'created_by'
);

// 登録した内容のうち、値のある項目を返す
export function getRecordValues(row: Values): Values {
  return Object.fromEntries(
    Object.entries(row).filter(([key, value]) => isRecorded(key) && value !== null),
  );
}

// 変わった項目だけを、変更前と変更後の組で返す
export function getChanges(before: Values, after: Values): { before: Values; after: Values } {
  const keys = Object.keys(before).filter((key) => (
    key in after && isRecorded(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key])
  ));
  const pickValues = (row: Values) => Object.fromEntries(keys.map((key) => [key, row[key]]));
  return { before: pickValues(before), after: pickValues(after) };
}

function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '（なし）';
  if (typeof value === 'boolean') return value ? 'はい' : 'いいえ';
  return VALUE_LABELS[key]?.[String(value)] ?? String(value);
}

// 画面に表示する内容。変更前の値がある項目は「変更前 → 変更後」にする
export function formatAuditDetails(before: Values | null, after: Values | null): string[] {
  return Object.entries(after ?? {}).map(([key, value]) => {
    const label = FIELD_LABELS[key] ?? key;
    const text = formatValue(key, value);
    return before && key in before
      ? `${label}: ${formatValue(key, before[key])} → ${text}`
      : `${label}: ${text}`;
  });
}
