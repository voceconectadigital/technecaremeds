/**
 * O papel da aplicação só tem o privilégio que o código usa (migration 0095, IT-SEC-09).
 *
 * A lista é fechada de propósito: migration nova que conceda DELETE precisa passar por aqui.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { newId, buildContext, PERMISSION_KEYS } from '@aurora/domain';
import { createTestDatabase, seedOrganization, type TestDatabase } from '../testing/harness';
import { withTenant } from '../client';
import { assertAppRoleIsSafe, inspectCurrentRole } from '../guards';

const APAGA = [
  'asset_identifiers',
  'fact_work_order',
  'membership_permission_overrides',
  'membership_registrations',
  'membership_roles',
  'quote_items',
  'role_permissions',
  'store_item_customers',
  'team_members',
];

const ids = { organizationId: newId(), userId: newId(), membershipId: newId() };
const ctx = buildContext({
  organizationId: ids.organizationId,
  actorId: ids.userId,
  membershipId: ids.membershipId,
  requestId: 'privilegios',
  permissions: PERMISSION_KEYS,
});
let t: TestDatabase;

beforeAll(async () => {
  t = await createTestDatabase();
  await seedOrganization(t, ids, {
    slug: 'priv',
    name: 'Privilégios',
    email: 'dona@priv.test',
    userName: 'Dona',
  });
}, 90_000);

afterAll(async () => {
  await t?.close();
});

describe('privilégios de aurora_app', () => {
  it('DELETE só nas tabelas em que o código apaga', async () => {
    const linhas = await t.raw(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'aurora' AND c.relkind IN ('r', 'p')
          AND has_table_privilege('aurora_app', c.oid, 'DELETE')
        ORDER BY 1`
    );
    expect(linhas.map((l) => l.relname)).toEqual(APAGA);
  });

  it.each(['organizations', 'memberships', 'documents', 'document_signatures', 'quote_status_history'])(
    'apagar de %s é recusado pelo banco, mesmo dentro da própria organização',
    async (tabela) => {
      await expect(withTenant(t.db, ctx, (s) => s.query(`DELETE FROM aurora.${tabela}`))).rejects.toThrow(
        /permission denied/i
      );
    }
  );

  it.each(['quote_status_history', 'document_status_history'])(
    '%s não se altera: nem pela aplicação, nem pelo dono do banco',
    async (tabela) => {
      await expect(
        withTenant(t.db, ctx, (s) => s.query(`UPDATE aurora.${tabela} SET note = 'x'`))
      ).rejects.toThrow(/permission denied/i);
      const [g] = await t.raw(`SELECT tgenabled FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal`, [
        `${tabela}_append_only`,
      ]);
      expect(g?.tgenabled).toBe('O');
    }
  );
});

describe('a API não sobe com login que herda papel privilegiado', () => {
  const comLogin = async <T>(papeis: string[], fn: () => Promise<T>): Promise<T> => {
    await t.raw(`CREATE ROLE login_de_teste NOLOGIN`);
    for (const p of papeis) await t.raw(`GRANT ${p} TO login_de_teste`);
    await t.raw(`SET ROLE login_de_teste`);
    try {
      return await fn();
    } finally {
      await t.raw(`RESET ROLE`);
      await t.raw(`DROP ROLE login_de_teste`);
    }
  };

  it('só aurora_app: sobe', async () => {
    const papel = await comLogin(['aurora_app'], () => assertAppRoleIsSafe(t.admin));
    expect(papel).toMatchObject({ role: 'login_de_teste', inherited: [] });
  });

  it.each(['aurora_owner', 'aurora_migrator', 'aurora_auth', 'aurora_identity', 'aurora_scheduler'])(
    'com %s: recusa e diz qual',
    async (papel) => {
      await comLogin(['aurora_app', papel], async () => {
        await expect(assertAppRoleIsSafe(t.admin)).rejects.toThrow(papel);
        expect((await inspectCurrentRole(t.admin)).inherited).toContain(papel);
      });
    }
  );
});
