/**
 * Aurora — `npm run admin:criar` executado de verdade, contra um PostgreSQL real.
 *
 * A falha crítica de 22/12/2026 morava no COMANDO, e não numa função: dar senha a
 * um técnico o promovia a administrador. Por isso a prova roda o comando inteiro,
 * em outro processo, como quem opera. Sem `AURORA_TEST_PG_URL` a suíte é pulada.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { newId, buildContext, PERMISSION_KEYS } from '@aurora/domain';
import { pgPoolAdapter } from '../adapters';
import { withTenant } from '../client';
import { migrate } from '../migrator';
import { syncPermissionCatalog } from '../rbac';
import { syncCatalogDefinitions } from '../catalogs';
import { provisionOrganizationBaseline } from '../provisioning';
import { inviteMember } from '../memberships';

const URL = process.env.AURORA_TEST_PG_URL;
const RAIZ = resolve(import.meta.dirname, '../../../..');
const SENHA = 'uma frase longa de teste 42';

const ORG = newId();
const SLUG = `criar-${ORG.slice(-12)}`;
const TECNICO = `tecnico@${SLUG}.test`;

let pool: Pool;

/** Roda o comando com a senha pela entrada padrão, como na automação. */
function comando(...argumentos: string[]): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((pronto, falhou) => {
    const p = spawn(process.execPath, ['tools/admin/criar.mjs', '--senha-stdin', ...argumentos], {
      cwd: RAIZ,
      env: { ...process.env, DATABASE_URL: URL, AURORA_AMBIENTE: 'teste' },
    });
    let saida = '';
    p.stdout.on('data', (d) => (saida += d));
    p.stderr.on('data', (d) => (saida += d));
    p.on('error', falhou);
    p.on('close', (codigo) => pronto({ codigo, saida }));
    // O comando pode recusar e encerrar antes de ler a senha.
    p.stdin.on('error', () => undefined);
    p.stdin.end(`${SENHA}\n`);
  });
}

/** Tudo o que define o acesso da pessoa, menos a senha. */
async function acesso(email: string) {
  const { rows } = await pool.query(
    `SELECT u.name, u.status::text AS usuario, m.id, m.organization_id, m.status::text AS vinculo, m.is_owner,
            s.customer_scope::text AS cliente, s.location_scope::text AS setor,
            (SELECT array_agg(r.key ORDER BY r.key)
               FROM aurora.membership_roles mr JOIN aurora.roles r ON r.id = mr.role_id
              WHERE mr.membership_id = m.id) AS papeis
       FROM aurora.users u
       JOIN aurora.memberships m ON m.user_id = u.id
       LEFT JOIN aurora.membership_scopes s ON s.membership_id = m.id
      WHERE u.email = $1`,
    [email]
  );
  return rows;
}

async function temSenha(email: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM aurora.user_credentials c JOIN aurora.users u ON u.id = c.user_id WHERE u.email = $1`,
    [email]
  );
  return rows.length > 0;
}

describe.skipIf(!URL)('admin:criar contra PostgreSQL real', () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: URL, max: 2 });
    const dono = pgPoolAdapter(pool, null);
    await migrate(dono);
    await syncPermissionCatalog(dono);
    await syncCatalogDefinitions(dono);
    await pool.query(`INSERT INTO aurora.organizations (id, slug, name) VALUES ($1, $2, $2)`, [ORG, SLUG]);
    const contexto = buildContext({
      organizationId: ORG,
      actorKind: 'system',
      requestId: 'teste-admin-criar',
      permissions: PERMISSION_KEYS,
    });
    await withTenant(pgPoolAdapter(pool, 'aurora_app'), contexto, async (s) => {
      await provisionOrganizationBaseline(s);
      await inviteMember(s, { email: TECNICO, name: 'Técnico', roleKeys: ['technician'] });
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('a criação recusa conta existente: não dá papel nem senha', async () => {
    const antes = await acesso(TECNICO);
    expect(antes[0].papeis).toEqual(['technician']);
    const r = await comando(`--org=${SLUG}`, `--email=${TECNICO}`, '--nome=Outro');
    expect(r.codigo, r.saida).toBe(1);
    expect(r.saida).toMatch(/Já existe uma conta/);
    expect(await acesso(TECNICO)).toEqual(antes);
    expect(await temSenha(TECNICO)).toBe(false);
  });

  it('--redefinir-senha não aceita papel nem organização', async () => {
    const r = await comando('--redefinir-senha', `--email=${TECNICO}`, '--papel=admin', `--org=${SLUG}`);
    expect(r.codigo, r.saida).toBe(1);
    expect(r.saida).toMatch(/altera só a senha/);
    expect(await temSenha(TECNICO)).toBe(false);
  });

  it('--redefinir-senha grava só a senha, e não a mostra', async () => {
    const antes = await acesso(TECNICO);
    const r = await comando('--redefinir-senha', `--email=${TECNICO}`);
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).not.toContain(SENHA);
    expect(await temSenha(TECNICO)).toBe(true);
    expect(await acesso(TECNICO)).toEqual(antes);
  });

  it('papel inválido é recusado antes de gravar a conta', async () => {
    const email = `invalido@${SLUG}.test`;
    const r = await comando(`--org=${SLUG}`, `--email=${email}`, '--nome=Fulano', '--papel=technician');
    expect(r.codigo, r.saida).toBe(1);
    expect(r.saida).toMatch(/Nada foi alterado/);
    expect(await acesso(email)).toEqual([]);
  });

  it('a criação legítima continua: conta nova, papel admin e senha', async () => {
    const email = `nova@${SLUG}.test`;
    const r = await comando(`--org=${SLUG}`, `--email=${email}`, '--nome=Conta Nova');
    expect(r.codigo, r.saida).toBe(0);
    expect((await acesso(email))[0]).toMatchObject({ papeis: ['admin'], vinculo: 'active' });
    expect(await temSenha(email)).toBe(true);
  });
});
