import { z } from 'zod';

// 実在する日付（YYYY-MM-DD）
const DateString = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  });

// ============================================================
// 入荷予定
// ============================================================

export const ReceivingOrderLineSchema = z.object({
  itemId: z.string().uuid(),
  orderedQty: z.number().int().positive(),
  lotNumber: z.string().max(100).nullable().optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export const ReceivingOrderSchema = z.object({
  orderNumber: z.string().min(1).max(100),
  supplierId: z.string().uuid().nullable().optional(),
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  lines: z.array(ReceivingOrderLineSchema).min(1),
});

export const InspectSchema = z.object({
  lineId: z.string().uuid(),
  scannedQty: z.number().int().positive(),
  locationCode: z.string().trim().min(1).max(50),
  lotNumber: z.string().trim().max(100).nullable().optional(),
  expiryDate: DateString.nullable().optional(),
});

// ============================================================
// 出荷指示
// ============================================================

export const ShippingOrderLineSchema = z.object({
  itemId: z.string().uuid(),
  orderedQty: z.number().int().positive(),
});

export const ShippingOrderSchema = z.object({
  orderNumber: z.string().min(1).max(100),
  customerId: z.string().uuid().nullable().optional(),
  pickingMethod: z.enum(['single', 'batch', 'zone', 'wave']).default('single'),
  priority: z.number().int().min(1).max(10).default(5),
  requiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  shippingCarrier: z.enum(['yamato', 'sagawa', 'japanpost']).nullable().optional(),
  shipToName: z.string().max(255).nullable().optional(),
  shipToPostal: z.string().max(10).nullable().optional(),
  shipToAddress: z.string().max(500).nullable().optional(),
  shipToTel: z.string().max(20).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  lines: z.array(ShippingOrderLineSchema).min(1),
});

export const PickingSchema = z.object({
  lineId: z.string().uuid(),
  pickedQty: z.number().int().positive(),
  inventoryId: z.string().uuid(),
});

export const ShipSchema = z.object({
  shippingCarrier: z.enum(['yamato', 'sagawa', 'japanpost']).nullable().optional(),
  trackingNumber: z.string().max(100).nullable().optional(),
  lines: z.array(z.object({
    lineId: z.string().uuid(),
    inspectedQty: z.number().int().nonnegative(),
  })).min(1),
});

// ============================================================
// 在庫移動
// ============================================================

export const InventoryMoveSchema = z.object({
  inventoryId: z.string().uuid(),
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
  lineId: z.string().uuid(),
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
  warehouseId: z.string().uuid(),
});

export const UserUpdateSchema = UserSchema.omit({ email: true }).extend({
  password: PasswordSchema.optional(),
  isActive: z.boolean(),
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
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const ShippingQuerySchema = PaginationSchema.extend({
  status: z.enum(['pending', 'picking', 'packed', 'shipped', 'cancelled']).optional(),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const InventoryQuerySchema = PaginationSchema.extend({
  itemCode: z.string().optional(),
  locationCode: z.string().optional(),
  lowStockOnly: z.coerce.boolean().default(false),
});
