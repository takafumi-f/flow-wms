'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { toCsv } from '@/lib/utils/csv';

interface CsvImportProps {
  title: string;
  endpoint: string;
  templateName: string;
  columns: { header: string; hint: string; isRequired?: boolean }[];
  unit: string; // 登録した数の数え方（例: 件の商品）
}

interface RowErrors {
  total: number;
  errors: { line: number; message: string }[];
}

// CSVの一括取込。ボタンを押すと取込欄を開く
export function CsvImport({ title, endpoint, templateName, columns, unit }: CsvImportProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [rowErrors, setRowErrors] = useState<RowErrors | null>(null);

  function clearResult() {
    setMessage('');
    setError('');
    setRowErrors(null);
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([toCsv([columns.map((c) => c.header)])], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = templateName;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    clearResult();
    setIsLoading(true);
    try {
      const res = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: file,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? '取り込みに失敗しました');
        setRowErrors(data?.details ?? null);
        return;
      }
      setMessage(`${data.count.toLocaleString('ja-JP')}${unit}を登録しました`);
      setIsOpen(false);
      setFile(null);
      router.refresh();
    } catch {
      // 選んだ後にファイルを保存し直すと、ブラウザーが読み取れなくなる
      setError('ファイルを送信できませんでした。ファイルを選び直してください');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={isOpen}
          disabled={isLoading}
          onClick={() => { setIsOpen(!isOpen); setFile(null); clearResult(); }}
        >
          CSV取込
        </Button>
      </div>
      {message && (
        <p role="status" className="text-sm text-green-700 bg-green-50 rounded-md px-3 py-2">{message}</p>
      )}
      {isOpen && (
        <Card>
          <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-sm text-gray-600">
                1行目に列の名前を書いたCSVを選んでください（2,000行、1MBまで）。1か所でも誤りがあれば、1件も登録しません。
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="CSVファイル"
                  required
                  className="text-sm"
                  onChange={(e) => { setFile(e.target.files?.[0] ?? null); clearResult(); }}
                />
                <Button type="submit" isLoading={isLoading} disabled={!file}>取り込む</Button>
                <Button type="button" variant="ghost" onClick={downloadTemplate}>ひな形をダウンロード</Button>
              </div>
              {error && (
                <div role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
                  <p>{error}</p>
                  {rowErrors && (
                    <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto">
                      {rowErrors.errors.map(({ line, message: text }) => (
                        <li key={`${line}-${text}`}>{line}行目: {text}</li>
                      ))}
                      {rowErrors.total > rowErrors.errors.length && (
                        <li>ほか{rowErrors.total - rowErrors.errors.length}か所</li>
                      )}
                    </ul>
                  )}
                </div>
              )}
              <details className="text-sm text-gray-600">
                <summary className="cursor-pointer">列の説明</summary>
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {columns.map((c) => (
                    <li key={c.header}>
                      <span className="font-medium">{c.header}</span>
                      {c.isRequired && <span className="text-red-600">（必須）</span>}: {c.hint}
                    </li>
                  ))}
                </ul>
              </details>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
