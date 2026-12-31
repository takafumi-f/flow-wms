# FLOW WMS API 設計仕様書

| 項目 | 内容 |
|------|------|
| ドキュメントバージョン | 1.0.0 |
| 作成日 | 2026-06-24 |
| 対象システム | FLOW WMS（Warehouse Management System） |
| 実装基盤 | Next.js App Router / Route Handlers |

## 概要

本ドキュメントは FLOW WMS の REST API 設計仕様を定義する。すべての API は Next.js App Router の Route Handlers として実装し、認証に NextAuth セッション（Bearer JWT）を使用する。

---

## 共通仕様

### 認証

NextAuth が発行する署名付きの Cookie（JWT）で認証する。

- リクエストごとに、ユーザーが有効か、現在のロールと担当倉庫は何かをDBで確認する。Cookie に入っている値は、本人を特定するためだけに使う
- 契約を停止した会社（`tenants.is_active` が false）のユーザーは、無効にしたユーザーと同じに扱う。データは残るため、契約を再開すれば元どおり使える
- 無効にしたユーザーの Cookie は受け付けず、削除する。API は401を返し、画面はログイン画面へ移動する
- 無操作のまま60分たつと、再ログインが必要になる（NF-SEC-05）
- DBに接続できない間は確認できないため、Cookie を残す。DBが復旧すれば、ログインし直さずに作業を続けられる

### エラーレスポンス形式

```json
{
  "error": "エラーメッセージ",
  "code": "ERROR_CODE",
  "details": {}
}
```

- `error` は、画面にそのまま表示する日本語の文章にする。入力の誤りでは、`details.fieldErrors` の項目ごとの内容も日本語にする
- 401では「ログインし直してください」と伝える。画面を開いたままログインの期限が切れた場合に表示される

| HTTPステータス | 説明 |
|--------------|------|
| 400 | バリデーションエラー / 不正なリクエスト |
| 401 | 認証エラー（未ログイン） |
| 403 | 権限エラー（ロール不足） |
| 404 | リソース未存在 |
| 409 | 競合エラー（重複登録等） |
| 422 | ビジネスロジックエラー |
| 500 | サーバー内部エラー |

### ページネーション

一覧取得系のエンドポイントはレスポンスに以下のメタ情報を含む。

```json
{
  "data": [],
  "meta": {
    "total": 100,
    "page": 1,
    "per_page": 20,
    "total_pages": 5
  }
}
```

クエリパラメータ: `page`（デフォルト: 1）、`per_page`（デフォルト: 20、最大: 100）

### 日時フォーマット

すべての日時は ISO 8601 形式（UTC）を使用する。

```
2026-06-24T10:30:00Z
```

### ロール定義

| ロール | 説明 |
|--------|------|
| `admin` | システム管理者（全操作可能） |
| `manager` | 倉庫マネージャー（マスタ管理・レポート閲覧） |
| `operator` | 倉庫オペレーター（入出荷・在庫操作） |
| `viewer` | 閲覧専用ユーザー |

---

## 認証 API

### API-001: ログイン

- **メソッド:** POST
- **パス:** `/api/auth/signin`
- **説明:** メールアドレスとパスワードで認証を行い、JWT トークンとユーザー情報を返す。
- **認証:** 不要
- **リクエスト Body:**

```json
{
  "email": "operator@example.com",
  "password": "SecurePassword123"
}
```

- **レスポンス（成功 200）:**

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expires_at": "2026-06-25T10:30:00Z",
  "user": {
    "id": "usr_01HXYZ",
    "name": "山田 太郎",
    "email": "operator@example.com",
    "role": "operator",
    "warehouse_id": "wh_01ABCD"
  }
}
```

- **レスポンス（エラー 401）:**

```json
{
  "error": "メールアドレスまたはパスワードが正しくありません",
  "code": "INVALID_CREDENTIALS"
}
```

- **備考:** NextAuth の credentials provider を使用。
- **ログイン失敗のロック（NF-SEC-04）:** 5回続けて失敗すると、30分間ログインできない。ロック中は、正しいパスワードでも拒否する。30分たつか、admin がパスワードを再設定すると解除される。パスワードを確かめる前に回数を数えるため、同時に大量に試しても5回を超えて確かめられない。

---

### API-002: ログアウト

- **メソッド:** POST
- **パス:** `/api/auth/signout`
- **説明:** セッションを無効化しログアウトする。
- **認証:** 必要（全ロール）
- **リクエスト Body:** なし
- **レスポンス（成功 200）:**

```json
{
  "message": "ログアウトしました"
}
```

- **備考:** サーバー側でセッションを破棄し、クライアント側のトークンも無効化する。

---

## 入荷管理 API

### API-003: 発注一覧取得

- **メソッド:** GET
- **パス:** `/api/receiving/orders`
- **説明:** 発注（Purchase Order）の一覧を取得する。ページネーションおよびフィルタリングに対応。
- **認証:** 必要（operator 以上）
- **リクエスト Query:**

| パラメータ | 型 | 必須 | 説明 |
|-----------|-----|------|------|
| `status` | string | 任意 | `draft` / `ordered` / `receiving` / `completed` / `cancelled` |
| `date_from` | string | 任意 | 発注日 FROM（ISO 8601） |
| `date_to` | string | 任意 | 発注日 TO（ISO 8601） |
| `partner_id` | string | 任意 | 仕入先 ID |
| `page` | integer | 任意 | ページ番号（デフォルト: 1） |
| `per_page` | integer | 任意 | 件数（デフォルト: 20） |

- **レスポンス（成功 200）:**

```json
{
  "data": [
    {
      "id": "po_01HXYZ001",
      "po_number": "PO-2026-0001",
      "status": "ordered",
      "partner": {
        "id": "partner_01ABC",
        "name": "株式会社サプライヤー"
      },
      "ordered_at": "2026-06-20T09:00:00Z",
      "expected_arrival_at": "2026-06-25T12:00:00Z",
      "total_items": 5,
      "total_quantity": 100,
      "created_at": "2026-06-20T09:00:00Z"
    }
  ],
  "meta": {
    "total": 45,
    "page": 1,
    "per_page": 20,
    "total_pages": 3
  }
}
```

---

### API-004: 発注登録

- **メソッド:** POST
- **パス:** `/api/receiving/orders`
- **説明:** 新規発注を登録する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "partner_id": "partner_01ABC",
  "expected_arrival_at": "2026-06-25T12:00:00Z",
  "note": "急ぎ対応",
  "lines": [
    {
      "item_id": "item_01XYZ",
      "quantity": 50,
      "unit_price": 1200
    },
    {
      "item_id": "item_02ABC",
      "quantity": 30,
      "unit_price": 800
    }
  ]
}
```

- **レスポンス（成功 201）:**

```json
{
  "id": "po_01HXYZ001",
  "po_number": "PO-2026-0001",
  "status": "draft",
  "partner_id": "partner_01ABC",
  "expected_arrival_at": "2026-06-25T12:00:00Z",
  "lines": [
    {
      "id": "pol_01AAA",
      "item_id": "item_01XYZ",
      "quantity": 50,
      "received_quantity": 0,
      "unit_price": 1200
    }
  ],
  "created_at": "2026-06-24T10:30:00Z"
}
```

- **レスポンス（エラー 400）:**

```json
{
  "error": "バリデーションエラー",
  "code": "VALIDATION_ERROR",
  "details": {
    "lines": "明細行が1件以上必要です"
  }
}
```

- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | 入力内容の形式誤り、存在しない日付（2026-02-31 など） |
| 409 | 同じ倉庫で伝票番号が重複 |
| 422 | 商品または取引先が、自分の会社に登録されていない |

---

### API-060: 入荷予定の一括取込

- **メソッド:** POST
- **パス:** `/api/receiving/import`
- **説明:** CSVの入荷予定を、ログインユーザーの担当倉庫にまとめて登録する。列と決まりは SC-020 のとおり。1件でも誤りがあれば、1件も登録しない。
- **認証:** 必要（operator 以上）
- **リクエスト Body:** CSVファイルの内容（`Content-Type: text/csv`）
- **レスポンス（成功 201）:** `{ "count": 8 }`（登録した入荷予定の数）
- **レスポンス（エラー）:** 400（CSVとして読めない、列の名前の誤り、行数の超過）、403（権限がない）、409（同時に同じ入荷番号が登録された）、413（1MBを超えた）、422（行の誤り。`details` に行番号と内容を返す）

```json
{
  "error": "3か所に誤りがあるため、登録していません",
  "details": { "total": 3, "errors": [{ "line": 2, "message": "「単価(円)」は0以上の整数で入力してください" }] }
}
```

---

### API-005: 発注詳細取得

- **メソッド:** GET
- **パス:** `/api/receiving/orders/[id]`
- **説明:** 指定した発注の詳細情報を取得する。
- **認証:** 必要（operator 以上）
- **リクエスト Query:** なし
- **レスポンス（成功 200）:**

```json
{
  "id": "po_01HXYZ001",
  "po_number": "PO-2026-0001",
  "status": "receiving",
  "partner": {
    "id": "partner_01ABC",
    "name": "株式会社サプライヤー",
    "code": "SUP-001"
  },
  "ordered_at": "2026-06-20T09:00:00Z",
  "expected_arrival_at": "2026-06-25T12:00:00Z",
  "received_at": null,
  "note": "急ぎ対応",
  "lines": [
    {
      "id": "pol_01AAA",
      "item": {
        "id": "item_01XYZ",
        "code": "ITM-001",
        "name": "商品A",
        "unit": "個"
      },
      "quantity": 50,
      "received_quantity": 20,
      "unit_price": 1200
    }
  ],
  "receiving_sessions": [
    {
      "id": "rs_01BBB",
      "operator": { "id": "usr_01HXYZ", "name": "山田 太郎" },
      "started_at": "2026-06-24T10:00:00Z",
      "completed_at": null
    }
  ],
  "created_at": "2026-06-20T09:00:00Z",
  "updated_at": "2026-06-24T10:00:00Z"
}
```

- **レスポンス（エラー 404）:**

```json
{
  "error": "発注が見つかりません",
  "code": "NOT_FOUND"
}
```

---

### API-006: 入荷予定の修正・キャンセル

- **メソッド:** PUT
- **パス:** `/api/receiving/[id]`
- **説明:** 入荷予定の内容を修正する（SC-021）、備考だけを変更する、またはキャンセルする（F-01-05）。検品を始めた後は、備考だけを変更できる。
- **認証:** 必要（operator 以上）
- **リクエスト Body（内容の修正）:**

```json
{
  "orderNumber": "RCV-2026-0001",
  "supplierId": "20000000-0000-0000-0000-000000000001",
  "expectedDate": "2026-06-30",
  "note": "午前着",
  "lines": [
    { "itemId": "30000000-0000-0000-0000-000000000001", "orderedQty": 10, "lotNumber": "L1", "expiryDate": "2027-01-31" }
  ]
}
```

| フィールド | 必須 | 説明 |
|-----------|:----:|------|
| `orderNumber` | ○ | 入荷番号 |
| `supplierId` / `expectedDate` / `note` | 任意 | 省略した項目は変更しない。`null` を指定すると空にする |
| `lines` | ○ | 修正後のすべての明細（1件以上）。元の明細は、この内容に置き換える。`lotNumber` と `expiryDate` は、省略すると空になる |

- **リクエスト Body（備考の変更・キャンセル）:** `status` と `note` だけを指定する

```json
{
  "status": "cancelled",
  "note": "仕入先の都合で中止"
}
```

| フィールド | 必須 | 説明 |
|-----------|:----:|------|
| `status` | 任意 | `cancelled` だけを指定できる。入荷中・入荷完了への変更は、API-008・API-009 が行う |
| `note` | 任意 | 備考。検品を始めた後も変更できる |

- **レスポンス（成功 200）:** 更新後の入荷予定
- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | `cancelled` 以外の状態を指定、`status` と修正の内容を同時に指定、修正の内容の誤り（API-004 と同じ） |
| 404 | 入荷予定がない |
| 409 | 修正後の入荷番号が、同じ倉庫のほかの入荷予定と重複、他の処理と同時に更新された |
| 422 | 完了・キャンセル済みの入荷予定の更新、検品を始めた入荷予定の内容の修正、1点でも検品した入荷予定のキャンセル、商品または取引先が自分の会社に登録されていない |

- **備考:** 修正すると、明細のIDは新しくなる。修正の前に開いた検品画面から登録しようとすると404になり、修正前の内容のまま検品されることはない。

---

### API-007: 入荷開始

- **メソッド:** POST
- **パス:** `/api/receiving/orders/[id]/start`
- **説明:** 入荷作業を開始する。入荷セッションを生成し、ステータスを `receiving` に変更する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:** なし
- **レスポンス（成功 200）:**

```json
{
  "session_id": "rs_01BBB",
  "order_id": "po_01HXYZ001",
  "status": "receiving",
  "operator": {
    "id": "usr_01HXYZ",
    "name": "山田 太郎"
  },
  "started_at": "2026-06-24T10:00:00Z"
}
```

- **レスポンス（エラー 422）:**

```json
{
  "error": "既に入荷セッションが開始されています",
  "code": "SESSION_ALREADY_STARTED"
}
```

- **備考:** 複数オペレーターによる同時入荷は可能。セッションごとに担当者を記録する。

---

### API-008: 入荷検品登録

- **メソッド:** POST
- **パス:** `/api/receiving/[id]/inspect`
- **説明:** 検品した数量を登録し、在庫へ格納する。在庫は「棚・商品・ロット・賞味期限」が同じものにまとめ、異なる場合は別の在庫として登録する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "lineId": "c2b1a7de-6a0f-4f0b-8f5e-7d1f9f6f3b21",
  "scannedQty": 10,
  "locationCode": "A-01-01-1",
  "lotNumber": "LOT-2026-001",
  "expiryDate": "2027-03-31"
}
```

| フィールド | 必須 | 説明 |
|-----------|:----:|------|
| `lineId` | ○ | 入荷明細ID |
| `scannedQty` | ○ | 今回の検品数（1以上の整数） |
| `locationCode` | ○ | 格納先の棚コード |
| `lotNumber` | ロット管理品のみ | ロット番号 |
| `expiryDate` | 期限管理品のみ | 賞味期限（YYYY-MM-DD） |

- **レスポンス（成功 200）:** `receivedQty` は明細の累計検品数、`orderStatus` は更新後の入荷ステータス

```json
{ "success": true, "receivedQty": 30, "orderStatus": "in_progress" }
```

- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | 入力内容の形式誤り |
| 403 | 権限がない |
| 404 | 入荷明細がない |
| 409 | 完了・キャンセル済みの入荷予定 |
| 422 | 残数の超過、棚が存在しない・無効、ロットまたは賞味期限の未入力 |

---

### API-009: 入荷完了（不足あり）

- **メソッド:** POST
- **パス:** `/api/receiving/[id]/complete`
- **説明:** 残数がある入荷予定を、不足のまま `completed` に変更する。全商品が予定数に達した場合は、API-008 が自動で完了にするため呼び出し不要。
- **認証:** 必要（operator 以上）
- **リクエスト Body:** なし
- **レスポンス（成功 200）:**

```json
{ "success": true, "shortageLines": 1 }
```

- **レスポンス（エラー）:** 403（権限がない）、404（入荷予定がない）、409（完了・キャンセル済み）、422（1点も検品していない）
- **備考:** API-006（入荷予定の更新）では `completed` に変更できない。

---

## 出荷管理 API

### API-010: 受注一覧取得

- **メソッド:** GET
- **パス:** `/api/shipping/orders`
- **説明:** 受注（Sales Order）の一覧を取得する。
- **認証:** 必要（operator 以上）
- **リクエスト Query:**

| パラメータ | 型 | 必須 | 説明 |
|-----------|-----|------|------|
| `status` | string | 任意 | `draft` / `confirmed` / `allocated` / `picking` / `shipped` / `cancelled` |
| `date_from` | string | 任意 | 受注日 FROM |
| `date_to` | string | 任意 | 受注日 TO |
| `partner_id` | string | 任意 | 得意先 ID |
| `page` | integer | 任意 | ページ番号 |

- **レスポンス（成功 200）:**

```json
{
  "data": [
    {
      "id": "so_01HXYZ002",
      "so_number": "SO-2026-0010",
      "status": "confirmed",
      "partner": {
        "id": "partner_02DEF",
        "name": "株式会社得意先"
      },
      "ordered_at": "2026-06-24T09:00:00Z",
      "requested_ship_at": "2026-06-25T15:00:00Z",
      "total_items": 3,
      "total_quantity": 60
    }
  ],
  "meta": {
    "total": 30,
    "page": 1,
    "per_page": 20,
    "total_pages": 2
  }
}
```

---

### API-011: 受注登録

- **メソッド:** POST
- **パス:** `/api/shipping/orders`
- **説明:** 新規受注を登録する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "partner_id": "partner_02DEF",
  "requested_ship_at": "2026-06-25T15:00:00Z",
  "delivery_address": "東京都港区虎ノ門1-1-1",
  "note": "時間指定: 午後",
  "lines": [
    {
      "item_id": "item_01XYZ",
      "quantity": 20
    },
    {
      "item_id": "item_02ABC",
      "quantity": 10
    }
  ]
}
```

- **レスポンス（成功 201）:**

```json
{
  "id": "so_01HXYZ002",
  "so_number": "SO-2026-0010",
  "status": "draft",
  "partner_id": "partner_02DEF",
  "requested_ship_at": "2026-06-25T15:00:00Z",
  "lines": [
    {
      "id": "sol_01DDD",
      "item_id": "item_01XYZ",
      "quantity": 20,
      "allocated_quantity": 0
    }
  ],
  "created_at": "2026-06-24T10:30:00Z"
}
```

- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | 入力内容の形式誤り、存在しない日付（2026-02-31 など） |
| 409 | 同じ倉庫で伝票番号が重複 |
| 422 | 商品または取引先が、自分の会社に登録されていない |
- **備考:** 当月の受注数が契約の上限に達している場合は422を返す（SC-031）

---

### API-012: 受注詳細取得

- **メソッド:** GET
- **パス:** `/api/shipping/orders/[id]`
- **説明:** 指定した受注の詳細情報を取得する。引当状況・ピッキング状況を含む。
- **認証:** 必要（operator 以上）
- **レスポンス（成功 200）:**

```json
{
  "id": "so_01HXYZ002",
  "so_number": "SO-2026-0010",
  "status": "picking",
  "partner": {
    "id": "partner_02DEF",
    "name": "株式会社得意先",
    "code": "CUS-002"
  },
  "ordered_at": "2026-06-24T09:00:00Z",
  "requested_ship_at": "2026-06-25T15:00:00Z",
  "shipped_at": null,
  "delivery_address": "東京都港区虎ノ門1-1-1",
  "note": "時間指定: 午後",
  "lines": [
    {
      "id": "sol_01DDD",
      "item": {
        "id": "item_01XYZ",
        "code": "ITM-001",
        "name": "商品A",
        "unit": "個"
      },
      "quantity": 20,
      "allocated_quantity": 20,
      "picked_quantity": 15
    }
  ],
  "allocations": [
    {
      "id": "alloc_01EEE",
      "item_id": "item_01XYZ",
      "lot_number": "LOT-2026-001",
      "location_id": "loc_01ZONE_A_01",
      "quantity": 20
    }
  ],
  "picking_tasks": [
    {
      "id": "pt_01FFF",
      "status": "in_progress",
      "operator": { "id": "usr_01HXYZ", "name": "山田 太郎" }
    }
  ],
  "created_at": "2026-06-24T09:00:00Z",
  "updated_at": "2026-06-24T11:00:00Z"
}
```

---

### API-013: 在庫引当

- **メソッド:** POST
- **パス:** `/api/shipping/orders/[id]/allocate`
- **説明:** 受注に対して在庫の引当を行う。引当ロジックは先入先出（FIFO）または期限優先（FEFO）を選択可能。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "strategy": "FEFO",
  "force_partial": false
}
```

| フィールド | 説明 |
|-----------|------|
| `strategy` | `FIFO`（先入先出） / `FEFO`（期限優先） |
| `force_partial` | 在庫不足時に部分引当を許可するか |

- **レスポンス（成功 200）:**

```json
{
  "order_id": "so_01HXYZ002",
  "status": "allocated",
  "strategy": "FEFO",
  "allocations": [
    {
      "id": "alloc_01EEE",
      "item_id": "item_01XYZ",
      "item_name": "商品A",
      "lot_number": "LOT-2026-001",
      "expiry_date": "2027-03-31",
      "location_id": "loc_01ZONE_A_01",
      "location_code": "A-01-01",
      "quantity": 20
    }
  ],
  "shortage_lines": []
}
```

- **レスポンス（エラー 422）:**

```json
{
  "error": "在庫不足のため引当できません",
  "code": "INSUFFICIENT_STOCK",
  "details": {
    "shortage_lines": [
      {
        "item_id": "item_02ABC",
        "item_name": "商品B",
        "requested": 10,
        "available": 5
      }
    ]
  }
}
```

---

### API-014: ピッキングタスク生成

> **状態:** 後続で対応。現在のハンディ端末画面（SC-033）は、タスクを使わず API-012・API-047・API-048 で動作する。

- **メソッド:** POST
- **パス:** `/api/shipping/orders/[id]/create-picking`
- **説明:** 引当済み受注のピッキングタスクを生成する。ロケーション順に最適化したタスクリストを作成する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "operator_id": "usr_01HXYZ",
  "optimize_route": true
}
```

- **レスポンス（成功 201）:**

```json
{
  "task_id": "pt_01FFF",
  "order_id": "so_01HXYZ002",
  "operator": {
    "id": "usr_01HXYZ",
    "name": "山田 太郎"
  },
  "status": "pending",
  "items_count": 3,
  "estimated_duration_minutes": 15,
  "created_at": "2026-06-24T11:00:00Z"
}
```

- **備考:** タスク生成後にハンディ端末へプッシュ通知（WebSocket）を送信する。

---

### API-015: ピッキングタスク取得（ハンディ端末用）

> **状態:** 後続で対応。現在のハンディ端末画面（SC-033）は、タスクを使わず API-012・API-047・API-048 で動作する。

- **メソッド:** GET
- **パス:** `/api/shipping/picking/[taskId]`
- **説明:** ハンディ端末向けにピッキングタスクの詳細を取得する。ロケーション順に並び替えた作業リストを返す。
- **認証:** 必要（operator 以上）
- **レスポンス（成功 200）:**

```json
{
  "task_id": "pt_01FFF",
  "order_id": "so_01HXYZ002",
  "so_number": "SO-2026-0010",
  "status": "in_progress",
  "operator": {
    "id": "usr_01HXYZ",
    "name": "山田 太郎"
  },
  "lines": [
    {
      "id": "ptl_01GGG",
      "sequence": 1,
      "status": "pending",
      "location": {
        "id": "loc_01ZONE_A_01",
        "code": "A-01-01",
        "zone": "A",
        "aisle": "01",
        "shelf": "01"
      },
      "item": {
        "id": "item_01XYZ",
        "code": "ITM-001",
        "name": "商品A",
        "barcode": "4901234567890",
        "unit": "個"
      },
      "lot_number": "LOT-2026-001",
      "expiry_date": "2027-03-31",
      "quantity": 20,
      "picked_quantity": 0
    }
  ],
  "progress": {
    "total": 3,
    "completed": 0,
    "percentage": 0
  },
  "started_at": "2026-06-24T11:05:00Z"
}
```

---

### API-016: ピッキングスキャン

> **状態:** 後続で対応。現在のハンディ端末画面（SC-033）は、タスクを使わず API-012・API-047・API-048 で動作する。

- **メソッド:** POST
- **パス:** `/api/shipping/picking/[taskId]/scan`
- **説明:** ハンディ端末からのバーコードスキャンでピッキング実績を記録する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "line_id": "ptl_01GGG",
  "barcode": "4901234567890",
  "quantity": 20,
  "location_barcode": "LOC-A-01-01"
}
```

- **レスポンス（成功 200）:**

```json
{
  "line_id": "ptl_01GGG",
  "status": "completed",
  "picked_quantity": 20,
  "task_progress": {
    "total": 3,
    "completed": 1,
    "percentage": 33
  },
  "next_line": {
    "id": "ptl_02HHH",
    "sequence": 2,
    "location_code": "A-02-03",
    "item_name": "商品B",
    "quantity": 10
  }
}
```

- **レスポンス（エラー 400）:**

```json
{
  "error": "バーコードが一致しません",
  "code": "BARCODE_MISMATCH",
  "details": {
    "expected_barcode": "4901234567890",
    "scanned_barcode": "4901234500000"
  }
}
```

- **備考:** ピッキング完了時に WebSocket でリアルタイム進捗を配信する。

---

### API-017: 出荷確定

- **メソッド:** POST
- **パス:** `/api/shipping/orders/[id]/ship`
- **説明:** ピッキング完了後に出荷を確定する。在庫を減算し、ステータスを `shipped` に変更する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "shipped_at": "2026-06-25T14:30:00Z",
  "tracking_number": "1234-5678-9012",
  "carrier": "ヤマト運輸",
  "note": "冷蔵便"
}
```

- **レスポンス（成功 200）:**

```json
{
  "order_id": "so_01HXYZ002",
  "so_number": "SO-2026-0010",
  "status": "shipped",
  "shipped_at": "2026-06-25T14:30:00Z",
  "tracking_number": "1234-5678-9012",
  "carrier": "ヤマト運輸",
  "shipped_lines": [
    {
      "item_id": "item_01XYZ",
      "item_name": "商品A",
      "quantity": 20,
      "lot_number": "LOT-2026-001"
    }
  ]
}
```

- **備考:** 出荷確定と同時に在庫トランザクションを記録する。取消は不可（返品処理で対応）。

---

### API-055: 出荷指示の修正・キャンセル

- **メソッド:** PUT
- **パス:** `/api/shipping/[id]`
- **説明:** 出荷指示の内容を修正する（SC-031）、追跡番号だけを変更する、またはキャンセルする（F-06-06）。
- **認証:** 必要（operator 以上。ピッキング開始後のキャンセルは manager 以上）
- **リクエスト Body（内容の修正）:**

```json
{
  "orderNumber": "SHP-2026-0001",
  "customerId": "20000000-0000-0000-0000-000000000002",
  "pickingMethod": "single",
  "priority": 8,
  "requiredDate": "2026-06-30",
  "shippingCarrier": "yamato",
  "note": "割れ物",
  "lines": [
    { "itemId": "30000000-0000-0000-0000-000000000001", "orderedQty": 10 }
  ]
}
```

| フィールド | 必須 | 説明 |
|-----------|:----:|------|
| `orderNumber` | ○ | 出荷番号 |
| `pickingMethod` / `priority` | 任意 | 省略すると変更しない |
| `customerId` / `requiredDate` / `shippingCarrier` / `shipToName` / `shipToPostal` / `shipToAddress` / `shipToTel` / `note` | 任意 | 省略した項目は変更しない。`null` を指定すると空にする |
| `lines` | ○ | 修正後のすべての明細（1件以上）。元の明細は、この内容に置き換える |

- **リクエスト Body（追跡番号の変更・キャンセル）:** `status` と `trackingNumber` だけを指定する

```json
{ "status": "cancelled" }
```

| フィールド | 必須 | 説明 |
|-----------|:----:|------|
| `status` | 任意 | `cancelled` だけを指定できる。ほかの状態への変更は、API-048・API-017 が行う |
| `trackingNumber` | 任意 | 追跡番号。出荷後も訂正できる |

- **レスポンス（成功 200）:** 更新後の出荷指示
- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | `cancelled` 以外の状態を指定、`status` か `trackingNumber` と修正の内容を同時に指定、修正の内容の誤り（API-011 と同じ） |
| 403 | 権限がない、または operator がピッキング開始後にキャンセル |
| 404 | 出荷指示がない |
| 409 | 修正後の出荷番号が、同じ倉庫のほかの出荷指示と重複、他の処理と同時に更新された |
| 422 | 出荷済み・キャンセル済みの出荷指示の状態変更、ピッキングを始めた出荷指示の内容の修正、商品または取引先が自分の会社に登録されていない、戻す先の棚が無効、取り出した在庫の記録がない |

- **備考:** ピッキング開始後にキャンセルすると、取り出した在庫を、ロット・賞味期限・入荷日を変えずに元の棚へ戻す。在庫トランザクションに `ship_cancel` として記録し、明細のピッキング数は0に戻す。
- **備考:** 修正すると、明細のIDは新しくなる。修正の前に開いたピッキング画面から登録しようとすると404になり、修正前の内容のまま取り出されることはない。

---

### API-047: ピッキング候補の在庫一覧取得

- **メソッド:** GET
- **パス:** `/api/shipping/[id]/picking?lineId={明細ID}`
- **説明:** 出荷明細の品目について、ピッキングできる在庫を返す。PCのピッキング画面（SC-032）で使用する。
- **認証:** 必要（operator 以上）
- **並び順:** 期限切れでないものを先にし、期限の近い順、入荷の古い順、棚コード順。残数が0の在庫は返さない。
- **期限切れの判定:** 期限の翌日（日本時間の0時）から期限切れとする。API-048 も同じ。
- **入荷日:** `receivedDate` は、入荷日時を日本時間の日付にして返す。
- **レスポンス（成功 200）:**

```json
[
  {
    "inventoryId": "5a0c9f0e-1c7b-4c0e-9a53-0d5f4f1f2a10",
    "locationCode": "A-01-01-1",
    "lotNumber": "L001",
    "serialNumber": null,
    "expiryDate": "2027-01-31",
    "receivedDate": "2026-06-01",
    "availableQty": 10,
    "isExpired": false
  }
]
```

- **レスポンス（エラー）:** 400（明細IDの形式誤り）、404（出荷明細がない）

---

### API-048: ピッキング実績登録

- **メソッド:** POST
- **パス:** `/api/shipping/[id]/picking`
- **説明:** 選択した在庫からピッキングした数量を登録する。在庫を減算し、在庫トランザクションを記録する。全明細が完了すると、出荷指示を `packed` に変更する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "lineId": "c2b1a7de-6a0f-4f0b-8f5e-7d1f9f6f3b21",
  "inventoryId": "5a0c9f0e-1c7b-4c0e-9a53-0d5f4f1f2a10",
  "pickedQty": 10
}
```

| フィールド | 説明 |
|-----------|------|
| `lineId` | 出荷明細ID |
| `inventoryId` | 取り出す在庫のID（API-047 で取得）。棚とロットはこの在庫から決まる |
| `pickedQty` | 今回ピッキングした数量 |

- **レスポンス（成功 200）:** `pickedQty` は明細の累計ピッキング数

```json
{ "success": true, "pickedQty": 10 }
```

- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | 入力内容の形式誤り |
| 404 | 出荷明細がない、または在庫が明細の品目・倉庫と一致しない |
| 409 | 出荷済み・キャンセル済み、または在庫が同時に更新された |
| 422 | 必要数の超過、在庫不足、期限切れの在庫 |

- **備考:** 複数の在庫から取った場合、出荷明細の棚とロットには最後の分が残る。すべての内訳は在庫トランザクションで確認する。

---

### API-061: ピッキングリストの印刷

- **メソッド:** GET
- **パス:** `/api/shipping/[id]/picking-list`
- **説明:** まだピッキングしていない分のピッキングリストを、PDFで返す。内容は SC-036 のとおり。
- **認証:** 必要（operator 以上）
- **レスポンス（成功 200）:** PDF（`application/pdf`）
- **レスポンス（エラー）:** 404（出荷指示がない）、422（ピッキングが完了している、またはキャンセル済み）

---

### API-062: 納品書の印刷

- **メソッド:** GET
- **パス:** `/api/shipping/[id]/delivery-note`
- **説明:** 納品書をPDFで返す。内容は SC-036 のとおり。
- **認証:** 必要（viewer 以上）
- **レスポンス（成功 200）:** PDF（`application/pdf`）
- **レスポンス（エラー）:** 404（出荷指示がない）、422（ピッキングが完了していない、またはキャンセル済み）

---

## 在庫管理 API

### API-018: 在庫一覧取得

- **メソッド:** GET
- **パス:** `/api/inventory`
- **説明:** 現在の在庫一覧を取得する。品目・ロケーション・ロット番号でフィルタリング可能。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:**

| パラメータ | 型 | 必須 | 説明 |
|-----------|-----|------|------|
| `item_id` | string | 任意 | 品目 ID |
| `location_id` | string | 任意 | ロケーション ID |
| `lot_number` | string | 任意 | ロット番号 |
| `zone_id` | string | 任意 | ゾーン ID |
| `expiry_date_to` | string | 任意 | 賞味期限 TO |
| `page` | integer | 任意 | ページ番号 |
| `lowStockOnly` | string | 任意 | `true` は発注点以下の品目だけ、`false`（省略時）は絞り込まない。それ以外の値は400 |

- **レスポンス（成功 200）:**

```json
{
  "data": [
    {
      "id": "inv_01AAA",
      "item": {
        "id": "item_01XYZ",
        "code": "ITM-001",
        "name": "商品A",
        "unit": "個"
      },
      "location": {
        "id": "loc_01ZONE_A_01",
        "code": "A-01-01",
        "zone": "A"
      },
      "lot_number": "LOT-2026-001",
      "expiry_date": "2027-03-31",
      "quantity": 80,
      "reserved_quantity": 20,
      "available_quantity": 60,
      "received_at": "2026-06-24T11:30:00Z"
    }
  ],
  "meta": {
    "total": 150,
    "page": 1,
    "per_page": 20,
    "total_pages": 8
  }
}
```

---

### API-019: 品目別在庫サマリ取得

- **メソッド:** GET
- **パス:** `/api/inventory/summary`
- **説明:** 品目別に在庫数量を集計したサマリを返す。安全在庫との比較情報を含む。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:** `item_id`（任意）、`category_id`（任意）
- **レスポンス（成功 200）:**

```json
{
  "data": [
    {
      "item": {
        "id": "item_01XYZ",
        "code": "ITM-001",
        "name": "商品A",
        "unit": "個",
        "category": "カテゴリA"
      },
      "total_quantity": 250,
      "reserved_quantity": 40,
      "available_quantity": 210,
      "safety_stock": 100,
      "is_below_safety_stock": false,
      "lot_count": 3,
      "earliest_expiry_date": "2027-01-31"
    }
  ],
  "meta": {
    "total": 80,
    "page": 1,
    "per_page": 20,
    "total_pages": 4
  }
}
```

---

### API-020: 在庫移動

- **メソッド:** POST
- **パス:** `/api/inventory/move`
- **説明:** 指定した在庫を別のロケーションへ移動する。ロット・シリアル番号・賞味期限・入荷日を引き継ぐ。
- **認証:** 必要（operator 以上）
- **リクエスト Body:**

```json
{
  "inventoryId": "5a0c9f0e-1c7b-4c0e-9a53-0d5f4f1f2a10",
  "toLocationCode": "B-02-01-1",
  "quantity": 30,
  "note": "棚整理"
}
```

- **レスポンス（成功 200）:** `{ "success": true }`
- **レスポンス（エラー）:**

| ステータス | 条件 |
|-----------|------|
| 400 | 入力内容の形式誤り、移動元と移動先が同じ |
| 403 | 権限がない |
| 404 | 移動元の在庫がない |
| 409 | 在庫が同時に更新された |
| 422 | 有効在庫の不足、移動先の棚が存在しない・無効 |

- **備考:** 在庫履歴に、移動元のマイナスと移動先のプラスの2件を記録する。

---

### API-049: 在庫明細の検索

- **メソッド:** GET
- **パス:** `/api/inventory/detail?q={検索語}`
- **説明:** 棚単位の在庫を検索する。在庫移動画面（SC-041）で使用する。
- **認証:** 必要（viewer 以上）
- **検索条件:** 棚コード・バーコードは完全一致、商品コード・商品名は部分一致。有効在庫が1以上のものを、棚コード順に最大50件返す。
- **レスポンス（成功 200）:**

```json
[
  {
    "id": "5a0c9f0e-1c7b-4c0e-9a53-0d5f4f1f2a10",
    "itemCode": "ITM001",
    "itemName": "商品A",
    "unit": "個",
    "locationCode": "A-01-01-1",
    "lotNumber": "L001",
    "serialNumber": null,
    "expiryDate": "2027-01-31",
    "availableQty": 100
  }
]
```

---

### API-068: 出荷できる数の取得

- **メソッド:** GET
- **パス:** `/api/inventory/availability`
- **説明:** 商品ごとに、担当倉庫の在庫と、ほかの出荷指示の予定を返す。出荷指示の登録・修正画面（SC-031）の在庫不足の警告に使用する。
- **認証:** 必要（operator 以上）
- **リクエスト Query:**

| パラメータ | 必須 | 説明 |
|-----------|:----:|------|
| `itemIds` | ○ | 商品のID。カンマ区切りで1〜100件 |
| `orderId` | 任意 | 修正中の出荷指示のID。その予定を数えない |

- **レスポンス（成功 200）:** 在庫のない商品も0として返す。自分の会社にない商品は含めない

```json
[
  { "itemId": "30000000-0000-0000-0000-000000000001", "stockQty": 10, "plannedQty": 3 }
]
```

| フィールド | 説明 |
|-----------|------|
| `stockQty` | 在庫数から引当済み数を引いた数の合計。期限切れの在庫は除く（判定は API-047 と同じ） |
| `plannedQty` | 出荷済み・キャンセル済みを除く出荷指示で、まだピッキングしていない数の合計 |

- **レスポンス（エラー 400）:** `itemIds` がない、形式の誤り、100件を超えた

---

### API-021: 在庫調整

- **メソッド:** POST
- **パス:** `/api/inventory/adjust`
- **説明:** 棚卸差異・破損等による在庫数量の調整を行う。調整理由の記録が必須。
- **認証:** 必要（manager 以上）
- **リクエスト Body:**

```json
{
  "location_id": "loc_01ZONE_A_01",
  "item_id": "item_01XYZ",
  "lot_number": "LOT-2026-001",
  "quantity_after": 75,
  "reason": "棚卸差異",
  "note": "実地棚卸により数量修正"
}
```

- **レスポンス（成功 200）:**

```json
{
  "transaction_id": "txn_02JJJ",
  "type": "ADJUSTMENT",
  "item_id": "item_01XYZ",
  "lot_number": "LOT-2026-001",
  "quantity_before": 80,
  "quantity_after": 75,
  "quantity_diff": -5,
  "reason": "棚卸差異",
  "location": {
    "id": "loc_01ZONE_A_01",
    "code": "A-01-01"
  },
  "executed_at": "2026-06-24T15:00:00Z",
  "operator": { "id": "usr_02YYY", "name": "鈴木 花子" }
}
```

- **備考:** 在庫調整は監査ログに記録される。大幅な調整（差異 > 10%）は自動でアラートを生成する。

---

### API-050: 棚卸の作成

- **メソッド:** POST
- **パス:** `/api/stocktakes`
- **説明:** 対象ゾーンの在庫から棚卸明細を作成し、実施中（`in_progress`）で登録する。
- **認証:** 必要（operator 以上）
- **リクエスト Body:** `{ "zone": "A", "targetDate": "2026-06-24" }`（`zone` が null の場合は全ゾーン）
- **レスポンス（成功 201）:** `{ "id": "...", "lineCount": 60 }`
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、409（同じ棚を含む棚卸が実施中）、422（対象の在庫がない）

---

### API-051: 棚卸カウントの記録

- **メソッド:** POST
- **パス:** `/api/stocktakes/[id]/count`
- **説明:** 実棚数を記録する。帳簿数を記録時点の在庫数に更新する。確定までは何度でも記録し直せる。
- **認証:** 必要（operator 以上）
- **リクエスト Body:** `{ "lineId": "...", "countedQty": 98 }`
- **レスポンス（成功 200）:** `{ "systemQty": 100, "countedQty": 98, "difference": -2 }`
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、404（明細がない）、409（実施中ではない）

---

### API-052: 棚卸の確定

- **メソッド:** POST
- **パス:** `/api/stocktakes/[id]/complete`
- **説明:** 差異を在庫に反映し、在庫履歴（`adjust`、参照元 `stocktake`）を記録して完了にする。
- **認証:** 必要（manager 以上）
- **レスポンス（成功 200）:** `{ "success": true, "adjustedLines": 2 }`
- **レスポンス（エラー）:** 403（権限がない）、404（対象がない）、409（実施中ではない）、422（未カウントの明細がある、不足を在庫に反映できない）

---

### API-053: 棚卸の中止

- **メソッド:** POST
- **パス:** `/api/stocktakes/[id]/cancel`
- **説明:** 在庫を変更せずに棚卸を中止する。
- **認証:** 必要（manager 以上）
- **レスポンス（成功 200）:** `{ "success": true }`
- **レスポンス（エラー）:** 403（権限がない）、404（対象がない）、409（実施中ではない）

---

### API-022: 在庫トランザクション履歴取得

- **メソッド:** GET
- **パス:** `/api/inventory/transactions`
- **説明:** 在庫の入出庫・移動・調整トランザクション履歴を取得する。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:**

| パラメータ | 型 | 必須 | 説明 |
|-----------|-----|------|------|
| `item_id` | string | 任意 | 品目 ID |
| `location_id` | string | 任意 | ロケーション ID |
| `type` | string | 任意 | `RECEIVE` / `SHIP` / `MOVE` / `ADJUSTMENT` |
| `date_from` | string | 任意 | 日付 FROM |
| `date_to` | string | 任意 | 日付 TO |

- **レスポンス（成功 200）:**

```json
{
  "data": [
    {
      "id": "txn_01III",
      "type": "MOVE",
      "item": { "id": "item_01XYZ", "code": "ITM-001", "name": "商品A" },
      "lot_number": "LOT-2026-001",
      "quantity": 30,
      "quantity_diff": 0,
      "from_location": { "code": "A-01-01" },
      "to_location": { "code": "B-05-02" },
      "reference_id": null,
      "reference_type": null,
      "reason": "棚整理",
      "executed_at": "2026-06-24T14:00:00Z",
      "operator": { "name": "山田 太郎" }
    }
  ],
  "meta": {
    "total": 500,
    "page": 1,
    "per_page": 20,
    "total_pages": 25
  }
}
```

---

### API-023: アラート一覧取得

- **メソッド:** GET
- **パス:** `/api/alerts`
- **説明:** 在庫差異・期限・作業効率低下のアラートを、重要度の高い順に取得する。判定は SC-044 のとおり。
- **認証:** 必要（viewer 以上）。`low_efficiency` は manager 以上にだけ返す
- **レスポンス（成功 200）:** `target` は商品コードまたは作業者名

```json
[
  {
    "type": "expiry",
    "severity": "critical",
    "target": "ITM004",
    "message": "商品D [LOT-2026-000]: 賞味期限 期限切れ"
  },
  {
    "type": "low_efficiency",
    "severity": "warning",
    "target": "山田 太郎",
    "message": "作業効率 25.0% 低下（現在: 9/h, 基準: 12/h）"
  }
]
```

---

## ロケーション管理 API

### API-024: ロケーション一覧取得

- **状態:** 後続で対応（SC-050 はサーバー側でDBから直接取得する）

---

### API-025: ロケーション登録

- **メソッド:** POST
- **パス:** `/api/locations`
- **説明:** 新規ロケーションを登録する。
- **認証:** 必要（manager 以上）
- **リクエスト Body:**

```json
{
  "code": "A-01-02-1",
  "zone": "A",
  "aisle": "01",
  "bay": "02",
  "level": "1",
  "locationType": "picking",
  "capacityWeightG": 50000
}
```

- **レスポンス（成功 201）:** 登録したロケーション
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、409（棚コードの重複）

---

### API-026: ロケーション詳細取得

- **状態:** 後続で対応

---

### API-027: ロケーション更新

- **メソッド:** PUT
- **パス:** `/api/locations/[id]`
- **説明:** ロケーションの属性と有効・無効を更新する。棚コードは変更できない。
- **認証:** 必要（manager 以上）
- **リクエスト Body:** API-025 の `code` を除く全項目と `isActive`（boolean）
- **レスポンス（成功 200）:** 更新後のロケーション
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、404（対象がない）、422（在庫がある棚の無効化）

---

### API-028: 空きロケーション一覧取得

- **状態:** 後続で対応（入荷検品の推奨ロケーションは SC-022 のルールで決める）

---

## マスタ管理 API

### API-029: 品目一覧取得

- **メソッド:** GET
- **パス:** `/api/items`
- **説明:** 有効な品目の一覧を、コード順に取得する。`q` を指定した場合は、コードか名称が完全に一致するものを先頭にする。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:** `q`（任意: コード・名称検索）、`category`（任意）、`page`（任意）、`limit`（任意: 最大100）
- **レスポンス（成功 200）:** `{ "data": [品目], "total": 80, "page": 1, "limit": 20, "totalPages": 4 }`

---

### API-030: 品目登録

- **メソッド:** POST
- **パス:** `/api/items`
- **説明:** 新規品目マスタを登録する。
- **認証:** 必要（manager 以上）
- **リクエスト Body:**

```json
{
  "code": "ITM100",
  "name": "新商品Z",
  "nameKana": "シンショウヒンZ",
  "category": "ケーブル",
  "unit": "箱",
  "weightG": 500,
  "barcode": "4900000000001",
  "lotManaged": true,
  "expiryManaged": true,
  "reorderPoint": 50,
  "reorderQty": 100,
  "unitPrice": 980
}
```

- **レスポンス（成功 201）:** 登録した品目
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、409（商品コードの重複）

---

### API-059: 品目の一括取込

- **メソッド:** POST
- **パス:** `/api/items/import`
- **説明:** CSVの商品をまとめて登録する。列と決まりは SC-060 のとおり。1件でも誤りがあれば、1件も登録しない。
- **認証:** 必要（manager 以上）
- **リクエスト Body:** CSVファイルの内容（`Content-Type: text/csv`）
- **レスポンス（成功 201）:** `{ "count": 120 }`（登録した商品の数）
- **レスポンス（エラー）:** 400（CSVとして読めない、列の名前の誤り、行数の超過）、403（権限がない）、409（同時に同じ商品コードが登録された）、413（1MBを超えた）、422（行の誤り。`details` に行番号と内容を返す）

```json
{
  "error": "3か所に誤りがあるため、登録していません",
  "details": { "total": 3, "errors": [{ "line": 2, "message": "「単価(円)」は0以上の整数で入力してください" }] }
}
```

---

### API-031: 品目詳細取得

- **状態:** 後続で対応

---

### API-032: 品目更新

- **メソッド:** PUT
- **パス:** `/api/items/[id]`
- **説明:** 品目マスタの内容と有効・無効を更新する。商品コードは変更できない。
- **認証:** 必要（manager 以上）
- **リクエスト Body:** API-030 の `code` を除く全項目と `isActive`（boolean）
- **レスポンス（成功 200）:** 更新後の品目
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、404（対象がない）、422（在庫がある品目の無効化）

---

### API-033: 品目削除

- **状態:** 廃止。履歴を残すため削除せず、API-032 の `isActive: false` で無効化する

---

### API-034: 取引先一覧取得

- **メソッド:** GET
- **パス:** `/api/partners`
- **説明:** 有効な取引先（仕入先・得意先）の一覧を、コード順に取得する。`q` を指定した場合の並び順は、API-029 と同じ。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:** `type`（任意: `supplier` / `customer`。両方の取引先も含む）、`q`（任意: コード・名称検索）、`page`（任意）、`limit`（任意: 最大100）
- **レスポンス（成功 200）:** API-029 と同じ形式。郵便番号・住所・電話番号も含む（SC-031 で配送先に入れる）

---

### API-035: 取引先登録

- **メソッド:** POST
- **パス:** `/api/partners`
- **説明:** 新規取引先を登録する。
- **認証:** 必要（manager 以上）
- **リクエスト Body:**

```json
{
  "code": "SUP010",
  "name": "新規仕入先株式会社",
  "type": "supplier",
  "postalCode": "530-0001",
  "address": "大阪府大阪市北区1-2-3",
  "tel": "06-9876-5432",
  "email": "contact@newsupplier.example.com",
  "contactName": "担当 花子"
}
```

- **レスポンス（成功 201）:** 登録した取引先
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、409（取引先コードの重複）

---

### API-036: 取引先詳細取得

- **状態:** 後続で対応

---

### API-037: 取引先更新

- **メソッド:** PUT
- **パス:** `/api/partners/[id]`
- **説明:** 取引先マスタの内容と有効・無効を更新する。取引先コードは変更できない。
- **認証:** 必要（manager 以上）
- **リクエスト Body:** API-035 の `code` を除く全項目と `isActive`（boolean）
- **レスポンス（成功 200）:** 更新後の取引先
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、404（対象がない）、422（未完了の入荷予定・出荷指示がある取引先の無効化）

---

### API-038: 取引先削除

- **状態:** 廃止。API-037 の `isActive: false` で無効化する

---

### API-039: ユーザー一覧取得

- **状態:** 後続で対応（SC-062 はサーバー側でDBから直接取得する）

---

### API-040: ユーザー登録

- **メソッド:** POST
- **パス:** `/api/users`
- **説明:** 新規ユーザーを登録する。初期パスワードは admin が指定する。
- **認証:** 必要（admin）
- **リクエスト Body:**

```json
{
  "name": "佐藤 次郎",
  "email": "sato@example.com",
  "password": "（8〜72文字、英字・数字・記号を含む）",
  "role": "operator",
  "warehouseId": "00000000-0000-0000-0000-000000000010"
}
```

- **レスポンス（成功 201）:** 登録したユーザー（パスワードは含めない）
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、409（メールアドレスの重複）、422（プランのユーザー数上限、倉庫が存在しない）

---

### API-041: ユーザー詳細取得

- **状態:** 後続で対応

---

### API-042: ユーザー更新

- **メソッド:** PUT
- **パス:** `/api/users/[id]`
- **説明:** ユーザーの名前・ロール・担当倉庫・有効/無効を更新する。`password` を指定した場合だけパスワードも変更する。
- **認証:** 必要（admin）
- **リクエスト Body:** `name`、`role`、`warehouseId`、`isActive`、`password`（任意）
- **レスポンス（成功 200）:** 更新後のユーザー（パスワードは含めない）
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、404（対象がない）、422（自分自身のロール変更・無効化、プランのユーザー数上限、倉庫が存在しない）

---

### API-043: ユーザー削除

- **状態:** 廃止。API-042 の `isActive: false` で無効化する

---

## アカウント API

### API-057: アカウント作成

- **メソッド:** POST
- **パス:** `/api/signup`
- **説明:** 会社・倉庫・最初の管理者を登録する。フリープランで始まる。途中で失敗した場合は、何も登録しない。
- **認証:** 不要（`SIGNUP_ENABLED` で受け付けている場合だけ）
- **リクエスト Body:** `companyName`、`warehouseName`、`name`、`email`、`password`
- **レスポンス（成功 201）:** `{ "success": true }`
- **レスポンス（エラー）:** 400（形式誤り）、404（受け付けていない）、409（メールアドレスの重複）

---

### API-058: パスワード変更

- **メソッド:** PUT
- **パス:** `/api/account/password`
- **説明:** ログイン中のユーザーが、自分のパスワードを変更する。変更すると、それまでのログインはすべて無効になる。
- **認証:** 必要（viewer 以上）
- **リクエスト Body:** `currentPassword`、`newPassword`
- **レスポンス（成功 200）:** `{ "success": true }`
- **レスポンス（エラー）:** 400（形式誤り）、422（現在のパスワードの誤り、現在と同じパスワード）、429（続けて間違えたためロック中）

---

## 運営会社向け API

### API-056: 契約会社の一覧取得

- **メソッド:** GET
- **パス:** `/api/admin/clients`
- **説明:** FLOW WMS を契約している会社の一覧を、有効なユーザーと倉庫の数とともに返す。
- **認証:** 必要（運営会社の admin）
- **レスポンス（エラー）:** 403（admin ではない、または運営会社ではない）

---

### API-065: 契約会社の更新

- **メソッド:** PUT
- **パス:** `/api/admin/clients/[id]`
- **説明:** 契約会社のプラン・上限・有効/無効を更新する。ルールは SC-064 のとおり。
- **認証:** 必要（運営会社の admin）
- **リクエスト Body:** `plan`（`free` / `starter` / `growth` / `enterprise`）、`isActive`、`maxOrdersPerMonth`・`maxUsers`・`maxWarehouses`（1以上の整数。`enterprise` 以外では必須、`enterprise` では無視する）
- **レスポンス（成功 200）:** 更新後の契約会社
- **レスポンス（エラー）:** 400（形式誤り）、403（運営会社の admin ではない）、404（対象がない）、422（運営会社の無効化）

---

### API-066: 倉庫登録

- **メソッド:** POST
- **パス:** `/api/warehouses`
- **説明:** 自分の会社の倉庫を登録する。
- **認証:** 必要（admin）
- **リクエスト Body:** `code`、`name`、`address`（任意）、`tel`（任意）
- **レスポンス（成功 201）:** 登録した倉庫
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、409（コードの重複）、422（契約の倉庫数の上限）

---

### API-067: 倉庫更新

- **メソッド:** PUT
- **パス:** `/api/warehouses/[id]`
- **説明:** 倉庫の名前・住所・電話番号・有効/無効を更新する。コードは変更できない。
- **認証:** 必要（admin）
- **リクエスト Body:** `name`、`address`（任意）、`tel`（任意）、`isActive`
- **レスポンス（成功 200）:** 更新後の倉庫
- **レスポンス（エラー）:** 400（形式誤り）、403（権限がない）、404（対象がない）、422（契約の倉庫数の上限、担当者・在庫・未完了の入出荷がある倉庫の無効化）

---

## KPI・レポート API

### API-044: 当日 KPI 取得

- **メソッド:** GET
- **パス:** `/api/reports/kpi/daily`
- **説明:** 当日の主要 KPI（入荷件数・出荷件数・在庫回転率等）を取得する。日付指定でその日の KPI も取得可能。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:** `date`（任意: ISO 8601 日付。デフォルト: 当日）
- **レスポンス（成功 200）:**

```json
{
  "date": "2026-06-24",
  "receiving": {
    "orders_count": 5,
    "completed_count": 3,
    "in_progress_count": 2,
    "total_received_quantity": 350
  },
  "shipping": {
    "orders_count": 12,
    "shipped_count": 10,
    "in_progress_count": 2,
    "total_shipped_quantity": 580
  },
  "inventory": {
    "total_items": 80,
    "below_safety_stock_count": 3,
    "expiry_alert_count": 2,
    "inventory_turnover_rate": 2.5
  },
  "operations": {
    "active_operators": 4,
    "picking_tasks_completed": 8,
    "average_picking_time_minutes": 18
  },
  "generated_at": "2026-06-24T15:00:00Z"
}
```

---

### API-045: KPI 推移グラフ用データ取得

- **メソッド:** GET
- **パス:** `/api/reports/kpi/trends`
- **説明:** 指定した期間の KPI 推移データを取得する。グラフ表示用に日次または週次・月次で集計する。
- **認証:** 必要（viewer 以上）
- **リクエスト Query:**

| パラメータ | 型 | 必須 | 説明 |
|-----------|-----|------|------|
| `date_from` | string | 必須 | 開始日（ISO 8601） |
| `date_to` | string | 必須 | 終了日（ISO 8601） |
| `granularity` | string | 任意 | `daily`（デフォルト）/ `weekly` / `monthly` |
| `metrics` | string | 任意 | カンマ区切りで指定（デフォルト: 全て） |

- **レスポンス（成功 200）:**

```json
{
  "date_from": "2026-06-01",
  "date_to": "2026-06-24",
  "granularity": "daily",
  "data": [
    {
      "date": "2026-06-01",
      "receiving_count": 4,
      "shipping_count": 9,
      "inventory_turnover": 2.1,
      "picking_accuracy_rate": 0.99
    },
    {
      "date": "2026-06-02",
      "receiving_count": 6,
      "shipping_count": 11,
      "inventory_turnover": 2.3,
      "picking_accuracy_rate": 1.00
    }
  ]
}
```

---

### API-046: 作業実績レポート取得

- **メソッド:** GET
- **パス:** `/api/reports/operations`
- **説明:** 作業者別・日別の作業実績を取得する。集計ルールは SC-072 のとおり。
- **認証:** 必要（manager 以上）
- **リクエスト Query:**

| パラメータ | 型 | 必須 | 説明 |
|-----------|-----|------|------|
| `dateFrom` | string | 任意 | 開始日。省略時は、今日を含む直近30日間の初日 |
| `dateTo` | string | 任意 | 終了日。省略時は今日。期間は最長92日 |
| `userId` | string | 任意 | 作業者のID |
| `format` | string | 任意 | `csv` を指定するとCSVを返す |

- **レスポンス（成功 200）:**

```json
{
  "dateFrom": "2026-06-01",
  "dateTo": "2026-06-24",
  "workers": [
    {
      "name": "山田 太郎",
      "receivingCount": 15,
      "receivingQty": 1200,
      "pickingCount": 45,
      "pickingQty": 320,
      "picksPerHour": 11.3,
      "workingDays": 20
    }
  ],
  "days": [
    { "date": "2026-06-01", "receivingCount": 3, "pickingCount": 8 }
  ]
}
```

- **レスポンス（エラー）:** 400（日付の誤り、未来の日付、92日を超える期間）

---

### API-063: 入出荷日報取得

- **メソッド:** GET
- **パス:** `/api/reports/daily`
- **説明:** 指定した日の入出荷実績を取得する。集計ルールは SC-070 のとおり。
- **認証:** 必要（manager 以上）
- **リクエスト Query:** `date`（任意: 省略時は今日）、`format`（任意: `csv` または `pdf`）
- **レスポンス（成功 200）:**

```json
{
  "date": "2026-06-24",
  "receiving": {
    "itemCount": 8,
    "quantity": 580,
    "orders": [
      { "orderNumber": "PO-0002", "partnerName": "XYZ商事", "itemCount": 3, "quantity": 250 }
    ]
  },
  "shipping": { "itemCount": 0, "quantity": 0, "orders": [] }
}
```

- **レスポンス（エラー）:** 400（日付の誤り、未来の日付）

---

### API-064: 在庫レポート取得

- **メソッド:** GET
- **パス:** `/api/reports/inventory`
- **説明:** 指定した日の終わりの時点の在庫を、商品ごとに取得する。集計ルールは SC-071 のとおり。
- **認証:** 必要（manager 以上）
- **リクエスト Query:** `date`（任意: 省略時は今日）、`format`（任意: `csv` または `pdf`）
- **レスポンス（成功 200）:** 過去の日付では、`availableQty` と `expiringItemCount` は null

```json
{
  "date": "2026-06-24",
  "summary": {
    "itemCount": 48, "quantity": 12480, "amount": 2450000,
    "lowStockItemCount": 3, "expiringItemCount": 5
  },
  "items": [
    {
      "code": "ITM002", "name": "商品B", "unit": "個", "quantity": 30, "availableQty": 30,
      "unitPrice": 500, "amount": 15000, "warnings": ["発注点以下"]
    }
  ]
}
```

- **レスポンス（エラー）:** 400（日付の誤り、未来の日付）、422（PDFで2,000件を超える）

---

### API-054: 請求明細取得

- **メソッド:** GET
- **パス:** `/api/billing`
- **説明:** ログインユーザーの担当倉庫について、月次の請求明細を集計する。集計ルールは SC-063 のとおり。
- **認証:** 必要（manager 以上）
- **リクエスト Query:** `year`・`month`（任意: 省略時は当月）、`format`（任意: `csv` を指定するとCSVを返す）
- **レスポンス（成功 200）:**

```json
{
  "year": 2026,
  "month": 6,
  "isPartial": false,
  "storageLocationDays": 300,
  "inboundLines": 40,
  "outboundLines": 120,
  "storageFee": 3000,
  "inboundFee": 2000,
  "outboundFee": 9600,
  "total": 14600
}
```

- **レスポンス（エラー）:** 400（年月の誤り、未来の月）、403（権限がない）
- **備考:** CSVは UTF-8（BOM付き）で、項目・数量・単位・単価・金額の列を出力する。

---

## WebSocket API

### WS-001: ダッシュボードリアルタイム更新

- **エンドポイント:** `ws://host/ws/dashboard`
- **説明:** ダッシュボード画面向けに入出荷・在庫アラート等の情報をリアルタイムで配信する。
- **認証:** 接続時に `Authorization: Bearer <JWT_TOKEN>` ヘッダーまたはクエリパラメータ `?token=<JWT_TOKEN>` を付与する。
- **接続後に受信するイベント例:**

```json
{
  "event": "RECEIVING_COMPLETED",
  "timestamp": "2026-06-24T11:30:00Z",
  "data": {
    "order_id": "po_01HXYZ001",
    "po_number": "PO-2026-0001",
    "partner_name": "株式会社サプライヤー",
    "total_received_quantity": 80
  }
}
```

```json
{
  "event": "INVENTORY_ALERT",
  "timestamp": "2026-06-24T12:00:00Z",
  "data": {
    "alert_id": "alert_01KKK",
    "type": "BELOW_SAFETY_STOCK",
    "item_name": "商品C",
    "current_quantity": 45,
    "safety_stock": 100
  }
}
```

```json
{
  "event": "KPI_UPDATE",
  "timestamp": "2026-06-24T12:00:00Z",
  "data": {
    "shipping_count_today": 11,
    "receiving_count_today": 4,
    "active_operators": 5
  }
}
```

| イベント種別 | 説明 |
|------------|------|
| `RECEIVING_COMPLETED` | 入荷完了 |
| `SHIPPING_COMPLETED` | 出荷完了 |
| `INVENTORY_ALERT` | 在庫アラート発生 |
| `KPI_UPDATE` | KPI 定期更新（5分間隔） |

- **備考:** Next.js での実装は `/app/api/ws/dashboard/route.ts` に `socket.io` または ネイティブ WebSocket サーバーを使用する。

---

### WS-002: ピッキング進捗リアルタイム更新

- **エンドポイント:** `ws://host/ws/picking/[taskId]`
- **説明:** ピッキング作業の進捗をリアルタイムで配信する。管理者モニタリング画面・ハンディ端末の両方が接続可能。
- **認証:** 接続時に Bearer JWT を付与する。
- **接続後に受信するイベント例:**

```json
{
  "event": "PICKING_PROGRESS",
  "timestamp": "2026-06-24T11:10:00Z",
  "data": {
    "task_id": "pt_01FFF",
    "line_id": "ptl_01GGG",
    "status": "completed",
    "progress": {
      "total": 3,
      "completed": 1,
      "percentage": 33
    },
    "next_location": "A-02-03",
    "operator": { "id": "usr_01HXYZ", "name": "山田 太郎" }
  }
}
```

```json
{
  "event": "PICKING_COMPLETED",
  "timestamp": "2026-06-24T11:25:00Z",
  "data": {
    "task_id": "pt_01FFF",
    "order_id": "so_01HXYZ002",
    "so_number": "SO-2026-0010",
    "completed_at": "2026-06-24T11:25:00Z",
    "duration_minutes": 20,
    "operator": { "id": "usr_01HXYZ", "name": "山田 太郎" }
  }
}
```

| イベント種別 | 説明 |
|------------|------|
| `PICKING_PROGRESS` | ピッキング行完了（逐次） |
| `PICKING_COMPLETED` | タスク全完了 |
| `PICKING_ERROR` | スキャンエラー発生 |

---

## API エンドポイント一覧

| API ID | メソッド | パス | 説明 | 認証ロール |
|--------|--------|------|------|----------|
| API-001 | POST | `/api/auth/signin` | ログイン | 不要 |
| API-002 | POST | `/api/auth/signout` | ログアウト | 全ロール |
| API-003 | GET | `/api/receiving/orders` | 発注一覧取得 | operator 以上 |
| API-004 | POST | `/api/receiving/orders` | 発注登録 | operator 以上 |
| API-005 | GET | `/api/receiving/orders/[id]` | 発注詳細取得 | operator 以上 |
| API-006 | PUT | `/api/receiving/[id]` | 入荷予定の修正・キャンセル | operator 以上 |
| API-007 | POST | `/api/receiving/orders/[id]/start` | 入荷開始 | operator 以上 |
| API-008 | POST | `/api/receiving/[id]/inspect` | 入荷検品登録 | operator 以上 |
| API-009 | POST | `/api/receiving/[id]/complete` | 入荷完了（不足あり） | operator 以上 |
| API-010 | GET | `/api/shipping/orders` | 受注一覧取得 | operator 以上 |
| API-011 | POST | `/api/shipping/orders` | 受注登録 | operator 以上 |
| API-012 | GET | `/api/shipping/orders/[id]` | 受注詳細取得 | operator 以上 |
| API-013 | POST | `/api/shipping/orders/[id]/allocate` | 在庫引当 | operator 以上 |
| API-014 | POST | `/api/shipping/orders/[id]/create-picking` | ピッキングタスク生成 | operator 以上 |
| API-015 | GET | `/api/shipping/picking/[taskId]` | ピッキングタスク取得 | operator 以上 |
| API-016 | POST | `/api/shipping/picking/[taskId]/scan` | ピッキングスキャン | operator 以上 |
| API-017 | POST | `/api/shipping/orders/[id]/ship` | 出荷確定 | operator 以上 |
| API-018 | GET | `/api/inventory` | 在庫一覧取得 | viewer 以上 |
| API-019 | GET | `/api/inventory/summary` | 品目別在庫サマリ取得 | viewer 以上 |
| API-020 | POST | `/api/inventory/move` | 在庫移動 | operator 以上 |
| API-021 | POST | `/api/inventory/adjust` | 在庫調整 | manager 以上 |
| API-022 | GET | `/api/inventory/transactions` | 在庫トランザクション履歴取得 | viewer 以上 |
| API-023 | GET | `/api/alerts` | アラート一覧取得 | viewer 以上 |
| API-024 | GET | `/api/locations` | ロケーション一覧取得（後続） | viewer 以上 |
| API-025 | POST | `/api/locations` | ロケーション登録 | manager 以上 |
| API-026 | GET | `/api/locations/[id]` | ロケーション詳細取得（後続） | viewer 以上 |
| API-027 | PUT | `/api/locations/[id]` | ロケーション更新 | manager 以上 |
| API-028 | GET | `/api/locations/available` | 空きロケーション一覧取得（後続） | operator 以上 |
| API-029 | GET | `/api/items` | 品目一覧取得 | viewer 以上 |
| API-030 | POST | `/api/items` | 品目登録 | manager 以上 |
| API-031 | GET | `/api/items/[id]` | 品目詳細取得（後続） | viewer 以上 |
| API-032 | PUT | `/api/items/[id]` | 品目更新・無効化 | manager 以上 |
| API-033 | - | - | 品目削除（廃止） | - |
| API-034 | GET | `/api/partners` | 取引先一覧取得 | viewer 以上 |
| API-035 | POST | `/api/partners` | 取引先登録 | manager 以上 |
| API-036 | GET | `/api/partners/[id]` | 取引先詳細取得（後続） | viewer 以上 |
| API-037 | PUT | `/api/partners/[id]` | 取引先更新・無効化 | manager 以上 |
| API-038 | - | - | 取引先削除（廃止） | - |
| API-039 | GET | `/api/users` | ユーザー一覧取得（後続） | admin |
| API-040 | POST | `/api/users` | ユーザー登録 | admin |
| API-041 | GET | `/api/users/[id]` | ユーザー詳細取得（後続） | admin |
| API-042 | PUT | `/api/users/[id]` | ユーザー更新・無効化 | admin |
| API-043 | - | - | ユーザー削除（廃止） | - |
| API-044 | GET | `/api/reports/kpi/daily` | 当日 KPI 取得 | viewer 以上 |
| API-045 | GET | `/api/reports/kpi/trends` | KPI 推移グラフ用データ取得 | viewer 以上 |
| API-046 | GET | `/api/reports/operations` | 作業実績レポート取得・CSV出力 | manager 以上 |
| API-047 | GET | `/api/shipping/[id]/picking` | ピッキング候補の在庫一覧取得 | operator 以上 |
| API-048 | POST | `/api/shipping/[id]/picking` | ピッキング実績登録 | operator 以上 |
| API-049 | GET | `/api/inventory/detail` | 在庫明細の検索 | viewer 以上 |
| API-050 | POST | `/api/stocktakes` | 棚卸の作成 | operator 以上 |
| API-051 | POST | `/api/stocktakes/[id]/count` | 棚卸カウントの記録 | operator 以上 |
| API-052 | POST | `/api/stocktakes/[id]/complete` | 棚卸の確定 | manager 以上 |
| API-053 | POST | `/api/stocktakes/[id]/cancel` | 棚卸の中止 | manager 以上 |
| API-054 | GET | `/api/billing` | 請求明細取得・CSV出力 | manager 以上 |
| API-055 | PUT | `/api/shipping/[id]` | 出荷指示の修正・キャンセル | operator 以上（ピッキング開始後のキャンセルは manager 以上） |
| API-056 | GET | `/api/admin/clients` | 契約会社の一覧取得 | 運営会社の admin |
| API-057 | POST | `/api/signup` | アカウント作成 | 不要 |
| API-058 | PUT | `/api/account/password` | パスワード変更 | viewer 以上 |
| API-059 | POST | `/api/items/import` | 品目の一括取込（CSV） | manager 以上 |
| API-060 | POST | `/api/receiving/import` | 入荷予定の一括取込（CSV） | operator 以上 |
| API-061 | GET | `/api/shipping/[id]/picking-list` | ピッキングリストの印刷（PDF） | operator 以上 |
| API-062 | GET | `/api/shipping/[id]/delivery-note` | 納品書の印刷（PDF） | viewer 以上 |
| API-063 | GET | `/api/reports/daily` | 入出荷日報取得・CSV/PDF出力 | manager 以上 |
| API-064 | GET | `/api/reports/inventory` | 在庫レポート取得・CSV/PDF出力 | manager 以上 |
| API-065 | PUT | `/api/admin/clients/[id]` | 契約会社のプラン・上限の更新 | 運営会社の admin |
| API-066 | POST | `/api/warehouses` | 倉庫登録 | admin |
| API-067 | PUT | `/api/warehouses/[id]` | 倉庫更新・無効化 | admin |
| API-068 | GET | `/api/inventory/availability` | 出荷できる数の取得 | operator 以上 |
| WS-001 | WS | `ws://host/ws/dashboard` | ダッシュボードリアルタイム更新 | 全ロール |
| WS-002 | WS | `ws://host/ws/picking/[taskId]` | ピッキング進捗リアルタイム更新 | operator 以上 |
