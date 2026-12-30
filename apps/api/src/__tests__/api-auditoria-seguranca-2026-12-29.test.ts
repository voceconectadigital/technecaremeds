/**
 * Aurora — auditoria de segurança de 29/12/2026.
 *
 *   · escopo na importação: o gestor restrito a um cliente lia, processava e criava
 *     lote de outro cliente da mesma organização;
 *   · escopo no CORPO: OS, contrato, documento e importação direta aceitavam o
 *     cliente (ou o equipamento, o local, a OS) fora do alcance de quem cria;
 *   · IT-SEC-15: a origem da trilha não aceita `job` nem `import` de fora.
 *
 * O IT-SEC-01 (convite) está em `api-credenciais`, que sobe a API com senha de verdade.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { createTestDatabase, type TestDatabase } from '@aurora/db/testing/harness';
import { withTenant, createAsset, createCustomer, createLocation, provisionDocumentTypes } from '@aurora/db';
import { auth, criarOrganizacao, criarPessoa, ctxSistema, subirApi, type OrgDeTeste } from './apoio/cenario';

let t: TestDatabase;
let app: INestApplication;
let http: ReturnType<typeof request>;
let A: OrgDeTeste;
/** O segundo hospital da MESMA organização: a RLS não o esconde, só o escopo. */
let outro: { cliente: string; local: string; ativo: string; lote: string; os: string };
let meuAtivo: string;
let gestor: { email: string };
let financeiro: { email: string };
let tipoDocumento: string;

const lote = (customer_id: string) => ({
  kind: 'assets',
  mode: 'sample',
  external_source: 'arkmeds',
  customer_id,
});
const os = (customer_id: string, extra: Record<string, unknown> = {}) => ({
  customer_id,
  work_order_type_id: A.natureza,
  title: 'Ventilador não liga',
  priority: 'urgent',
  ...extra,
});
const post = (email: string, caminho: string, corpo: Record<string, unknown> = {}) =>
  http.post(caminho).set(auth(email)).send(corpo);
const contar = async (tabela: string) =>
  (await t.raw(`SELECT count(*)::int AS n FROM aurora.${tabela}`))[0]!.n as number;

beforeAll(async () => {
  t = await createTestDatabase();
  A = await criarOrganizacao(t, 'seg-1229');
  gestor = await criarPessoa(t, A, 'gestor-restrito', 'maintenance_manager', { customerIds: [A.cliente] });
  financeiro = await criarPessoa(t, A, 'financeiro', 'finance', { customerIds: [A.cliente] });
  ({ app, http } = await subirApi(t.db));

  const criados = await withTenant(t.db, ctxSistema(A.org), async (s) => {
    const cliente = await createCustomer(s, { name: 'Hospital fora do alcance', isInternal: false });
    const [tipo] = await s.query<{ location_type_id: string }>(
      `SELECT location_type_id FROM aurora.locations WHERE id = $1`,
      [A.unidade]
    );
    const local = await createLocation(s, {
      customerId: cliente,
      locationTypeId: tipo!.location_type_id,
      name: 'Sede',
    });
    const base = { assetCategoryId: A.categoria, name: 'Ventilador' };
    const ativo = await createAsset(s, { ...base, customerId: cliente, locationId: local });
    const meu = await createAsset(s, { ...base, customerId: A.cliente, locationId: A.setor });
    const tipos = await provisionDocumentTypes(s);
    tipoDocumento = [...tipos.values()][0]!;
    return { cliente, local, ativo, meu };
  });
  meuAtivo = criados.meu;
  const doOutro = await post(A.email, '/v1/imports', lote(criados.cliente));
  expect(doOutro.status).toBe(201);
  const osDoOutro = await post(A.email, '/v1/work-orders', os(criados.cliente));
  expect(osDoOutro.status).toBe(201);
  outro = { ...criados, lote: doOutro.body.id, os: osDoOutro.body.id };
}, 120_000);

afterAll(async () => {
  await app?.close();
  await t?.close();
});

describe('importação respeita o cliente de quem está restrito', () => {
  it('a lista só traz os lotes do cliente dele', async () => {
    const meu = await post(gestor.email, '/v1/imports', lote(A.cliente));
    expect(meu.status).toBe(201);
    const ids = async (email: string) =>
      (await http.get('/v1/imports').set(auth(email))).body.items.map((i: { id: string }) => i.id);
    expect(await ids(gestor.email)).toEqual([meu.body.id]);
    expect((await ids(A.email)).sort()).toEqual([meu.body.id, outro.lote].sort());
    expect((await http.get(`/v1/imports/${meu.body.id}`).set(auth(gestor.email))).status).toBe(200);
  });

  it('o lote de outro cliente não existe para ele: 404 ao ler, carregar linhas e processar', async () => {
    const linhas = { rows: [{ line: 2, raw: { external_id: '1', name: 'X' } }] };
    expect((await http.get(`/v1/imports/${outro.lote}`).set(auth(gestor.email))).status).toBe(404);
    expect((await http.get(`/v1/imports/${outro.lote}/rows`).set(auth(gestor.email))).status).toBe(404);
    expect((await post(gestor.email, `/v1/imports/${outro.lote}/rows`, linhas)).status).toBe(404);
    expect((await post(gestor.email, `/v1/imports/${outro.lote}/run`)).status).toBe(404);
  });

  it('não abre lote nem importa direto para outro cliente', async () => {
    const antes = [await contar('import_batches'), await contar('assets')];
    expect((await post(gestor.email, '/v1/imports', lote(outro.cliente))).status).toBe(404);
    const direta = await post(gestor.email, '/v1/assets/import', {
      customer_id: outro.cliente,
      rows: [{ name: 'Forjado', category: 'Ventilador Pulmonar' }],
    });
    expect(direta.status).toBe(404);
    expect([await contar('import_batches'), await contar('assets')]).toEqual(antes);
  });
});

describe('criação não aceita, no corpo, registro fora do alcance', () => {
  it('ordem de serviço: cliente, equipamento ou local de outro cliente → 404, sem gravar', async () => {
    const antes = await contar('work_orders');
    for (const corpo of [
      os(outro.cliente),
      os(A.cliente, { asset_id: outro.ativo }),
      os(A.cliente, { location_id: outro.local }),
      // O nome de campo da outra convenção não serve de disfarce.
      os(outro.cliente, { customerId: A.cliente }),
    ]) {
      expect((await post(gestor.email, '/v1/work-orders', corpo)).status).toBe(404);
    }
    // Barra no fim e maiúsculas chegam ao mesmo handler: também não escapam.
    expect((await post(gestor.email, '/v1/Work-Orders/', os(outro.cliente))).status).toBe(404);
    expect(await contar('work_orders')).toBe(antes);

    const minha = os(A.cliente, { asset_id: meuAtivo, location_id: A.setor });
    expect((await post(gestor.email, '/v1/work-orders', minha)).status).toBe(201);
  });

  it('contrato', async () => {
    const contrato = (customerId: string) => ({
      customerId,
      kind: 'full_service',
      title: 'Contrato',
      startsOn: '2026-01-01',
      endsOn: '2026-12-31',
    });
    expect((await post(financeiro.email, '/v1/contracts', contrato(outro.cliente))).status).toBe(404);
    expect((await post(financeiro.email, '/v1/contracts', contrato(A.cliente))).status).toBe(201);
  });

  it('documento: cliente, equipamento ou OS', async () => {
    const documento = (extra: Record<string, unknown>) => ({
      documentTypeId: tipoDocumento,
      title: 'Relatório',
      ...extra,
    });
    for (const extra of [
      { customerId: outro.cliente },
      { customerId: A.cliente, assetId: outro.ativo },
      { customerId: A.cliente, workOrderId: outro.os },
    ]) {
      expect((await post(gestor.email, '/v1/documents', documento(extra))).status).toBe(404);
    }
    const meu = documento({ customerId: A.cliente, assetId: meuAtivo });
    expect((await post(gestor.email, '/v1/documents', meu)).status).toBe(201);
  });
});

describe('IT-SEC-15 · origem da trilha', () => {
  it.each([
    ['job', 'api'],
    ['import', 'api'],
    ['pwa', 'pwa'],
  ])('cabeçalho "%s" é gravado como "%s"', async (declarada, gravada) => {
    const r = await post(A.email, '/v1/work-orders', os(A.cliente)).set('x-aurora-source', declarada);
    expect(r.status).toBe(201);
    const [linha] = await t.raw(
      `SELECT source FROM aurora.audit_logs
        WHERE entity_type = 'work_orders' AND entity_id = $1 ORDER BY occurred_at LIMIT 1`,
      [r.body.id]
    );
    expect(linha?.source).toBe(gravada);
  });
});
