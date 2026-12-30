import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const CONTAINER = 'flow-wms-test-db';
const SCHEMA_PATH = path.join(process.cwd(), 'db/schema.sql');
const STARTUP_TIMEOUT_MS = 60_000;

function docker(args: string[], input?: string): string {
  return execFileSync('docker', args, { input, encoding: 'utf8', stdio: 'pipe' }).trim();
}

// 起動の途中で一時的に動くDBはTCPを受け付けないため、TCPでつながるまで待つ
async function waitForDatabase(): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  for (;;) {
    try {
      docker(['exec', CONTAINER, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']);
      return;
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

// テスト専用のDBを起動する。接続先は必ずこのコンテナに置き換えるため、開発用のDBには接続しない
export default async function globalSetup(): Promise<void> {
  try {
    docker(['info']);
  } catch {
    throw new Error('APIのテストにはDockerが必要です。Dockerを起動してから実行してください');
  }

  // 前回の実行が途中で止まった場合に残ったコンテナを片付ける
  docker(['rm', '-f', CONTAINER]);
  docker([
    'run', '-d', '--rm', '--name', CONTAINER,
    '-e', 'POSTGRES_PASSWORD=test', '-p', '127.0.0.1::5432',
    '--tmpfs', '/var/lib/postgresql/data',
    'postgres:16-alpine', '-c', 'fsync=off', '-c', 'max_connections=200',
  ]);

  await waitForDatabase();
  docker(
    ['exec', '-i', CONTAINER, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-q', '-v', 'ON_ERROR_STOP=1'],
    readFileSync(SCHEMA_PATH, 'utf8'),
  );

  const address = docker(['port', CONTAINER, '5432/tcp']).split('\n')[0];
  process.env.DATABASE_URL = `postgres://postgres:test@${address}/postgres`;
}
