/**
 * Gestão de credenciais (migration 0093).
 *
 * A pergunta que a suíte faz é a de quem quer subir de privilégio: definir ou
 * trocar uma senha dá acesso a algo que quem pediu não tinha? E altera vínculo,
 * papel, escopo ou situação de alguém? As duas respostas precisam ser "não".
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { newId, buildContext } from '@aurora/domain';
import {
  createTestDatabase,
  seedOrganization,
  seedMember,
  type TestDatabase,
} from '@aurora/db/testing/harness';
import {
  withTenant,
  provisionFactoryRoles,
  assignRole,
  definirSenha,
  redefinirSenhaPorEmail,
} from '@aurora/db';
import { loadEnv } from '@aurora/config';
import { createApp } from '../bootstrap';
import { PasswordAuthProvider } from '../auth/password-auth-provider';
import type { StructuredLogger } from '../common/logger';

const SENHA = 'girassol tranquilo na varanda';
const TEMPORARIA = 'chave provisoria do mes de maio';
const DEFINITIVA = 'bicicleta amarela junto ao muro';

const ORG = newId();
const OUTRA = newId();
const CLIENTE = newId();

const pessoa = (email: string) => ({ email, userId: newId(), membershipId: newId() });
const titular = pessoa('titular@prestadora.test');
const admin = pessoa('admin@prestadora.test');
const coordenacao = pessoa('coordenacao@prestadora.test');
const tecnico = pessoa('tecnico@prestadora.test');
const portal = pessoa('portal@hospital.test');
const duasOrgs = pessoa('consultora@prestadora.test');
const deFora = pessoa('titular@outra.test');

let t: TestDatabase;
let app: INestApplication;
let http: ReturnType<typeof request>;
const tokens = new Map<string, string>();

/** Todo o log da API nesta suíte, e o corpo de toda resposta. */
const registrado: string[] = [];
const anotar = (mensagem: string, campos?: unknown) =>
  void registrado.push(`${mensagem} ${JSON.stringify(campos ?? {})}`);
const logger = { debug: anotar, info: anotar, warn: anotar, error: anotar } as unknown as StructuredLogger;

const contexto = (organizationId: string, membershipId: string, actorId: string) =>
  buildContext({
    organizationId,
    membershipId,
    actorId,
    actorKind: 'system',
    requestId: 'setup',
    permissions: ['*'],
  });

/** Tudo o que NÃO pode mudar quando uma senha muda. */
async function retrato() {
  return t.raw(
    `SELECT m.id, m.organization_id, m.user_id, m.status::text AS status, m.seat_type::text AS seat_type,
            m.is_owner, s.customer_scope::text AS cs, s.customer_ids::text AS ci,
            s.location_scope::text AS ls, s.location_ids::text AS li, u.status::text AS usuario,
            (SELECT string_agg(r.key, ',' ORDER BY r.key) FROM aurora.membership_roles mr
               JOIN aurora.roles r ON r.id = mr.role_id WHERE mr.membership_id = m.id) AS papeis,
            (SELECT count(*)::int FROM aurora.membership_permission_overrides o
              WHERE o.membership_id = m.id) AS excecoes
       FROM aurora.memberships m
       JOIN aurora.users u ON u.id = m.user_id
       LEFT JOIN aurora.membership_scopes s ON s.membership_id = m.id
      ORDER BY m.id`
  );
}

const entrar = (email: string, senha: string) => http.post('/v1/auth/login').send({ email, senha });

async function tokenDe(email: string, senha = SENHA): Promise<string> {
  const r = await entrar(email, senha);
  expect(r.status).toBe(200);
  return r.body.token as string;
}

function definir(
  autor: { email: string },
  alvo: { membershipId: string },
  corpo: { minha_senha?: string; senha_temporaria?: string } = {},
  organizacao = ORG
) {
  return http
    .post(`/v1/organizations/current/members/${alvo.membershipId}/password`)
    .set('authorization', `Bearer ${tokens.get(autor.email)}`)
    .set('x-aurora-organization', organizacao)
    .send({ minha_senha: SENHA, senha_temporaria: TEMPORARIA, ...corpo });
}

beforeAll(async () => {
  t = await createTestDatabase();
  await seedOrganization(
    t,
    { organizationId: ORG, userId: titular.userId, membershipId: titular.membershipId },
    { slug: 'prestadora', name: 'Prestadora', email: titular.email, userName: 'Titular' }
  );
  await seedOrganization(
    t,
    { organizationId: OUTRA, userId: deFora.userId, membershipId: deFora.membershipId },
    { slug: 'outra', name: 'Outra', email: deFora.email, userName: 'De Fora' }
  );
  await t.raw(`INSERT INTO aurora.customers (id, organization_id, name) VALUES ($1, $2, 'Hospital')`, [
    CLIENTE,
    ORG,
  ]);
  for (const [p, seatType] of [
    [admin, 'staff'],
    [coordenacao, 'staff'],
    [tecnico, 'staff'],
    [portal, 'portal'],
    [duasOrgs, 'staff'],
  ] as const) {
    await seedMember(
      t,
      { organizationId: ORG, userId: p.userId, membershipId: p.membershipId },
      { email: p.email, userName: p.email, seatType, customerIds: p === portal ? [CLIENTE] : [] }
    );
  }
  // A mesma pessoa também trabalha na outra organização.
  const segundo = newId();
  await t.admin.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO aurora.memberships (id, organization_id, user_id, status, seat_type, is_owner)
       VALUES ($1, $2, $3, 'active', 'staff', false)`,
      [segundo, OUTRA, duasOrgs.userId]
    );
    await tx.query(`INSERT INTO aurora.membership_scopes (membership_id, organization_id) VALUES ($1, $2)`, [
      segundo,
      OUTRA,
    ]);
  });
  await withTenant(t.db, contexto(ORG, titular.membershipId, titular.userId), async (s) => {
    const papeis = await provisionFactoryRoles(s);
    for (const [p, papel] of [
      [titular, 'owner'],
      [admin, 'admin'],
      [coordenacao, 'coordinator'],
      [tecnico, 'technician'],
      [portal, 'requester'],
    ] as const) {
      await assignRole(s, p.membershipId, papeis.get(papel)!);
    }
  });
  await withTenant(t.db, contexto(OUTRA, deFora.membershipId, deFora.userId), async (s) => {
    const papeis = await provisionFactoryRoles(s);
    await assignRole(s, deFora.membershipId, papeis.get('owner')!);
  });
  for (const p of [titular, admin, coordenacao, deFora]) {
    await definirSenha(t.admin, { userId: p.userId, senha: SENHA });
  }

  app = await createApp({
    db: t.db,
    env: loadEnv({
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      NODE_ENV: 'test',
      AURORA_LOG_LEVEL: 'fatal',
      AURORA_AUTH_PROVIDER: 'password',
    } as NodeJS.ProcessEnv),
    authProvider: new PasswordAuthProvider(t.db),
    logger,
  });
  app.use((_req: unknown, res: { json: (corpo: unknown) => unknown }, next: () => void) => {
    const json = res.json.bind(res);
    res.json = (corpo) => {
      registrado.push(JSON.stringify(corpo));
      return json(corpo);
    };
    next();
  });
  await app.init();
  http = request(app.getHttpServer());
  for (const p of [admin, coordenacao, deFora]) tokens.set(p.email, await tokenDe(p.email));
}, 120_000);

afterAll(async () => {
  await app?.close();
  await t?.close();
});

describe('conta sem senha', () => {
  it('não entra — e a lista de usuários a identifica', async () => {
    expect((await entrar(tecnico.email, TEMPORARIA)).status).toBe(401);
    const r = await http
      .get('/v1/organizations/current/members')
      .set('authorization', `Bearer ${tokens.get(admin.email)}`);
    const por = new Map(
      r.body.items.map((m: { email: string; credential: string }) => [m.email, m.credential])
    );
    expect(por.get(tecnico.email)).toBe('none');
    expect(por.get(admin.email)).toBe('set');
    expect(JSON.stringify(r.body)).not.toContain('scrypt');
  });
});

describe('quem NÃO pode definir senha', () => {
  it('sem organization.manage_members', async () => {
    expect((await definir(coordenacao, tecnico)).status).toBe(403);
  });

  it('com a senha de confirmação errada', async () => {
    const r = await definir(admin, tecnico, { minha_senha: 'outra senha qualquer' });
    expect(r.status).toBe(422);
    expect(r.body.details.field).toBe('minha_senha');
  });

  it('o titular, a própria conta, quem está em outra organização', async () => {
    // O titular tem permissão que o administrador não tem: recusado antes mesmo do banco.
    expect((await definir(admin, titular)).status).toBe(403);
    expect((await definir(admin, admin)).status).toBe(409);
    expect((await definir(admin, duasOrgs)).status).toBe(409);
  });

  it('alguém de outra organização, nem pelo cabeçalho', async () => {
    expect((await definir(deFora, tecnico, {}, OUTRA)).status).toBe(404);
    expect((await definir(deFora, tecnico, {}, ORG)).status).toBe(403);
  });

  it('quem tem menos permissão que o alvo', async () => {
    await t.raw(
      `INSERT INTO aurora.membership_permission_overrides (organization_id, membership_id, permission_key, effect, reason)
       VALUES ($1, $2, 'organization.manage_members', 'grant', 'teste')`,
      [ORG, coordenacao.membershipId]
    );
    const r = await definir(coordenacao, admin);
    await t.raw(`DELETE FROM aurora.membership_permission_overrides WHERE membership_id = $1`, [
      coordenacao.membershipId,
    ]);
    expect(r.status).toBe(403);
  });

  it('senha temporária fraca é recusada', async () => {
    const r = await definir(admin, tecnico, { senha_temporaria: 'curta' });
    expect(r.status).toBe(422);
    expect(r.body.details.field).toBe('senha_temporaria');
  });

  it('nada disso gravou credencial', async () => {
    const [n] = await t.raw<{ n: number }>(
      `SELECT count(*)::int AS n FROM aurora.user_credentials WHERE user_id = ANY($1::uuid[])`,
      [[tecnico.userId, duasOrgs.userId]]
    );
    expect(n!.n).toBe(0);
  });
});

describe.each([
  ['técnico', tecnico],
  ['usuário do portal', portal],
  ['coordenação', coordenacao],
])('senha temporária — %s', (_nome, alvo) => {
  it('não abre sessão, só deixa escolher a definitiva, e não muda papel nem escopo', async () => {
    const antes = await retrato();
    expect((await definir(admin, alvo)).status).toBe(200);

    const login = await entrar(alvo.email, TEMPORARIA);
    expect(login.status).toBe(403);
    expect(login.body.code).toBe('password_change_required');
    expect(login.body.token).toBeUndefined();

    const fraca = await http
      .post('/v1/auth/password/first-access')
      .send({ email: alvo.email, senha_atual: TEMPORARIA, senha_nova: TEMPORARIA });
    expect(fraca.status).toBe(422);

    const primeiro = await http
      .post('/v1/auth/password/first-access')
      .send({ email: alvo.email, senha_atual: TEMPORARIA, senha_nova: DEFINITIVA });
    expect(primeiro.status).toBe(200);
    tokens.set(alvo.email, primeiro.body.token);

    expect((await entrar(alvo.email, TEMPORARIA)).status).toBe(401);
    expect((await entrar(alvo.email, DEFINITIVA)).status).toBe(200);
    expect(await retrato()).toEqual(antes);
  });

  it('continua sem gerir usuários', async () => {
    const r = await http
      .get('/v1/organizations/current/members')
      .set('authorization', `Bearer ${tokens.get(alvo.email)}`);
    expect(r.status).toBe(403);
  });
});

describe('depois de liberado', () => {
  it('o portal continua limitado ao cliente dele', async () => {
    const r = await http.get('/v1/me/session').set('authorization', `Bearer ${tokens.get(portal.email)}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).toContain('requester');
    const [s] = await t.raw<{ cs: string; ids: string }>(
      `SELECT customer_scope::text AS cs, customer_ids::text AS ids
         FROM aurora.membership_scopes WHERE membership_id = $1`,
      [portal.membershipId]
    );
    expect(s).toEqual({ cs: 'listed', ids: `{${CLIENTE}}` });
  });

  it('redefinir derruba as sessões anteriores', async () => {
    const velho = tokens.get(tecnico.email)!;
    expect((await definir(admin, tecnico)).status).toBe(200);
    const r = await http.get('/v1/me/session').set('authorization', `Bearer ${velho}`);
    expect(r.status).toBe(401);
  });

  it('a primeira entrada só serve a senha temporária', async () => {
    const r = await http
      .post('/v1/auth/password/first-access')
      .send({ email: portal.email, senha_atual: DEFINITIVA, senha_nova: SENHA });
    expect(r.status).toBe(401);
  });
});

describe('a senha temporária vence em 24 horas', () => {
  const vencer = () =>
    t.raw(
      `UPDATE aurora.user_credentials SET temporary_expires_at = now() - interval '1 second' WHERE user_id = $1`,
      [tecnico.userId]
    );
  const situacao = async () => {
    const r = await http
      .get('/v1/organizations/current/members')
      .set('authorization', `Bearer ${tokens.get(admin.email)}`)
      .set('x-aurora-organization', ORG);
    return r.body.items.find((m: { email: string }) => m.email === tecnico.email).credential;
  };
  const sessoesAbertas = async () =>
    (
      await t.raw<{ n: number }>(
        `SELECT count(*)::int AS n FROM aurora.user_sessions WHERE user_id = $1 AND revoked_at IS NULL`,
        [tecnico.userId]
      )
    )[0]!.n;

  it('nasce com 24 horas, e só ela tem prazo', async () => {
    expect((await definir(admin, tecnico)).status).toBe(200);
    const prazos = await t.raw<{ user_id: string; horas: number }>(
      `SELECT user_id, round(extract(epoch FROM temporary_expires_at - password_set_at) / 3600)::int AS horas
         FROM aurora.user_credentials WHERE temporary_expires_at IS NOT NULL`
    );
    expect(prazos).toEqual([{ user_id: tecnico.userId, horas: 24 }]);
    expect(await situacao()).toBe('temporary');
  });

  it('vencida, não entra nem deixa escolher a definitiva', async () => {
    await vencer();
    const login = await entrar(tecnico.email, TEMPORARIA);
    expect(login.status).toBe(403);
    expect(login.body.code).toBe('temporary_password_expired');
    const primeiro = await http
      .post('/v1/auth/password/first-access')
      .send({ email: tecnico.email, senha_atual: TEMPORARIA, senha_nova: DEFINITIVA });
    expect(primeiro.status).toBe(403);
    expect(primeiro.body.code).toBe('temporary_password_expired');
    // Quem não sabe a senha não descobre que ela existe, nem que venceu.
    expect((await entrar(tecnico.email, 'outra senha qualquer')).status).toBe(401);
    expect(await sessoesAbertas()).toBe(0);
    expect(await situacao()).toBe('expired');
  });

  it('o banco recusa a sessão mesmo se a aplicação pedir (API anterior, em rollback)', async () => {
    await expect(
      t.raw(`SELECT aurora.abrir_sessao($1, $2, $3, now() + interval '1 hour', NULL, NULL)`, [
        newId(),
        tecnico.userId,
        'a'.repeat(64),
      ])
    ).rejects.toThrow(/temporária não abre sessão/);
    expect(await sessoesAbertas()).toBe(0);
  });

  it('uma nova temporária renova o prazo, e a definitiva não vence', async () => {
    expect((await definir(admin, tecnico)).status).toBe(200);
    const r = await http
      .post('/v1/auth/password/first-access')
      .send({ email: tecnico.email, senha_atual: TEMPORARIA, senha_nova: DEFINITIVA });
    expect(r.status).toBe(200);
    tokens.set(tecnico.email, r.body.token);
    await t.raw(
      `UPDATE aurora.user_credentials SET password_set_at = now() - interval '400 days' WHERE user_id = $1`,
      [tecnico.userId]
    );
    expect((await entrar(tecnico.email, DEFINITIVA)).status).toBe(200);
    expect(await situacao()).toBe('set');
  });
});

describe('trocar a própria senha', () => {
  const trocar = (token: string | undefined, senha_atual: string, senha_nova: string) => {
    const r = http.post('/v1/auth/password');
    if (token) r.set('authorization', `Bearer ${token}`);
    return r.send({ senha_atual, senha_nova });
  };

  it('exige sessão e a senha atual', async () => {
    expect((await trocar(undefined, DEFINITIVA, SENHA)).status).toBe(401);
    const errada = await trocar(tokens.get(portal.email), 'não é esta senha', SENHA);
    expect(errada.status).toBe(422);
    expect(errada.body.details.field).toBe('senha_atual');
  });

  it('derruba as outras sessões e devolve uma nova, sem mexer no vínculo', async () => {
    const antes = await retrato();
    const outra = await tokenDe(portal.email, DEFINITIVA);
    const r = await trocar(tokens.get(portal.email), DEFINITIVA, SENHA);
    expect(r.status).toBe(200);
    for (const velho of [outra, tokens.get(portal.email)!]) {
      expect((await http.get('/v1/me/session').set('authorization', `Bearer ${velho}`)).status).toBe(401);
    }
    expect((await http.get('/v1/me/session').set('authorization', `Bearer ${r.body.token}`)).status).toBe(
      200
    );
    expect(await retrato()).toEqual(antes);
  });

  it('a senha não vai para a trilha nem para os eventos', async () => {
    const linhas = await t.raw(
      `SELECT payload::text AS p FROM aurora.domain_events WHERE type = 'member.password_set'`
    );
    expect(linhas.length).toBeGreaterThan(0);
    const tudo = JSON.stringify(linhas);
    for (const segredo of [SENHA, TEMPORARIA, DEFINITIVA, 'scrypt$']) expect(tudo).not.toContain(segredo);
  });
});

describe('comando administrativo — só a senha', () => {
  it.each([
    ['administrador', admin],
    ['técnico', tecnico],
    ['portal', portal],
  ])('redefine %s sem tocar em papel, escopo ou situação', async (_n, alvo) => {
    const antes = await retrato();
    await redefinirSenhaPorEmail(t.admin, { email: alvo.email.toUpperCase(), senha: DEFINITIVA });
    expect((await entrar(alvo.email, DEFINITIVA)).status).toBe(200);
    expect(await retrato()).toEqual(antes);
  });

  it('não cria conta que não existe', async () => {
    await expect(
      redefinirSenhaPorEmail(t.admin, { email: 'ninguem@prestadora.test', senha: DEFINITIVA })
    ).rejects.toThrow(/não encontrado/);
  });
});

/**
 * IT-SEC-01 (auditoria de 29/12/2026). A organização A cadastra o e-mail de alguém
 * que ainda não tem conta, escolhe a senha e espera: quando a organização B
 * convidava o mesmo e-mail, o vínculo dela caía na conta cuja senha A conhece.
 */
describe('conta criada por outra organização', () => {
  it('não é aproveitada no convite, e quem sabe a senha dela não entra na segunda organização', async () => {
    const alvo = 'futura.gestora@hospital.test';
    const convidar = (autor: { email: string }, organizacao: string, papel: string) =>
      http
        .post('/v1/organizations/current/members')
        .set('authorization', `Bearer ${tokens.get(autor.email)}`)
        .set('x-aurora-organization', organizacao)
        .send({ email: alvo, name: 'Futura Gestora', role_keys: [papel] });

    const plantada = await convidar(deFora, OUTRA, 'technician');
    expect(plantada.status).toBe(201);
    expect(
      (await definir(deFora, { membershipId: plantada.body.membership_id }, {}, OUTRA)).status
    ).toBeLessThan(300);
    const sessao = await http
      .post('/v1/auth/password/first-access')
      .send({ email: alvo, senha_atual: TEMPORARIA, senha_nova: DEFINITIVA });
    expect(sessao.status).toBe(200);

    // Os testes acima redefiniram a senha do administrador e derrubaram a sessão dele.
    tokens.set(admin.email, await tokenDe(admin.email, DEFINITIVA));
    const antes = await retrato();
    const segundo = await convidar(admin, ORG, 'admin');
    expect(segundo.status).toBe(409);
    expect(await retrato()).toEqual(antes);

    const r = await http
      .get('/v1/organizations/current')
      .set('authorization', `Bearer ${sessao.body.token}`)
      .set('x-aurora-organization', ORG);
    expect([401, 403, 404]).toContain(r.status);
  });
});

describe('limite de tentativas e sigilo', () => {
  it('a confirmação errada em série é barrada, e aí nem a senha certa redefine', async () => {
    const situacoes: number[] = [];
    for (let i = 0; i < 11; i++) {
      situacoes.push((await definir(deFora, tecnico, { minha_senha: `errada ${i}` }, OUTRA)).status);
    }
    expect(situacoes.slice(0, 10)).toEqual(Array(10).fill(422));
    expect(situacoes[10]).toBe(429);
    expect((await definir(deFora, tecnico, {}, OUTRA)).status).toBe(429);
  });

  it('nenhuma senha, nem o resumo, apareceu em log ou resposta', () => {
    expect(registrado.some((l) => l.startsWith('entrada concedida'))).toBe(true);
    expect(registrado.some((l) => l.includes('"credential"'))).toBe(true);
    const tudo = registrado.join('\n');
    for (const segredo of [SENHA, TEMPORARIA, DEFINITIVA, 'scrypt$', 'password_hash']) {
      expect(tudo).not.toContain(segredo);
    }
  });
});
