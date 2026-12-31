import { z } from 'zod';
import { AUDIT_ACTION_LABELS, AUDIT_TARGET_LABELS } from '@/lib/utils/audit';
import type { AuditAction, AuditTargetType } from '@/lib/utils/audit';
import { getTokyoDate, getTokyoDateDaysAgo } from '@/lib/utils/date';
import { getInputErrorMessage } from '@/lib/utils/input-error';
import { DEFAULT_OPERATION_DAYS, MAX_OPERATION_DAYS } from '@/lib/utils/reports';

z.config({ customError: getInputErrorMessage });

// z.uuid() は版の番号まで確認するため、デモデータの倉庫IDなどを受け付けない
const Id = z.guid();

// 実在する日付（YYYY-MM-DD）
const DATE_MESSAGE = '正しい日付を入力してください';
const DateString = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, DATE_MESSAGE)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, DATE_MESSAGE);

// ============================================================
// 入荷予定
// ============================================================

export const ReceivingOrderLineSchema = z.object({
  itemId: Id,
  orderedQty: z.number().int().positive(),
  lotNumber: z.string().max(100).nullable().optional(),
  expiryDate: DateString.nullable().optional(),
});

export const ReceivingOrderSchema = z.object({
  orderNumber: z.string().min(1).max(100),
  supplierId: Id.nullable().optional(),
  expectedDate: DateString.nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  lines: z.array(ReceivingOrderLineSchema).min(1),
});

export const InspectSchema = z.object({
  lineId: Id,
  scannedQty: z.number().int().positive(),
  locationCode: z.string().trim().min(1).max(50),
  lotNumber: z.string().trim().max(100).nullable().optional(),
  expiryDate: DateString.nullable().optional(),
});

// ============================================================
// 出荷指示
// ============================================================

export const ShippingOrderLineSchema = z.object({
  itemId: Id,
  orderedQty: z.number().int().positive(),
});

export const ShippingOrderSchema = z.object({
  orderNumber: z.string().min(1).max(100),
  customerId: Id.nullable().optional(),
  pickingMethod: z.enum(['single', 'batch', 'zone', 'wave']).default('single'),
  priority: z.number().int().min(1).max(10).default(5),
  requiredDate: DateString.nullable().optional(),
  shippingCarrier: z.enum(['yamato', 'sagawa', 'japanpost']).nullable().optional(),
  shipToName: z.string().max(255).nullable().optional(),
  shipToPostal: z.string().max(10).nullable().optional(),
  shipToAddress: z.string().max(500).nullable().optional(),
  shipToTel: z.string().max(20).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  lines: z.array(ShippingOrderLineSchema).min(1),
});

// 修正では、省略した項目を初期値に戻さず、元の値を残す
export const ShippingOrderUpdateSchema = ShippingOrderSchema.extend({
  pickingMethod: ShippingOrderSchema.shape.pickingMethod.unwrap().optional(),
  priority: ShippingOrderSchema.shape.priority.unwrap().optional(),
});

export const PickingSchema = z.object({
  lineId: Id,
  pickedQty: z.number().int().positive(),
  inventoryId: Id,
});

export const ShipSchema = z.object({
  shippingCarrier: z.enum(['yamato', 'sagawa', 'japanpost']).nullable().optional(),
  trackingNumber: z.string().max(100).nullable().optional(),
  lines: z.array(z.object({
    lineId: Id,
    inspectedQty: z.number().int().nonnegative(),
  })).min(1),
});

// ============================================================
// 在庫移動
// ============================================================

export const InventoryMoveSchema = z.object({
  inventoryId: Id,
  toLocationCode: z.string().trim().min(1).max(50),
  quantity: z.number().int().positive(),
  note: z.string().max(1000).nullable().optional(),
});

// ============================================================
// 棚卸
// ============================================================

export const StocktakeSchema = z.object({
  zone: z.string().trim().min(1).max(50).nullable(), // null は全ゾーン
  targetDate: DateString,
});

export const StocktakeCountSchema = z.object({
  lineId: Id,
  countedQty: z.number().int().nonnegative().max(2_147_483_647),
});

// ============================================================
// マスタ共通
// ============================================================

const MAX_INT = 2_147_483_647; // PostgreSQL の INTEGER の上限

const Code = (max: number) => z.string().trim().min(1).max(max);
const OptionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const PositiveInt = z.number().int().positive().max(MAX_INT).nullable().optional();
const NonNegativeInt = z.number().int().nonnegative().max(MAX_INT);

// ============================================================
// 商品マスタ
// ============================================================

export const ItemSchema = z.object({
  code: Code(100),
  name: z.string().trim().min(1).max(255),
  nameKana: OptionalText(255),
  category: OptionalText(100),
  unit: z.string().trim().min(1).max(50).default('個'),
  weightG: PositiveInt,
  barcode: OptionalText(100),
  lotManaged: z.boolean().default(false),
  expiryManaged: z.boolean().default(false),
  reorderPoint: NonNegativeInt.nullable().optional(),
  reorderQty: PositiveInt,
  unitPrice: NonNegativeInt.default(0),
});

// 更新時、コードは変更できない
export const ItemUpdateSchema = ItemSchema.omit({ code: true }).extend({ isActive: z.boolean() });

// ============================================================
// 取引先マスタ
// ============================================================

export const PartnerSchema = z.object({
  code: Code(100),
  name: z.string().trim().min(1).max(255),
  type: z.enum(['supplier', 'customer', 'both']),
  postalCode: OptionalText(10),
  address: OptionalText(500),
  tel: OptionalText(20),
  email: z.string().trim().max(255).email().nullable().optional(),
  contactName: OptionalText(255),
});

export const PartnerUpdateSchema =
  PartnerSchema.omit({ code: true }).extend({ isActive: z.boolean() });

// ============================================================
// ロケーション（棚）
// ============================================================

export const LocationSchema = z.object({
  code: Code(50).regex(/^[A-Za-z0-9-]+$/, '棚コードは英数字とハイフンで入力してください'),
  zone: z.string().trim().min(1).max(50),
  aisle: OptionalText(10),
  bay: OptionalText(10),
  level: OptionalText(10),
  locationType: z.enum(['picking', 'bulk', 'staging', 'receiving', 'shipping']),
  capacityWeightG: PositiveInt,
});

export const LocationUpdateSchema =
  LocationSchema.omit({ code: true }).extend({ isActive: z.boolean() });

// ============================================================
// ユーザー
// ============================================================

export const PasswordSchema = z.string()
  .min(8, 'パスワードは8文字以上にしてください')
  .regex(/[A-Za-z]/, 'パスワードに英字を含めてください')
  .regex(/[0-9]/, 'パスワードに数字を含めてください')
  .regex(/[^A-Za-z0-9\s]/, 'パスワードに記号を含めてください')
  // bcrypt は72バイトを超えた部分を無視する
  .refine(
    (v) => new TextEncoder().encode(v).length <= 72,
    'パスワードは72文字（72バイト）以内にしてください',
  );

export const UserSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().trim().max(255).email(),
  password: PasswordSchema,
  role: z.enum(['admin', 'manager', 'operator', 'viewer']),
  warehouseId: Id,
});

export const UserUpdateSchema = UserSchema.omit({ email: true }).extend({
  password: PasswordSchema.optional(),
  isActive: z.boolean(),
});

// ============================================================
// 倉庫
// ============================================================

export const WarehouseSchema = z.object({
  code: Code(50),
  name: z.string().trim().min(1).max(255),
  address: OptionalText(500),
  tel: OptionalText(20),
});

export const WarehouseUpdateSchema =
  WarehouseSchema.omit({ code: true }).extend({ isActive: z.boolean() });

// ============================================================
// 契約会社
// ============================================================

const PLAN_LIMIT_MESSAGE = '1以上の整数を入力してください';
const PlanLimit = z.number(PLAN_LIMIT_MESSAGE)
  .int(PLAN_LIMIT_MESSAGE)
  .min(1, PLAN_LIMIT_MESSAGE)
  .max(10_000_000, '10,000,000以下にしてください');

export const ClientUpdateSchema = z.discriminatedUnion('plan', [
  z.object({
    plan: z.enum(['free', 'starter', 'growth']),
    maxOrdersPerMonth: PlanLimit,
    maxUsers: PlanLimit,
    maxWarehouses: PlanLimit,
    isActive: z.boolean(),
  }),
  // 無制限のため、上限の値は受け取らない
  z.object({ plan: z.literal('enterprise'), isActive: z.boolean() }),
]);

// ============================================================
// アカウント
// ============================================================

export const SignupSchema = UserSchema.omit({ role: true, warehouseId: true }).extend({
  companyName: z.string().trim().min(1).max(255),
  warehouseName: z.string().trim().min(1).max(255),
});

export const PasswordChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: PasswordSchema,
});

// ============================================================
// ページネーション
// ============================================================

export const PaginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const ReceivingQuerySchema = PaginationSchema.extend({
  status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']).optional(),
  dateFrom: DateString.optional(),
  dateTo: DateString.optional(),
});

export const ShippingQuerySchema = PaginationSchema.extend({
  status: z.enum(['pending', 'picking', 'packed', 'shipped', 'cancelled']).optional(),
  dateFrom: DateString.optional(),
  dateTo: DateString.optional(),
});

export const InventoryQuerySchema = PaginationSchema.extend({
  itemCode: z.string().optional(),
  locationCode: z.string().optional(),
  // z.coerce.boolean() は文字列の 'false' も true にするため使わない
  lowStockOnly: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});

// ============================================================
// 監査ログ
// ============================================================

// 商品のIDは、カンマ区切りで受け取る
export const AvailabilityQuerySchema = z.object({
  itemIds: z.string().transform((v) => v.split(',')).pipe(z.array(Id).max(100)),
  orderId: Id.optional(),
});

export const AuditLogQuerySchema = z.object({
  dateFrom: DateString,
  dateTo: DateString,
  userId: Id.optional(),
  targetType: z.enum(Object.keys(AUDIT_TARGET_LABELS) as AuditTargetType[]).optional(),
  action: z.enum(Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]).optional(),
  q: z.string().trim().max(255).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;

// ============================================================
// レポート
// ============================================================

const PastDate = DateString.refine((v) => v <= getTokyoDate());
const Today = PastDate.default(() => getTokyoDate());

export const DailyReportQuerySchema = z.object({
  date: Today,
  format: z.enum(['csv', 'pdf']).optional(),
});

export const InventoryReportQuerySchema = DailyReportQuerySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
});

export const OperationsReportQuerySchema = z.object({
  dateFrom: PastDate.default(() => getTokyoDateDaysAgo(DEFAULT_OPERATION_DAYS - 1)),
  dateTo: Today,
  userId: Id.optional(),
  format: z.literal('csv').optional(),
}).refine(({ dateFrom, dateTo }) => {
  const days = (Date.parse(dateTo) - Date.parse(dateFrom)) / (24 * 60 * 60 * 1000) + 1;
  return days >= 1 && days <= MAX_OPERATION_DAYS;
});
