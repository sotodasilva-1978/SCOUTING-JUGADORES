import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const CLIENT_A = '00000000-0000-0000-0000-000000000001';
const CLIENT_B = '00000000-0000-0000-0000-000000000002';
const input = {
  clubId: CLIENT_A, email: 'nuevo@test.invalid', password: 'Temporal123!',
  fullName: 'Usuario nuevo', role: 'SCOUT', categoryIds: [], canPrint: false,
};
type Scenario = { role?: string; active?: boolean; authenticated?: boolean; exists?: boolean; profileError?: boolean };

async function handler(scenario: Scenario = {}, functionName = 'admin-create-user') {
  const calls: { created: number; deleted: number; resets: number; profiles: Record<string, unknown>[] } = { created: 0, deleted: 0, resets: 0, profiles: [] };
  let serve: (request: Request) => Promise<Response>;
  const caller = {
    auth: { getUser: async () => ({ data: { user: scenario.authenticated === false ? null : { id: 'actor' } }, error: null }) },
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({
        data: { role: scenario.role || 'ADMIN', active: scenario.active ?? true, club_id: CLIENT_A }, error: null,
      }) }) }),
    }),
  };
  const admin = {
    auth: { admin: {
      createUser: async () => {
        calls.created++;
        return scenario.exists ? { data: {}, error: { message: 'Ya existe' } } : { data: { user: { id: 'nuevo' } }, error: null };
      },
      deleteUser: async () => { calls.deleted++; return { error: null }; },
      updateUserById: async () => { calls.resets++; return { error: null }; },
    } },
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { id: CLIENT_A }, error: null }) }) }),
      insert: async (row: Record<string, unknown>) => {
        calls.profiles.push(row);
        return { error: scenario.profileError ? { message: 'Limite alcanzado' } : null };
      },
    }),
  };
  const source = (await readFile(new URL(`../supabase/functions/${functionName}/index.ts`, import.meta.url), 'utf8'))
    .replace("import { createClient } from 'npm:@supabase/supabase-js@2';", '');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  vm.runInNewContext(js, {
    Deno: {
      env: { get: (name: string) => name === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service' : 'anon' },
      serve: (callback: typeof serve) => { serve = callback; },
    },
    createClient: (_url: string, key: string) => key === 'service' ? admin : caller,
    Request, Response, console: { error: () => undefined },
  });
  return { calls, invoke: (body: Record<string, unknown> = input) => serve(new Request('https://function.test', {
    method: 'POST', headers: { Authorization: 'Bearer session', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })) };
}

test('crear usuarios rechaza sesiones invalidas, inactivas y roles no administrativos', async () => {
  for (const scenario of [{ authenticated: false }, { active: false }, { role: 'SCOUT' }]) {
    const fn = await handler(scenario);
    assert.ok([401,403].includes((await fn.invoke()).status));
    assert.equal(fn.calls.created, 0);
  }
});

test('un ADMIN no puede crear usuarios en otro cliente ni un SUPERADMIN', async () => {
  const fn = await handler();
  assert.equal((await fn.invoke({ ...input, clubId: CLIENT_B })).status, 403);
  assert.equal((await fn.invoke({ ...input, role: 'SUPERADMIN' })).status, 400);
  assert.equal(fn.calls.created, 0);
});

test('SUPERADMIN conserva la gestion de todos los clientes', async () => {
  const fn = await handler({ role: 'SUPERADMIN' });
  assert.equal((await fn.invoke({ ...input, clubId: CLIENT_B })).status, 200);
  assert.equal(fn.calls.profiles[0].club_id, CLIENT_B);
});

test('la creacion valida fija propietario y rol exclusivamente en servidor', async () => {
  const fn = await handler();
  assert.equal((await fn.invoke()).status, 200);
  assert.equal(fn.calls.created, 1);
  assert.equal(fn.calls.profiles[0].club_id, CLIENT_A);
  assert.equal(fn.calls.profiles[0].role, 'SCOUT');
  assert.equal(fn.calls.profiles[0].user_id, 'nuevo');
});

test('no se apropia de cuentas existentes y limpia la cuenta si el perfil falla', async () => {
  const existing = await handler({ exists: true });
  assert.equal((await existing.invoke()).status, 400);
  assert.equal(existing.calls.profiles.length, 0);
  assert.equal(existing.calls.deleted, 0);
  const failed = await handler({ profileError: true });
  assert.equal((await failed.invoke()).status, 400);
  assert.equal(failed.calls.deleted, 1);
});

test('restablecer contrasenas requiere un SUPERADMIN activo', async () => {
  for (const scenario of [{ role: 'ADMIN' }, { role: 'SUPERADMIN', active: false }]) {
    const fn = await handler(scenario, 'admin-reset-password');
    assert.notEqual((await fn.invoke({ userId: 'target', newPassword: 'Temporal123!' })).status, 200);
    assert.equal(fn.calls.resets, 0);
  }
  const active = await handler({ role: 'SUPERADMIN' }, 'admin-reset-password');
  assert.equal((await active.invoke({ userId: 'target', newPassword: 'Temporal123!' })).status, 200);
  assert.equal(active.calls.resets, 1);
});
