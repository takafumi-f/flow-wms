'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';

export interface MasterField {
  name: string;
  label: string;
  type: 'text' | 'number' | 'email' | 'password' | 'checkbox' | 'select';
  isRequired?: boolean;
  isFixedAfterCreate?: boolean; // 登録後は変更できない項目
  maxLength?: number;
  min?: number;
  options?: { value: string; label: string }[];
  defaultValue?: string | boolean;
  hint?: string;
  presets?: Record<string, Record<string, string>>; // 選んだ値に合わせて、ほかの欄に入れる値
}

export type MasterValues = Record<string, string | number | boolean | null>;

export interface MasterRow {
  id: string;
  label: string;
  isActive: boolean;
  cells: ReactNode[];
  values: MasterValues;
}

interface MasterManagerProps {
  title: string;
  endpoint: string;
  headers: string[];
  rows: MasterRow[];
  fields: MasterField[];
  note?: string;
  canCreate?: boolean;
  search?: { placeholder: string; q: string; showInactive: boolean; limit: number };
}

type FormValues = Record<string, string | boolean>;

function toFormValues(fields: MasterField[], values?: MasterValues): FormValues {
  return Object.fromEntries(
    fields.map((f) => {
      if (!values) return [f.name, f.defaultValue ?? (f.type === 'checkbox' ? false : '')];
      const value = values[f.name];
      return [f.name, f.type === 'checkbox' ? value === true : String(value ?? '')];
    }),
  );
}

// マスタの一覧と、登録・編集の入力欄をまとめた画面部品
export function MasterManager({
  title,
  endpoint,
  headers,
  rows,
  fields,
  note,
  canCreate = true,
  search,
}: MasterManagerProps) {
  const router = useRouter();
  const formRef = useRef<HTMLDivElement>(null);
  // null: 入力欄を閉じている / 'new': 新規登録 / それ以外: 編集中の行
  const [editing, setEditing] = useState<MasterRow | 'new' | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [isActive, setIsActive] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState('');

  const isNew = editing === 'new';

  function open(target: MasterRow | 'new') {
    setEditing(target);
    setValues(toFormValues(fields, target === 'new' ? undefined : target.values));
    setIsActive(target === 'new' ? true : target.isActive);
    setError('');
    setFieldErrors({});
    setMessage('');
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: 'nearest' }));
  }

  function buildPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = isNew ? {} : { isActive };
    for (const field of fields) {
      if (!isNew && field.isFixedAfterCreate) continue;
      const value = values[field.name];
      if (typeof value === 'boolean') payload[field.name] = value;
      // 未入力の項目は送らない
      else if (value.trim() === '') continue;
      else payload[field.name] = field.type === 'number' ? Number(value) : value;
    }
    return payload;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError('');
    setFieldErrors({});
    setIsLoading(true);
    try {
      const res = await fetch(isNew ? endpoint : `${endpoint}/${(editing as MasterRow).id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? '保存に失敗しました');
        setFieldErrors(data?.details?.fieldErrors ?? {});
        return;
      }
      setEditing(null);
      setMessage(isNew ? '登録しました' : `「${(editing as MasterRow).label}」を更新しました`);
      router.refresh();
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  function renderField(field: MasterField) {
    const id = `field-${field.name}`;
    const isRequired = field.isRequired && (isNew || field.type !== 'password');
    const label = `${field.label}${isRequired ? ' *' : ''}`;
    const fieldError = fieldErrors[field.name]?.[0];
    const value = values[field.name];

    if (field.type === 'checkbox') {
      return (
        <label key={field.name} className="flex items-center gap-2 self-end py-2 text-sm text-gray-700">
          <input
            id={id}
            type="checkbox"
            checked={value === true}
            onChange={(e) => setValues({ ...values, [field.name]: e.target.checked })}
          />
          {field.label}
        </label>
      );
    }
    if (field.type === 'select') {
      return (
        <Select
          key={field.name}
          id={id}
          label={label}
          value={value as string}
          onChange={(e) => setValues({
            ...values, ...field.presets?.[e.target.value], [field.name]: e.target.value,
          })}
          options={field.options ?? []}
          required={isRequired}
          error={fieldError}
        />
      );
    }
    return (
      <div key={field.name}>
        <Input
          id={id}
          label={label}
          type={field.type}
          value={value as string}
          onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
          required={isRequired}
          disabled={!isNew && field.isFixedAfterCreate}
          maxLength={field.maxLength}
          min={field.min}
          step={field.type === 'number' ? 1 : undefined}
          autoComplete={field.type === 'password' ? 'new-password' : 'off'}
          error={fieldError}
        />
        {field.hint && <p className="mt-1 text-xs text-gray-500">{field.hint}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
        {canCreate && (
          <Button size="sm" onClick={() => open('new')} disabled={isLoading}>＋ 新規登録</Button>
        )}
      </div>
      {note && <p className="text-sm text-gray-600">{note}</p>}

      {message && (
        <p role="status" className="text-sm text-green-700 bg-green-50 rounded-md px-3 py-2">{message}</p>
      )}

      {editing && (
        <Card ref={formRef}>
          <CardHeader>
            <CardTitle>{isNew ? '新規登録' : `編集: ${editing.label}`}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {fields.map(renderField)}
                {!isNew && (
                  <label className="flex items-center gap-2 self-end py-2 text-sm text-gray-700">
                    <input
                      id="field-isActive"
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                    />
                    有効
                  </label>
                )}
              </div>
              {error && (
                <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
              )}
              <div className="flex gap-3">
                <Button type="submit" isLoading={isLoading}>{isNew ? '登録' : '更新'}</Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditing(null)}
                  disabled={isLoading}
                >
                  キャンセル
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {search && (
        <form method="get" className="flex flex-wrap items-center gap-3">
          <div className="w-80">
            <Input
              id="master-search"
              name="q"
              aria-label="検索"
              placeholder={search.placeholder}
              defaultValue={search.q}
              autoComplete="off"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" name="inactive" value="1" defaultChecked={search.showInactive} />
            無効も表示
          </label>
          <Button type="submit" variant="secondary">検索</Button>
        </form>
      )}
      {search && rows.length === search.limit && (
        <p className="text-sm text-gray-600">
          先頭の{search.limit}件を表示しています。見つからない場合は検索で絞り込んでください。
        </p>
      )}

      <Card>
        <Table>
          <Thead>
            <Tr>
              {headers.map((h) => <Th key={h}>{h}</Th>)}
              <Th>状態</Th>
              <Th></Th>
            </Tr>
          </Thead>
          <Tbody>
            {rows.length === 0 ? (
              <Tr>
                <Td colSpan={headers.length + 2} className="text-center text-gray-400 py-8">
                  該当するデータがありません
                </Td>
              </Tr>
            ) : (
              rows.map((row) => (
                <Tr
                  key={row.id}
                  className={editing !== 'new' && editing?.id === row.id ? 'bg-blue-50' : ''}
                >
                  {row.cells.map((cell, i) => <Td key={headers[i]}>{cell}</Td>)}
                  <Td>
                    <Badge variant={row.isActive ? 'success' : 'default'} className="whitespace-nowrap">
                      {row.isActive ? '有効' : '無効'}
                    </Badge>
                  </Td>
                  <Td>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="whitespace-nowrap"
                      onClick={() => open(row)}
                      disabled={isLoading}
                    >
                      編集
                    </Button>
                  </Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Card>
    </div>
  );
}
