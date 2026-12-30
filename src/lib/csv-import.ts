import { NextResponse, type NextRequest } from 'next/server';
import { apiError, BusinessError } from '@/lib/api-helpers';
import { CsvFormatError } from '@/lib/utils/csv';
import { MAX_IMPORT_BYTES, type ImportError } from '@/lib/utils/csv-import';

const MAX_SHOWN_ERRORS = 50;

// 行ごとの誤り。トランザクション内で投げると、1件も登録しない
export class ImportRowsError extends Error {
  constructor(readonly errors: ImportError[]) {
    super();
  }
}

export function assertNoImportErrors(errors: ImportError[]): void {
  if (errors.length > 0) throw new ImportRowsError(errors);
}

export async function readCsvBody(req: NextRequest): Promise<Uint8Array> {
  const tooLarge = new BusinessError('ファイルが大きすぎます。1MBまでに分けてください', 413);
  if (Number(req.headers.get('content-length')) > MAX_IMPORT_BYTES) throw tooLarge;
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_IMPORT_BYTES) throw tooLarge;
  return bytes;
}

// 取込の誤りをAPIのエラー応答に変換する。取込の誤りでなければ null
export function toImportErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof CsvFormatError) return apiError(err.message, 400);
  if (!(err instanceof ImportRowsError)) return null;

  const total = err.errors.length;
  const errors = err.errors.toSorted((a, b) => a.line - b.line).slice(0, MAX_SHOWN_ERRORS);
  return apiError(`${total}か所に誤りがあるため、登録していません`, 422, { total, errors });
}
