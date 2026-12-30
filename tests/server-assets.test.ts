import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

async function getAvailablePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  server.close();
  await once(server, 'close');
  return address.port;
}

test('los imports de imagen en desarrollo se sirven como módulos JavaScript', async t => {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const port = await getAvailablePort();
  const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd,
    env: { ...process.env, NODE_ENV: 'development', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  server.stderr.setEncoding('utf8').on('data', chunk => { output += chunk; });

  t.after(async () => {
    if (server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 10000;
  let healthResponse: Response | undefined;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`El servidor terminó al iniciar:\n${output}`);
    try {
      healthResponse = await fetch(`${baseUrl}/api/health`);
      if (healthResponse.ok) break;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  assert.equal(healthResponse?.status, 200, `El servidor no respondió:\n${output}`);

  const assetResponse = await fetch(`${baseUrl}/assets/COTOGRANDE.jpg?import`);
  assert.equal(assetResponse.status, 200);
  assert.match(assetResponse.headers.get('content-type') ?? '', /javascript/);
  assert.match(await assetResponse.text(), /export default/);
});