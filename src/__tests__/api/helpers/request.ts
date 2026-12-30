import { NextRequest } from 'next/server';
import sql from '@/lib/db';

export type Handler = (
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) => Promise<Response>;

// JSONの本文。項目はAPIごとに違うため、型は決めない
type JsonBody = Awaited<ReturnType<Response['json']>>;

interface CallOptions {
  id?: string;
  query?: Record<string, string>;
  body?: unknown;
  file?: BodyInit; // JSONではない本文
  headers?: Record<string, string>;
}

// APIを呼び出し、状態コードとJSONの本文を返す
export async function call(
  handler: Handler,
  options: CallOptions = {},
): Promise<{ status: number; body: JsonBody }> {
  const res = await callRaw(handler, options);
  return { status: res.status, body: await res.json() };
}

export function callRaw(
  handler: Handler,
  { id = '', query = {}, body, file, headers = {} }: CallOptions = {},
): Promise<Response> {
  const url = `http://localhost/?${new URLSearchParams(query)}`;
  const content = file ?? (body === undefined ? undefined : JSON.stringify(body));
  const init = content === undefined ? { headers } : { method: 'POST', body: content, headers };
  return handler(new NextRequest(url, init), { params: Promise.resolve({ id }) });
}

const BLOCK_TIMEOUT_MS = 3_000;

// 指定した接続のロックが空くのを、count 件の処理が待つまで待つ（別の処理を挟んで待つものも数える）
async function waitUntilBlocked(pid: number, count: number): Promise<void> {
  const deadline = Date.now() + BLOCK_TIMEOUT_MS;
  for (;;) {
    const waiting = await sql`
      WITH RECURSIVE blocked AS (
        SELECT ${pid}::int AS pid
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN blocked b ON b.pid = ANY(pg_blocking_pids(a.pid))
      )
      SELECT pid FROM blocked WHERE pid <> ${pid}
    `;
    if (waiting.length >= count) return;
    if (Date.now() > deadline) throw new Error('処理が、押さえた行のロックを待たずに終わりました');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

// 同じ瞬間に行われた操作を再現する。操作が取り合う行を先に押さえ、すべての操作が待ち状態になって
// から放す（単に並べて呼ぶだけでは、1つ目が終わってから2つ目が始まり、確認にならない）。
// 操作は渡した順に進む。応答の状態コードを同じ順で返す
export async function callAtOnce(
  target: { table: string; id: string },
  ...operations: (() => Promise<{ status: number }>)[]
): Promise<number[]> {
  const running: Promise<{ status: number }>[] = [];
  await sql.begin(async (tx) => {
    const [{ pid }] = await tx`SELECT pg_backend_pid() AS pid`;
    await tx`SELECT 1 FROM ${tx(target.table)} WHERE id = ${target.id} FOR UPDATE`;
    for (const operation of operations) {
      running.push(operation());
      await waitUntilBlocked(pid, running.length);
    }
  });
  return (await Promise.all(running)).map((r) => r.status);
}

// アプリの時計を固定する。DBの NOW() は変わらない
export function freezeTime(iso: string): void {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate',
      'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout',
    ],
  });
}

// サーバー側のエラーが起きることを確認するテストで、ログの表示を止める
export function muteErrorLog(): void {
  jest.spyOn(console, 'error').mockImplementation(() => {});
}
