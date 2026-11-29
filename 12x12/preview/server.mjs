import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = process.env.PREVIEW_PORT || '4191';
const tempDatabase = process.env.PREVIEW_DB_PATH ? null : await mkdtemp(join(tmpdir(), '12x12-storefront-preview-'));
const database = tempDatabase ? join(tempDatabase, 'accounts.sqlite') : resolve(process.env.PREVIEW_DB_PATH);
const server = spawn(process.execPath, ['scripts/serve.mjs', '--host', '127.0.0.1', '--port', port], {
  cwd: root,
  env: { NODE_ENV: 'development', APEX_DB_PATH: database },
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());
try {
  const [code] = await once(server, 'exit');
  process.exitCode = code ?? 0;
} finally {
  if (tempDatabase) await rm(tempDatabase, { recursive: true, force: true });
}
