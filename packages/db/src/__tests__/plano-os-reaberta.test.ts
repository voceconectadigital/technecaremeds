/**
 * Preventiva REABERTA não conta como executada (migration 0094).
 *
 * Reproduzido na homologação de 22/12/2026: a OS fechada e reaberta deixava o
 * item do plano como "feito"; cancelada em seguida, o equipamento ficava sem
 * preventiva e o ciclo continuava com 100% de conformidade.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { newId, buildContext, PERMISSION_KEYS } from '@aurora/domain';
import { withTenant, type TenantSession } from '../client';
import { createCustomer, createLocation, provisionStarterLocationTypes } from '../directory';
import { createCatalogItem } from '../catalogs';
import { createAssetCategory, createAsset } from '../assets';
import { provisionWorkOrderStates, transitionWorkOrder } from '../work-orders';
import { organizationToday } from '../contract-service';
import { createGuidedPlan } from '../plan-board';
import { createTestDatabase, seedOrganization, type TestDatabase } from '../testing/harness';

const ORG = newId(),
  USER = newId(),
  MEM = newId();
const ctx = buildContext({
  organizationId: ORG,
  actorId: USER,
  membershipId: MEM,
  requestId: 'plano-reaberta',
  permissions: PERMISSION_KEYS,
});

let t: TestDatabase;
let plano: string;
const em = <T>(fn: (s: TenantSession) => Promise<T>) => withTenant(t.db, ctx, fn);

const itens = () =>
  em((s) =>
    s.query<{ asset_id: string; item: string; os_id: string | null; feitos: number }>(
      `SELECT i.asset_id, i.status::text AS item, i.work_order_id AS os_id, c.done_count AS feitos
         FROM aurora.plan_cycle_items i JOIN aurora.plan_cycles c ON c.id = i.cycle_id
        WHERE c.plan_id = $1 ORDER BY i.asset_id`,
      [plano]
    )
  );

const concluirEFechar = (os: string) =>
  em(async (s) => {
    await transitionWorkOrder(s, os, 'completed', {
      serviceStartedAt: new Date(Date.now() - 3_600_000),
      serviceEndedAt: new Date(Date.now() - 60_000),
      operationalResult: 'released',
      resolution: 'Preventiva executada',
    });
    await transitionWorkOrder(s, os, 'validated');
    await transitionWorkOrder(s, os, 'closed');
  });

beforeAll(async () => {
  t = await createTestDatabase();
  await seedOrganization(
    t,
    { organizationId: ORG, userId: USER, membershipId: MEM },
    { slug: 'plano-reaberta', name: 'Prestadora', email: 'a@plano-reaberta.test', userName: 'Ana' }
  );
  await em(async (s) => {
    await provisionWorkOrderStates(s);
    await createCatalogItem(s, {
      catalogKey: 'work_order_type',
      key: 'preventiva',
      label: 'Preventiva',
      systemKey: 'preventive',
    });
    const cat = await createAssetCategory(s, { name: 'Ultrassom' });
    const tipos = await provisionStarterLocationTypes(s);
    const cliente = await createCustomer(s, { name: 'Cliente sintético' });
    const unidade = await createLocation(s, {
      customerId: cliente,
      locationTypeId: tipos.get('unidade')!,
      name: 'Unidade',
    });
    const setor = await createLocation(s, {
      customerId: cliente,
      parentId: unidade,
      locationTypeId: tipos.get('setor')!,
      name: 'Imagem',
    });
    for (const name of ['Ultrassom 1', 'Ultrassom 2'])
      await createAsset(s, { name, customerId: cliente, assetCategoryId: cat, locationId: setor });
    const r = await createGuidedPlan(
      s,
      {
        name: 'Preventiva mensal',
        customerId: cliente,
        sectorId: setor,
        assetIds: [],
        kind: 'preventive',
        frequencyUnit: 'month',
        frequencyInterval: 1,
        anchorDate: new Date(`${await organizationToday(s)}T00:00:00Z`),
        leadTimeDays: 10,
        toleranceDays: 5,
        autoGenerate: true,
      },
      { customerIds: null, locationPaths: null }
    );
    plano = r.planId;
  });
}, 180_000);

afterAll(async () => {
  await t?.close();
});

describe('o item do plano acompanha a OS reaberta', () => {
  it('fechada conta; reaberta deixa de contar; concluída de novo volta a contar uma vez', async () => {
    const os = (await itens())[0]!.os_id!;
    await em((s) => transitionWorkOrder(s, os, 'in_progress'));
    await concluirEFechar(os);
    expect((await itens())[0]).toMatchObject({ item: 'done', feitos: 1 });

    await em((s) => transitionWorkOrder(s, os, 'in_progress', { reopenReason: 'Medição a refazer' }));
    const reaberta = await itens();
    expect(reaberta[0]).toMatchObject({ item: 'generated', os_id: os, feitos: 0 });
    expect(reaberta[1]!.item).toBe('generated'); // o outro equipamento não é tocado

    await concluirEFechar(os);
    expect((await itens())[0]).toMatchObject({ item: 'done', os_id: os, feitos: 1 });
  });

  it('reaberta e cancelada devolve o item a pendente: a preventiva não foi feita', async () => {
    const os = (await itens())[0]!.os_id!;
    await em(async (s) => {
      await transitionWorkOrder(s, os, 'in_progress', { reopenReason: 'Equipamento errado' });
      await transitionWorkOrder(s, os, 'cancelled', { cancellationReason: 'Serviço não realizado' });
    });
    expect((await itens())[0]).toMatchObject({ item: 'pending', os_id: null, feitos: 0 });
  });
});
