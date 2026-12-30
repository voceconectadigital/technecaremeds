/**
 * Aurora — o que só um PostgreSQL de verdade prova.
 *
 * O PGlite (ADR-022) roda as migrations e o comportamento inteiro, e é MAIS
 * severo que um servidor para uma coisa só: como tem uma conexão persistente,
 * qualquer variável que sobrevivesse ao `COMMIT` apareceria na transação
 * seguinte. Mas ele tem uma conexão só — e por isso não prova nada sobre:
 *
 *   · REUSO DE POOL: a conexão física de um tenant voltando para outro;
 *   · CONCORRÊNCIA REAL: duas transações disputando a mesma linha;
 *   · `SKIP LOCKED` e travas de aconselhamento sob disputa;
 *   · RLS avaliada sob um usuário que NÃO é dono das tabelas.
 *
 * Esta suíte só roda quando `AURORA_TEST_PG_URL` aponta para um PostgreSQL
 * real. Sem a variável ela é pulada — e o `describe.skipIf` diz isso em vez de
 * passar em silêncio, que seria o pior dos dois mundos: cobertura aparente.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { newId, buildContext, PERMISSION_KEYS } from '@aurora/domain';
import { pgPoolAdapter } from '../adapters';
import { withTenant, type TenantSession } from '../client';
import { activateContract, addCoverage, createContract } from '../contracts';
import {
  holdContractService,
  organizationToday,
  releaseContractService,
  serviceBlockFor,
  sweepContractRenewals,
  technicalHours,
} from '../contract-service';
import { addChecklistItem, createChecklistTemplate, publishChecklist } from '../execution';
import { restoreHeldCycleItems } from '../maintenance-plans';
import { createGuidedPlan, planHistory } from '../plan-board';
import { addComment } from '../work-order-detail';
import { migrate, type MigrateResult } from '../migrator';
import { syncPermissionCatalog } from '../rbac';
import { syncCatalogDefinitions } from '../catalogs';
import { createCustomer, createLocation, provisionStarterLocationTypes } from '../directory';
import { createCatalogItem } from '../catalogs';
import { createAssetCategory, createAsset } from '../assets';
import { provisionWorkOrderStates, createWorkOrder, transitionWorkOrder } from '../work-orders';
import { createWarehouse, createItem, recordMovement, reserve, balances } from '../inventory';
import { createServiceRequest } from '../service-requests';
import { inviteMember } from '../memberships';
import { withClientOperation } from '../client-operations';
import type { Database } from '../client';

const URL = process.env.AURORA_TEST_PG_URL;
const rodar = Boolean(URL);

/** Um esquema por execução: a suíte não pode depender de banco limpo. */
const ORG_A = newId();
const ORG_B = newId();
const USER_A = newId(),
  MEM_A = newId();
const USER_B = newId(),
  MEM_B = newId();

const ctxA = buildContext({
  organizationId: ORG_A,
  actorId: USER_A,
  membershipId: MEM_A,
  requestId: 'pg-a',
  permissions: PERMISSION_KEYS,
});
const ctxB = buildContext({
  organizationId: ORG_B,
  actorId: USER_B,
  membershipId: MEM_B,
  requestId: 'pg-b',
  permissions: PERMISSION_KEYS,
});

let admin: Pool;
let appPool: Pool;
let db: Database;
let adminDb: Database;

let clienteA: string, localA: string, ativoA: string, naturezaA: string;
let armazem: string, item: string;

async function seedOrg(org: string, userId: string, membershipId: string, slug: string) {
  await admin.query(`INSERT INTO aurora.organizations (id, slug, name) VALUES ($1, $2, $3)`, [
    org,
    slug,
    slug,
  ]);
  await admin.query(`INSERT INTO aurora.users (id, email, name) VALUES ($1, $2, $3)`, [
    userId,
    `${slug}@pg.test`,
    slug,
  ]);
  // Vínculo e escopo na mesma transação: aqui, num servidor de verdade, o
  // gatilho diferido da 0039 dispara no COMMIT de UMA conexão física — o que o
  // PGlite não consegue distinguir de autocommit.
  const c = await admin.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      `INSERT INTO aurora.memberships (id, organization_id, user_id, status, seat_type, is_owner)
       VALUES ($1, $2, $3, 'active', 'staff', true)`,
      [membershipId, org, userId]
    );
    await c.query(`INSERT INTO aurora.membership_scopes (membership_id, organization_id) VALUES ($1, $2)`, [
      membershipId,
      org,
    ]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  if (!rodar) return;

  admin = new Pool({ connectionString: URL, max: 4 });
  adminDb = pgPoolAdapter(admin, null);

  await migrate(adminDb);
  await syncPermissionCatalog(adminDb);
  await syncCatalogDefinitions(adminDb);

  /*
   * O papel `aurora_app` é NOLOGIN, como deve ser. Para exercitar a RLS com os
   * privilégios REAIS de produção, o pool conecta com o superusuário e o
   * adaptador faz `SET LOCAL ROLE aurora_app` em toda transação — que é
   * exatamente o que o runtime faz. O que importa aqui é que as consultas
   * sejam avaliadas sob um papel que não é dono das tabelas.
   */
  appPool = new Pool({ connectionString: URL, max: 3 });
  db = pgPoolAdapter(appPool, 'aurora_app');

  await seedOrg(ORG_A, USER_A, MEM_A, `pga${Date.now().toString(36)}`);
  await seedOrg(ORG_B, USER_B, MEM_B, `pgb${Date.now().toString(36)}`);

  await withTenant(db, ctxA, async (s) => {
    await provisionWorkOrderStates(s);
    const tipos = await provisionStarterLocationTypes(s);
    clienteA = await createCustomer(s, { name: 'Hospital A', isInternal: true });
    localA = await createLocation(s, {
      customerId: clienteA,
      locationTypeId: tipos.get('unidade')!,
      name: 'Sede A',
    });
    const cat = await createAssetCategory(s, { name: 'Ventilador' });
    ativoA = await createAsset(s, {
      name: 'Ventilador A1',
      customerId: clienteA,
      assetCategoryId: cat,
      locationId: localA,
    });
    naturezaA = await createCatalogItem(s, {
      catalogKey: 'work_order_type',
      key: 'corretiva',
      label: 'Corretiva',
      systemKey: 'corrective',
    });

    armazem = await createWarehouse(s, { name: 'Central A', kind: 'central' });
    item = await createItem(s, { sku: `FLT-${Date.now()}`, name: 'Filtro' });
    await recordMovement(s, {
      itemId: item,
      warehouseId: armazem,
      kind: 'receipt',
      qty: 1,
      unitCost: 100,
    });
  });

  await withTenant(db, ctxB, async (s) => {
    await provisionWorkOrderStates(s);
    const tipos = await provisionStarterLocationTypes(s);
    const c = await createCustomer(s, { name: 'Hospital B', isInternal: true });
    await createLocation(s, {
      customerId: c,
      locationTypeId: tipos.get('unidade')!,
      name: 'Sede B',
    });
  });
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await admin?.end();
});

/* -------------------------------------------------------------------------- */

describe.skipIf(!rodar)('reuso de conexão do pool', () => {
  it('o contexto do tenant A não sobrevive na conexão que atende o tenant B', async () => {
    /*
     * O pool tem 3 conexões e a suíte usa uma de cada vez, então a conexão que
     * atendeu A é reaproveitada por B com altíssima probabilidade. O que
     * garante o isolamento não é a sorte: é `is_local => true` no `set_config`,
     * que faz o contexto morrer no `COMMIT`.
     */
    const doA = await withTenant(db, ctxA, (s) =>
      s.query<{ org: string }>(`SELECT aurora.current_organization_id()::text AS org`)
    );
    expect(doA[0]!.org).toBe(ORG_A);

    for (let i = 0; i < 20; i++) {
      const doB = await withTenant(db, ctxB, (s) =>
        s.query<{ org: string }>(`SELECT aurora.current_organization_id()::text AS org`)
      );
      expect(doB[0]!.org).toBe(ORG_B);
    }
  });

  it('fora de transação, a conexão devolvida ao pool não tem contexto nenhum', async () => {
    await withTenant(db, ctxA, (s) => s.query('SELECT 1'));

    // Consulta direta pelo pool, sem `withTenant`: pega a conexão que acabou de
    // voltar. Se algo tivesse escapado, apareceria aqui.
    const r = await appPool.query<{ org: string | null }>(
      `SELECT current_setting('aurora.organization_id', true) AS org`
    );
    expect(r.rows[0]!.org === null || r.rows[0]!.org === '').toBe(true);
  });

  it('sem contexto, a RLS fecha: nenhuma linha, e não todas', async () => {
    const client = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE aurora_app');
      const r = await client.query('SELECT count(*)::int AS total FROM aurora.customers');
      // Falha fechada: `organization_id = NULL` é falso para toda linha.
      expect(r.rows[0].total).toBe(0);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('vinte alternâncias A/B nunca vazam uma linha do outro tenant', async () => {
    for (let i = 0; i < 20; i++) {
      const ctx = i % 2 === 0 ? ctxA : ctxB;
      const esperado = i % 2 === 0 ? ORG_A : ORG_B;
      const linhas = await withTenant(db, ctx, (s) =>
        s.query<{ organization_id: string }>(`SELECT organization_id FROM aurora.customers`)
      );
      expect(linhas.length).toBeGreaterThan(0);
      expect(linhas.every((l) => l.organization_id === esperado)).toBe(true);
    }
  });
});

describe.skipIf(!rodar)('RLS sob o papel de aplicação real', () => {
  it('aurora_app não é dono das tabelas e não tem BYPASSRLS', async () => {
    const r = await admin.query<{ bypass: boolean; owner: string }>(
      `SELECT (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'aurora_app') AS bypass,
              (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE relname = 'customers') AS owner`
    );
    expect(r.rows[0]!.bypass).toBe(false);
    expect(r.rows[0]!.owner).toBe('aurora_owner');
  });

  it('FORCE RLS vale também para o dono — e é isso que o PGlite não distingue', async () => {
    const client = await admin.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE aurora_owner');
      // Sem contexto, o DONO da tabela também não enxerga nada. Sem `FORCE`,
      // este número seria o total do banco.
      const r = await client.query('SELECT count(*)::int AS total FROM aurora.customers');
      expect(r.rows[0].total).toBe(0);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('a trilha de auditoria é append-only para aurora_app, verificado no catálogo', async () => {
    const r = await admin.query<{ upd: boolean; del: boolean }>(
      `SELECT has_table_privilege('aurora_app', 'aurora.audit_logs', 'UPDATE') AS upd,
              has_table_privilege('aurora_app', 'aurora.audit_logs', 'DELETE') AS del`
    );
    expect(r.rows[0]!.upd).toBe(false);
    expect(r.rows[0]!.del).toBe(false);
  });
});

describe.skipIf(!rodar)('concorrência real', () => {
  it('duas OS criadas ao mesmo tempo recebem números diferentes', async () => {
    /*
     * `aurora.next_number` incrementa sob bloqueio de linha. Com uma conexão só,
     * as duas chamadas seriam serializadas pelo próprio adaptador e o teste não
     * provaria nada. Aqui elas correm em conexões físicas distintas.
     */
    const [a, b] = await Promise.all([
      withTenant(db, ctxA, (s) =>
        createWorkOrder(s, {
          customerId: clienteA,
          workOrderTypeId: naturezaA,
          title: 'Concorrente 1',
          locationId: localA,
          assetId: ativoA,
        })
      ),
      withTenant(db, ctxA, (s) =>
        createWorkOrder(s, {
          customerId: clienteA,
          workOrderTypeId: naturezaA,
          title: 'Concorrente 2',
          locationId: localA,
          assetId: ativoA,
        })
      ),
    ]);

    expect(a.number).not.toBe(b.number);
    expect(a.number).toBeTruthy();
    expect(b.number).toBeTruthy();
  });

  it('dez OS simultâneas produzem dez números distintos', async () => {
    const criadas = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        withTenant(db, ctxA, (s) =>
          createWorkOrder(s, {
            customerId: clienteA,
            workOrderTypeId: naturezaA,
            title: `Lote ${i}`,
            locationId: localA,
            assetId: ativoA,
          })
        )
      )
    );
    const numeros = criadas.map((c) => c.number);
    expect(new Set(numeros).size).toBe(10);
  });

  it('duas reservas simultâneas da última peça: uma passa, a outra é recusada', async () => {
    /*
     * Este é o caso que o EPIC-015 existe para resolver, e o único jeito de
     * prová-lo é com concorrência de verdade. O saldo é 1. Duas reservas de 1
     * unidade partem juntas; a restrição `reserved <= GREATEST(on_hand, 0)` é
     * quem decide — não uma leitura prévia, que as duas passariam.
     */
    const os1 = await withTenant(db, ctxA, (s) =>
      createWorkOrder(s, {
        customerId: clienteA,
        workOrderTypeId: naturezaA,
        title: 'Disputa peça 1',
        locationId: localA,
        assetId: ativoA,
      })
    );
    const os2 = await withTenant(db, ctxA, (s) =>
      createWorkOrder(s, {
        customerId: clienteA,
        workOrderTypeId: naturezaA,
        title: 'Disputa peça 2',
        locationId: localA,
        assetId: ativoA,
      })
    );

    const resultados = await Promise.allSettled([
      withTenant(db, ctxA, (s) => reserve(s, os1.id, item, armazem, 1)),
      withTenant(db, ctxA, (s) => reserve(s, os2.id, item, armazem, 1)),
    ]);

    const ok = resultados.filter((r) => r.status === 'fulfilled').length;
    const falhou = resultados.filter((r) => r.status === 'rejected').length;

    expect(ok).toBe(1);
    expect(falhou).toBe(1);

    const saldo = await withTenant(db, ctxA, (s) => balances(s, { warehouseId: armazem }));
    expect(Number(saldo[0]!.reserved)).toBe(1);
    expect(Number(saldo[0]!.on_hand)).toBe(1);
  });

  it('duas transições simultâneas da mesma OS: uma vence, a outra não corrompe', async () => {
    const os = await withTenant(db, ctxA, (s) =>
      createWorkOrder(s, {
        customerId: clienteA,
        workOrderTypeId: naturezaA,
        title: 'Dois coordenadores',
        locationId: localA,
        assetId: ativoA,
      })
    );

    const resultados = await Promise.allSettled([
      withTenant(db, ctxA, (s) => transitionWorkOrder(s, os.id, 'in_progress')),
      withTenant(db, ctxA, (s) =>
        transitionWorkOrder(s, os.id, 'cancelled', {
          cancellationReason: 'aberta em duplicidade pelo mesmo solicitante',
        })
      ),
    ]);

    const aceitas = resultados.filter((r) => r.status === 'fulfilled').length;
    expect(aceitas).toBeGreaterThanOrEqual(1);

    // Qualquer que seja a vencedora, a OS termina num estado declarado e o
    // histórico registra exatamente as transições que de fato aconteceram.
    const [linha] = await withTenant(db, ctxA, (s) =>
      s.query<{ status_category: string }>(
        `SELECT status_category::text FROM aurora.work_orders WHERE id = $1`,
        [os.id]
      )
    );
    expect(['in_progress', 'cancelled', 'open']).toContain(linha!.status_category);

    const historico = await withTenant(db, ctxA, (s) =>
      s.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM aurora.work_order_status_history WHERE work_order_id = $1`,
        [os.id]
      )
    );
    expect(Number(historico[0]!.total)).toBeGreaterThanOrEqual(1);
  });

  it('duas movimentações simultâneas mantêm o saldo somável', async () => {
    const item2 = await withTenant(db, ctxA, (s) =>
      createItem(s, { sku: `MOV-${Date.now()}`, name: 'Peça de teste' })
    );

    await Promise.all(
      Array.from({ length: 8 }, () =>
        withTenant(db, ctxA, (s) =>
          recordMovement(s, {
            itemId: item2,
            warehouseId: armazem,
            kind: 'receipt',
            qty: 5,
            unitCost: 10,
          })
        )
      )
    );

    const [linha] = await withTenant(db, ctxA, (s) =>
      s.query<{ on_hand: string }>(
        `SELECT on_hand FROM aurora.stock_balances WHERE item_id = $1 AND warehouse_id = $2`,
        [item2, armazem]
      )
    );
    // Oito entradas de 5: nenhuma pode se perder num "read-modify-write".
    expect(Number(linha!.on_hand)).toBe(40);
  });

  it('criação concorrente sujeita a índice único: exatamente uma passa', async () => {
    const nome = `Cliente disputado ${Date.now()}`;
    const resultados = await Promise.allSettled([
      withTenant(db, ctxA, (s) => createCustomer(s, { name: nome })),
      withTenant(db, ctxA, (s) => createCustomer(s, { name: nome })),
      withTenant(db, ctxA, (s) => createCustomer(s, { name: nome })),
    ]);

    const ok = resultados.filter((r) => r.status === 'fulfilled').length;
    expect(ok).toBe(1);
  });
});

describe.skipIf(!rodar)('trava de aconselhamento e SKIP LOCKED', () => {
  it('a alocação de número de documento serializa a MESMA série', async () => {
    const [serie] = await withTenant(db, ctxA, async (s) => {
      const tipo = newId();
      await s.query(
        `INSERT INTO aurora.document_types (id, organization_id, key, label, series)
         VALUES ($1, $2, 'teste_conc', 'Teste de concorrência', 'TC')`,
        [tipo, ORG_A]
      );
      const id = newId();
      await s.query(
        `INSERT INTO aurora.number_series (id, organization_id, document_type_id, prefix)
         VALUES ($1, $2, $3, 'TC')`,
        [id, ORG_A, tipo]
      );
      return [{ id }];
    });

    const ano = new Date().getUTCFullYear();
    const numeros = await Promise.all(
      Array.from({ length: 12 }, () =>
        withTenant(db, ctxA, (s) =>
          s
            .query<{ seq: string }>(`SELECT aurora.allocate_document_number($1, $2)::text AS seq`, [
              serie!.id,
              ano,
            ])
            .then((r) => Number(r[0]!.seq))
        )
      )
    );

    // Doze alocações concorrentes, doze números distintos e sem buraco: é o que
    // `pg_advisory_xact_lock` garante e uma leitura prévia não garantiria.
    expect(new Set(numeros).size).toBe(12);
    expect(Math.min(...numeros)).toBe(1);
    expect(Math.max(...numeros)).toBe(12);
  });

  it('SKIP LOCKED: dois publicadores nunca pegam o mesmo evento', async () => {
    /*
     * O padrão do publicador de outbox. Sem `SKIP LOCKED`, o segundo esperaria o
     * primeiro e entregaria o mesmo evento duas vezes ou travaria; com ele, cada
     * um pega um lote diferente e ninguém espera.
     */
    await withTenant(db, ctxA, async (s) => {
      for (let i = 0; i < 20; i++) {
        await s.query(
          `INSERT INTO aurora.domain_events
             (id, organization_id, type, aggregate_type, aggregate_id, payload, actor_kind, request_id)
           VALUES ($1, $2, 'work_order.opened', 'work_order', $3, '{}'::jsonb, 'system', 'skip-locked')`,
          [newId(), ORG_A, ativoA]
        );
      }
    });

    async function pega(): Promise<string[]> {
      const client = await admin.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query<{ id: string }>(
          `SELECT id FROM aurora.domain_events
            WHERE request_id = 'skip-locked' AND published_at IS NULL
            ORDER BY occurred_at
            LIMIT 5 FOR UPDATE SKIP LOCKED`
        );
        // Segura o lote antes de liberar, para o outro publicador ter de pular.
        await new Promise((r2) => setTimeout(r2, 120));
        await client.query('COMMIT');
        return r.rows.map((x) => x.id);
      } finally {
        client.release();
      }
    }

    const [um, dois] = await Promise.all([pega(), pega()]);
    const interseccao = um.filter((id) => dois.includes(id));

    expect(um.length).toBeGreaterThan(0);
    expect(dois.length).toBeGreaterThan(0);
    expect(interseccao).toEqual([]);
  });
});

describe.skipIf(!rodar)('isolamento adversarial com conexões físicas distintas', () => {
  it('o tenant B não alcança a OS do tenant A nem sabendo o identificador', async () => {
    const os = await withTenant(db, ctxA, (s) =>
      createWorkOrder(s, {
        customerId: clienteA,
        workOrderTypeId: naturezaA,
        title: 'Só de A',
        locationId: localA,
        assetId: ativoA,
      })
    );

    const vistoPorB = await withTenant(db, ctxB, (s) =>
      s.query(`SELECT id FROM aurora.work_orders WHERE id = $1`, [os.id])
    );
    expect(vistoPorB).toEqual([]);
  });

  it('o tenant B não consegue ESCREVER uma linha com o organization_id de A', async () => {
    await expect(
      withTenant(db, ctxB, (s) =>
        s.query(`INSERT INTO aurora.customers (id, organization_id, name) VALUES ($1, $2, 'invasor')`, [
          newId(),
          ORG_A,
        ])
      )
    ).rejects.toThrow();
  });

  it('a solicitação de A não aparece na fila de B', async () => {
    await withTenant(db, ctxA, (s) =>
      createServiceRequest(s, {
        customerId: clienteA,
        summary: 'Equipamento com ruído',
        locationId: localA,
        assetId: ativoA,
      })
    );

    const deB = await withTenant(db, ctxB, (s) => s.query(`SELECT id FROM aurora.service_requests`));
    expect(deB).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */

describe.skipIf(!rodar)('convite sob o papel de aplicação real', () => {
  /*
   * Este bloco existe porque o convite era, até a 0040, uma operação que só
   * funcionava em teste. A RLS de `users` exige vínculo prévio; o vínculo exige
   * usuário. Com uma conexão só, o PGlite mostra o mesmo erro — mas é aqui, com
   * `SET LOCAL ROLE aurora_app` num servidor de verdade, que se prova que o
   * caminho novo passa pelos privilégios de produção e não por um atalho.
   */

  it('convida alguém que ainda não existe na plataforma', async () => {
    const email = `novato-${Date.now()}@pg.test`;
    const r = await withTenant(db, ctxA, (s) => inviteMember(s, { email, name: 'Novato da Silva' }));

    expect(r.reusedUser).toBe(false);

    const [linha] = await admin
      .query(
        `SELECT u.email, m.status::text AS status, s.customer_scope::text AS escopo
         FROM aurora.memberships m
         JOIN aurora.users u ON u.id = m.user_id
         JOIN aurora.membership_scopes s ON s.membership_id = m.id
        WHERE m.id = $1`,
        [r.membershipId]
      )
      .then((x) => x.rows);

    expect(linha).toMatchObject({ email, status: 'active', escopo: 'all' });
  });

  it('a mesma pessoa entra na segunda organização sem virar dois cadastros', async () => {
    const email = `consultor-${Date.now()}@pg.test`;

    const naA = await withTenant(db, ctxA, (s) => inviteMember(s, { email, name: 'Carla Consultora' }));
    await expect(
      withTenant(db, ctxB, (s) => inviteMember(s, { email, name: 'Carla Consultora' }))
    ).rejects.toThrow(/não pode ser adicionado/);
    const naB = await withTenant(db, ctxB, (s) =>
      inviteMember(s, { email, name: 'Carla Consultora' }, { permitirContaDeOutraOrganizacao: true })
    );

    expect(naA.reusedUser).toBe(false);
    expect(naB.reusedUser).toBe(true);
    expect(naB.userId).toBe(naA.userId);

    const { rows } = await admin.query(
      `SELECT count(*)::int AS total FROM aurora.users WHERE lower(email) = $1`,
      [email]
    );
    expect(rows[0].total).toBe(1);
  });

  it('B não enxerga a pessoa convidada por A, mesmo depois de ela existir', async () => {
    const email = `sodea-${Date.now()}@pg.test`;
    await withTenant(db, ctxA, (s) => inviteMember(s, { email, name: 'Só de A' }));

    const visto = await withTenant(db, ctxB, (s) =>
      s.query(`SELECT id FROM aurora.users WHERE lower(email) = $1`, [email])
    );
    // A resolução por e-mail (0040) diria que o endereço existe — é o que
    // permite o convite cruzado. Ler a LINHA continua proibido.
    expect(visto).toEqual([]);
  });

  it('a chave estrangeira diferida ainda pega vínculo para usuário inexistente', async () => {
    await expect(
      withTenant(db, ctxA, async (s) => {
        const mem = newId();
        await s.query(
          `INSERT INTO aurora.memberships (id, organization_id, user_id, status, seat_type, is_owner)
           VALUES ($1, $2, $3, 'active', 'staff', false)`,
          [mem, ORG_A, newId()]
        );
        await s.query(
          `INSERT INTO aurora.membership_scopes (membership_id, organization_id) VALUES ($1, $2)`,
          [mem, ORG_A]
        );
      })
      // Diferida não é ausente: o erro chega no COMMIT, e chega.
    ).rejects.toThrow(/memberships_user_id_fkey/);
  });

  it('dois convites simultâneos do mesmo e-mail: um entra, o outro é recusado', async () => {
    const email = `corrida-${Date.now()}@pg.test`;

    const [um, dois] = await Promise.allSettled([
      withTenant(db, ctxA, (s) => inviteMember(s, { email, name: 'Corrida Um' })),
      withTenant(db, ctxA, (s) => inviteMember(s, { email, name: 'Corrida Dois' })),
    ]);

    const ok = [um, dois].filter((r) => r.status === 'fulfilled');
    const falhou = [um, dois].filter((r) => r.status === 'rejected');

    /*
     * As duas transações leem "não existe" antes de qualquer uma escrever: a
     * verificação em SQL não protege nada sozinha. Quem protege é o índice
     * único de e-mail — e é ele que precisa estar lá, não a checagem prévia.
     */
    expect(ok).toHaveLength(1);
    expect(falhou).toHaveLength(1);

    const { rows } = await admin.query(
      `SELECT count(*)::int AS total FROM aurora.memberships m
         JOIN aurora.users u ON u.id = m.user_id
        WHERE lower(u.email) = $1`,
      [email]
    );
    expect(rows[0].total).toBe(1);
  });

  it('vínculo sem escopo é recusado no COMMIT, sob o papel de aplicação', async () => {
    const { rows } = await admin.query(`SELECT id FROM aurora.users WHERE id = $1`, [USER_A]);
    expect(rows).toHaveLength(1);

    await expect(
      withTenant(db, ctxA, (s) =>
        s.query(
          `INSERT INTO aurora.memberships (id, organization_id, user_id, status, seat_type, is_owner)
           VALUES ($1, $2, $3, 'active', 'staff', false)`,
          [newId(), ORG_A, USER_A]
        )
      )
    ).rejects.toThrow();
  });
});

/* -------------------------------------------------------------------------- */

describe.skipIf(!rodar)('duas instâncias migrando o mesmo banco', () => {
  /*
   * ESTE É O TESTE QUE O PGLITE NÃO PODE FAZER.
   *
   * Ele tem uma conexão só; "dois processos migrando ao mesmo tempo" não
   * existe lá. E é exatamente o que acontece num deploy gradual: duas
   * instâncias da API sobem juntas, as duas chamam `migrate()` contra o mesmo
   * banco vazio, e sem trava as duas tentam criar as mesmas tabelas.
   *
   * O banco é NOVO — criado aqui e derrubado no fim. Correr a migração contra
   * o banco da suíte não provaria nada: tudo já está aplicado, e as duas
   * chamadas pulariam tudo sem disputar coisa alguma.
   */
  const nome = `aurora_corrida_${Date.now().toString(36)}`;

  it('as duas terminam, e cada migration é aplicada uma única vez', async () => {
    // `CREATE DATABASE` não roda dentro de transação — daí a consulta direta
    // no pool, em autocommit, e não um `db.transaction`.
    await admin.query(`CREATE DATABASE ${nome}`);

    // `globalThis.URL` porque a constante `URL` deste arquivo é a string de
    // conexão, e ela sombreia o construtor.
    const url = new globalThis.URL(URL!);
    url.pathname = `/${nome}`;

    const a = new Pool({ connectionString: url.toString(), max: 2 });
    const b = new Pool({ connectionString: url.toString(), max: 2 });

    try {
      /*
       * `allSettled`, e não `all`.
       *
       * `Promise.all` rejeita no primeiro erro e devolve o controle enquanto a
       * outra migração AINDA ESTÁ RODANDO — e aí a limpeza tenta derrubar um
       * banco com conexão aberta, falha, e mascara o erro de verdade com um
       * "database is being accessed by other users". Foi o que aconteceu na
       * primeira vez que este teste rodou sem a trava: o defeito apareceu, mas
       * deixou um banco órfão para trás.
       */
      const [p1, p2] = await Promise.allSettled([
        migrate(pgPoolAdapter(a, null)),
        migrate(pgPoolAdapter(b, null)),
      ]);

      /*
       * NENHUMA DAS DUAS PODE FALHAR. Antes da trava, a perdedora morria já no
       * `CREATE SCHEMA IF NOT EXISTS`, com violação de unicidade em
       * `pg_namespace` — e o processo que a chamou não subia.
       */
      for (const p of [p1, p2]) {
        if (p.status === 'rejected') throw p.reason;
      }
      const r1 = (p1 as PromiseFulfilledResult<MigrateResult>).value;
      const r2 = (p2 as PromiseFulfilledResult<MigrateResult>).value;

      const total = r1.applied.length + r1.skipped.length;
      expect(total).toBeGreaterThan(40);
      expect(r2.applied.length + r2.skipped.length).toBe(total);

      // Cada migration aplicada por EXATAMENTE UMA das duas: nenhuma foi
      // aplicada duas vezes, e nenhuma ficou de fora.
      const aplicadas = [...r1.applied, ...r2.applied];
      expect(new Set(aplicadas).size).toBe(aplicadas.length);
      expect(aplicadas.length).toBe(total);

      const { rows } = await a.query<{ nome: string; vezes: number }>(
        `SELECT name AS nome, count(*)::int AS vezes
           FROM aurora.schema_migrations GROUP BY name HAVING count(*) > 1`
      );
      expect(rows).toEqual([]);

      const { rows: contagem } = await a.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM aurora.schema_migrations`
      );
      expect(contagem[0].total).toBe(total);
    } finally {
      await a.end();
      await b.end();
      // Sem conexão aberta, o DROP passa; com uma aberta, o PostgreSQL recusa
      // e o banco de teste fica para trás em toda execução.
      await admin.query(`DROP DATABASE IF EXISTS ${nome}`);
    }
  }, 300_000);
});

/* -------------------------------------------------------------------------- */

describe.skipIf(!rodar)('retentativa simultânea da mesma operação de campo', () => {
  /*
   * O CENÁRIO QUE O PGLITE NÃO CONSEGUE ENCENAR.
   *
   * O aparelho manda o comando, o sinal cai, e a retentativa parte ANTES de a
   * primeira ter terminado no servidor. Não é hipótese: é o que um cliente HTTP
   * com tempo-limite curto faz numa rede de hospital.
   *
   * Com uma conexão só, as duas tentativas seriam serializadas pelo próprio
   * driver e o teste passaria sem provar nada. São necessárias duas conexões
   * FÍSICAS disputando o mesmo índice único.
   */
  it('as duas chegam juntas, o trabalho acontece uma vez, e ambas recebem o mesmo desfecho', async () => {
    const op = { id: newId(), route: 'POST /work-orders', body: { titulo: 'Simultânea' } };
    let execucoes = 0;

    const tentativa = () =>
      withClientOperation(db, ctxA, op, async () => {
        execucoes++;
        /*
         * A pausa é o que garante a SOBREPOSIÇÃO. Sem ela, a primeira poderia
         * terminar antes de a segunda começar, e o teste viraria o mesmo caso
         * sequencial que já está coberto — passaria sempre, provando menos.
         */
        await new Promise((r) => setTimeout(r, 120));
        return { numero: `OS-${execucoes}` };
      });

    const [um, dois] = await Promise.all([tentativa(), tentativa()]);

    // UMA execução. A segunda esperou no índice único e leu o desfecho da
    // primeira em vez de fazer o trabalho de novo.
    expect(execucoes).toBe(1);

    const feita = [um, dois].filter((r) => !r.replayed);
    const repetida = [um, dois].filter((r) => r.replayed);
    expect(feita).toHaveLength(1);
    expect(repetida).toHaveLength(1);

    // E as duas contam a MESMA coisa: qual delas chegou primeiro é irrelevante
    // para quem está em campo.
    expect((feita[0] as { value: { numero: string } }).value.numero).toBe('OS-1');
    expect(repetida[0]).toMatchObject({ body: { numero: 'OS-1' } });

    const { rows } = await admin.query(
      `SELECT count(*)::int AS total FROM aurora.client_operations WHERE client_operation_id = $1`,
      [op.id]
    );
    expect(rows[0].total).toBe(1);
  });

  it('vinte tentativas ao mesmo tempo executam uma vez só', async () => {
    /*
     * Duas provam a exclusão mútua; vinte provam que ela não depende de sorte no
     * escalonamento. É barato, e é a diferença entre "passou" e "passa sempre".
     */
    const op = { id: newId(), route: 'POST /work-orders', body: { titulo: 'Vinte' } };
    let execucoes = 0;

    const resultados = await Promise.all(
      Array.from({ length: 20 }, () =>
        withClientOperation(db, ctxA, op, async () => {
          execucoes++;
          await new Promise((r) => setTimeout(r, 30));
          return { numero: 'OS-UNICA' };
        })
      )
    );

    expect(execucoes).toBe(1);
    expect(resultados.filter((r) => !r.replayed)).toHaveLength(1);
    for (const r of resultados) {
      const corpo = r.replayed ? r.body : r.value;
      expect(corpo).toEqual({ numero: 'OS-UNICA' });
    }
  });
});

/* -------------------------------------------------------------------------- */
/* PR #57 (Anderson, 24–25/11/2026): contrato parado, renovação, planos e horas */
/* -------------------------------------------------------------------------- */

describe.skipIf(!rodar)('contrato parado, renovação e planos num servidor de verdade', () => {
  let hoje: string;
  const dia = (n: number) =>
    new Date(Date.parse(`${hoje}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const emA = <T>(fn: (s: TenantSession) => Promise<T>) => withTenant(db, ctxA, fn);

  beforeAll(async () => {
    hoje = await emA((s) => organizationToday(s));
  });

  async function cenario(nome: string) {
    return emA(async (s) => {
      const tipos = await provisionStarterLocationTypes(s);
      const cliente = await createCustomer(s, { name: `${nome} ${Date.now()}` });
      const unidade = await createLocation(s, {
        customerId: cliente,
        locationTypeId: tipos.get('unidade')!,
        name: 'Unidade',
      });
      const setor = await createLocation(s, {
        customerId: cliente,
        parentId: unidade,
        locationTypeId: tipos.get('setor')!,
        name: 'UTI',
      });
      const cat = await createAssetCategory(s, { name: `Cat ${nome} ${Date.now()}` });
      const ativo = await createAsset(s, {
        name: `Equip ${nome}`,
        customerId: cliente,
        assetCategoryId: cat,
        locationId: setor,
      });
      return { cliente, setor, ativo };
    });
  }
  async function contrato(cliente: string, inicio: string, fim: string, auto: boolean) {
    return emA(async (s) => {
      const id = await createContract(s, {
        customerId: cliente,
        kind: 'full_service',
        startsOn: inicio,
        endsOn: fim,
        autoRenew: auto,
      });
      await addCoverage(s, { contractId: id, kind: 'customer' });
      await activateContract(s, id);
      return id;
    });
  }

  it('duas varreduras ao mesmo tempo renovam a vigência UMA vez', async () => {
    const c = await cenario('Renova');
    const k = await contrato(c.cliente, dia(-29), hoje, true);
    const feitas = await Promise.all([
      emA((s) => sweepContractRenewals(s, hoje)),
      emA((s) => sweepContractRenewals(s, hoje)),
      emA((s) => sweepContractRenewals(s, hoje)),
    ]);
    expect(feitas.flat().filter((f) => f.contractId === k)).toHaveLength(1);
    const { rows } = await admin.query(
      `SELECT r.previous_ends_on::text AS de, r.new_ends_on::text AS para, ct.ends_on::text AS fim
         FROM aurora.contract_renewals r JOIN aurora.contracts ct ON ct.id = r.contract_id WHERE ct.id = $1`,
      [k]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ de: hoje, fim: rows[0].para });
    expect(rows[0].para > hoje).toBe(true);
  });

  it('renovação que colidiria com o sucessor é desfeita (SAVEPOINT) e a varredura segue para os demais', async () => {
    const a = await cenario('Sucedido');
    const velho = await contrato(a.cliente, dia(-30), hoje, true);
    await contrato(a.cliente, dia(1), dia(400), false);
    const b = await cenario('Seguinte');
    const outro = await contrato(b.cliente, dia(-30), hoje, true);
    const feitas = (await emA((s) => sweepContractRenewals(s, hoje))).map((f) => f.contractId);
    expect(feitas).toContain(outro);
    expect(feitas).not.toContain(velho);
    const { rows } = await admin.query(`SELECT ends_on::text AS fim FROM aurora.contracts WHERE id = $1`, [
      velho,
    ]);
    expect(rows[0].fim).toBe(hoje);
  });

  it('suspenso: sob RLS real, A é barrado e B não enxerga nada; reativado, A volta', async () => {
    const c = await cenario('Parado');
    const k = await contrato(c.cliente, dia(-30), dia(300), false);
    const os = await emA((s) =>
      createWorkOrder(s, {
        customerId: c.cliente,
        workOrderTypeId: naturezaA,
        title: 'Atendimento',
        assetId: c.ativo,
      })
    );
    await emA((s) => holdContractService(s, k, 'suspended', 'Suspensão no servidor real'));
    const motivo = /Suspensão no servidor real/;
    await expect(
      emA((s) =>
        createWorkOrder(s, {
          customerId: c.cliente,
          workOrderTypeId: naturezaA,
          title: 'x',
          assetId: c.ativo,
        })
      )
    ).rejects.toThrow(motivo);
    await expect(
      emA((s) => addComment(s, { workOrderId: os.id, body: 'oi', visibility: 'internal' }))
    ).rejects.toThrow(motivo);
    expect(
      await withTenant(db, ctxB, (s) => serviceBlockFor(s, { customerId: c.cliente, assetId: c.ativo }))
    ).toBeNull();
    await expect(withTenant(db, ctxB, (s) => releaseContractService(s, k, null))).rejects.toThrow(
      /não encontrado/
    );
    await emA((s) => releaseContractService(s, k, null));

    // D-3: conclui com horário, e a apuração soma no servidor real.
    await emA(async (s) => {
      await transitionWorkOrder(s, os.id, 'in_progress');
      await transitionWorkOrder(s, os.id, 'completed', {
        resolution: 'feito',
        operationalResult: 'released',
        serviceStartedAt: new Date(Date.now() - 60 * 60_000),
        serviceEndedAt: new Date(Date.now() - 15 * 60_000),
      });
    });
    const horas = await emA((s) => technicalHours(s, k, dia(-1), hoje));
    expect(horas.totals.find((x) => x.group === 'corrective')).toMatchObject({ work_orders: 1, minutes: 45 });
  });

  it('plano por equipamento: suspenso dispensa, reativado devolve e gera a OS; o histórico é lido', async () => {
    const c = await cenario('Plano');
    const k = await contrato(c.cliente, dia(-30), dia(300), false);
    const chave = `prev_pg_${Date.now()}`;
    await emA(async (s) => {
      await createCatalogItem(s, {
        catalogKey: 'work_order_type',
        key: 'preventiva',
        label: 'Preventiva',
        systemKey: 'preventive',
      });
      const tpl = await createChecklistTemplate(s, { key: chave, title: 'Preventiva' });
      await addChecklistItem(s, { templateId: tpl, kind: 'boolean', label: 'Ok?' });
      await publishChecklist(s, tpl);
      await holdContractService(s, k, 'blocked', 'Bloqueio curto do plano');
    });
    const r = await emA((s) =>
      createGuidedPlan(
        s,
        {
          name: `Plano PG ${Date.now()}`,
          customerId: c.cliente,
          sectorId: c.setor,
          assetIds: [],
          items: [{ assetId: c.ativo, checklistTemplateKey: chave }],
          kind: 'preventive',
          checklistTemplateKey: null,
          frequencyUnit: 'year',
          frequencyInterval: 1,
          anchorDate: new Date(`${hoje}T00:00:00Z`),
          leadTimeDays: 0,
          toleranceDays: 5,
          autoGenerate: true,
        },
        { customerIds: null, locationPaths: null }
      )
    );
    expect(r).toMatchObject({ cyclesOpened: 1, workOrders: 0 });
    await emA((s) => releaseContractService(s, k, null));
    await emA((s) => restoreHeldCycleItems(s));
    const { rows } = await admin.query(
      `SELECT i.status::text AS status, cr.template_key FROM aurora.plan_cycle_items i
         JOIN aurora.checklist_responses cr ON cr.work_order_id = i.work_order_id WHERE i.task_id = $1`,
      [r.taskIds[0]]
    );
    expect(rows).toEqual([{ status: 'generated', template_key: chave }]);
    const historico = await emA((s) => planHistory(s, r.planId));
    expect(historico.map((h) => h.entity)).toEqual(expect.arrayContaining(['plan', 'task']));
  });

  it('as consultas de impacto da 0092 rodam inteiras, só leitura', async () => {
    const sql = readFileSync(
      join(__dirname, '..', '..', '..', '..', 'docs', 'auditoria', 'consultas-pre-deploy-0092.sql'),
      'utf8'
    ).replace(/^\\echo.*$/gm, '');
    const c = await admin.connect();
    try {
      await c.query(sql);
    } finally {
      c.release();
    }
  });
});
