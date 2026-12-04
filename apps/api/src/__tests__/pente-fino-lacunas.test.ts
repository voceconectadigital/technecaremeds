/**
 * Aurora — lacunas da rodada de pendências (PF-14 residual e equipe da OS).
 *
 * Adversarial como a suíte do pente-fino: cada regra é provada pelo lado que
 * recusa E pelo lado que passa.
 *
 *   · peça de estoque lançada na OS segue a regra de execução — e o almoxarife,
 *     que não executa OS, não é afetado;
 *   · `PATCH /work-orders/:id/team`: permissão, organização, equipe ativa, OS
 *     encerrada, versão, escopo — e o efeito (o membro da equipe passa a
 *     executar; tirar a equipe tira o direito);
 *   · o pacote do dia traz as OS da equipe (no escopo), o parecer gravado e a
 *     exigência do parecer.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import {
  withTenant,
  assignRole,
  createCustomer,
  createWorkOrder,
  createTeam,
  addTeamMember,
  createLocation,
  createWarehouse,
  createItem,
  recordMovement,
  transitionWorkOrder,
} from '@aurora/db';
import { workOrderSetTeam } from '@aurora/contracts';
import { createTestDatabase, type TestDatabase } from '@aurora/db/testing/harness';
import { auth, criarOrganizacao, criarPessoa, ctxSistema, subirApi, type OrgDeTeste } from './apoio/cenario';

let t: TestDatabase;
let app: INestApplication;
let http: ReturnType<typeof request>;
let A: OrgDeTeste;
let B: OrgDeTeste;
let tecA: { mem: string; email: string };
let tecB: { mem: string; email: string };
let tecEquipe: { mem: string; email: string };
let almox: { mem: string; email: string };
let almoxTecnico: { mem: string; email: string };
let coord: { mem: string; email: string };
let coordDeFora: { mem: string; email: string };
let tecDeFora: { mem: string; email: string };
let almoxDeFora: { mem: string; email: string };
let metroDeFora: { mem: string; email: string };
let metroB: { mem: string; email: string };
let gestor: { mem: string; email: string };
let equipe = '';
let equipeB = '';
let central = '';
let filtro = '';

async function novaOs(titulo: string, responsavel: string | null = null): Promise<string> {
  return withTenant(t.db, ctxSistema(A.org), async (s) => {
    const { id } = await createWorkOrder(s, {
      customerId: A.cliente,
      locationId: A.setor,
      workOrderTypeId: A.natureza,
      title: titulo,
      assigneeMembershipId: responsavel,
      publish: true,
    });
    return id;
  });
}

const usar = (email: string, os: string, qty = 1) =>
  http
    .post(`/v1/inventory/work-orders/${os}/parts`)
    .set(auth(email))
    .send({ item_id: filtro, warehouse_id: central, qty });

const definirEquipe = (email: string, os: string, corpo: Record<string, unknown>) =>
  http.patch(`/v1/work-orders/${os}/team`).set(auth(email)).send(corpo);

async function movimentosDaOs(os: string): Promise<number> {
  const [r] = await t.raw(
    `SELECT count(*)::int AS c FROM aurora.stock_movements WHERE ref_type = 'work_order' AND ref_id = $1`,
    [os]
  );
  return Number(r!.c);
}

beforeAll(async () => {
  t = await createTestDatabase();
  A = await criarOrganizacao(t, 'lacunas-a');
  B = await criarOrganizacao(t, 'lacunas-b');
  tecA = await criarPessoa(t, A, 'tec.a', 'technician');
  tecB = await criarPessoa(t, A, 'tec.b', 'operator');
  tecEquipe = await criarPessoa(t, A, 'tec.equipe', 'technician');
  almox = await criarPessoa(t, A, 'almox', 'storekeeper');
  almoxTecnico = await criarPessoa(t, A, 'almox.tecnico', 'storekeeper');
  coord = await criarPessoa(t, A, 'coord', 'coordinator');

  // Escopo restrito a OUTRO cliente da mesma organização.
  const outroCliente = await withTenant(t.db, ctxSistema(A.org), (s) =>
    createCustomer(s, { name: 'Hospital de fora', isInternal: false })
  );
  coordDeFora = await criarPessoa(t, A, 'coord.fora', 'coordinator', { customerIds: [outroCliente] });
  tecDeFora = await criarPessoa(t, A, 'tec.fora', 'technician', { customerIds: [outroCliente] });
  almoxDeFora = await criarPessoa(t, A, 'almox.fora', 'storekeeper', { customerIds: [outroCliente] });
  metroDeFora = await criarPessoa(t, A, 'metro.fora', 'metrologist', { customerIds: [outroCliente] });
  metroB = await criarPessoa(t, B, 'metro.b', 'metrologist');
  gestor = await criarPessoa(t, A, 'gestor.manutencao', 'maintenance_manager');

  await withTenant(t.db, ctxSistema(A.org), async (s) => {
    // Almoxarife que TAMBÉM é técnico: as permissões se somam.
    await assignRole(s, almoxTecnico.mem, A.papeis.get('technician')!);
    equipe = await createTeam(s, { name: 'Equipe UTI' });
    await addTeamMember(s, equipe, tecEquipe.mem);
    // O técnico de fora do escopo também é da equipe: a equipe é da organização.
    await addTeamMember(s, equipe, tecDeFora.mem);
    central = await createWarehouse(s, { name: 'Central' });
    filtro = await createItem(s, { sku: 'LAC-FLT', name: 'Filtro HEPA' });
    await recordMovement(s, {
      itemId: filtro,
      warehouseId: central,
      kind: 'receipt',
      qty: 100,
      unitCost: 10,
    });
  });
  equipeB = await withTenant(t.db, ctxSistema(B.org), (s) => createTeam(s, { name: 'Equipe de B' }));

  ({ app, http } = await subirApi(t.db));
}, 120_000);

afterAll(async () => {
  await app?.close();
  await t?.close();
});

/* ------------------------------------------------------------------------ */

describe('PF-14 · peça de estoque lançada na OS segue a regra de execução', () => {
  it('técnico/operador sem ser o responsável nem da equipe: 403 com o motivo, e nada sai do estoque', async () => {
    const os = await novaOs('Peça na OS do técnico A', tecA.mem);
    const r = await usar(tecB.email, os);
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(r.body.message).toMatch(/não está atribuída a você/);
    expect(await movimentosDaOs(os)).toBe(0);
  });

  it('o responsável lança a peça (201) e o movimento fica ligado à OS', async () => {
    const os = await novaOs('Peça do responsável', tecA.mem);
    const r = await usar(tecA.email, os);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await movimentosDaOs(os)).toBe(1);
  });

  it('o almoxarife, que não executa OS, lança em qualquer OS — inclusive sem responsável', async () => {
    const deOutro = await novaOs('Balcão: OS do técnico A', tecA.mem);
    const semNinguem = await novaOs('Balcão: OS sem responsável');
    expect((await usar(almox.email, deOutro)).status).toBe(201);
    expect((await usar(almox.email, semNinguem)).status).toBe(201);
  });

  it('quem acumula almoxarife e técnico fica com a regra mais estreita (403 na OS de outro)', async () => {
    const os = await novaOs('OS do técnico A, almoxarife-técnico tenta', tecA.mem);
    const r = await usar(almoxTecnico.email, os);
    expect(r.status).toBe(403);
    // Na própria OS, lança normalmente.
    const minha = await novaOs('OS do almoxarife-técnico', almoxTecnico.mem);
    expect((await usar(almoxTecnico.email, minha)).status).toBe(201);
  });

  it('fora do escopo é 404 antes da regra, mesmo sendo da equipe da OS', async () => {
    const os = await novaOs('OS da equipe, cliente A');
    await withTenant(t.db, ctxSistema(A.org), (s) =>
      s.query(`UPDATE aurora.work_orders SET team_id = $2 WHERE id = $1`, [os, equipe])
    );
    expect((await usar(tecDeFora.email, os)).status).toBe(404);
  });

  it('a recusa pela fila de campo é preservada: o reenvio com a mesma operação devolve o mesmo 403', async () => {
    const os = await novaOs('Fila: OS de outro', tecA.mem);
    const op = '0193dd00-1111-7000-8000-0000000000a1';
    const corpo = { item_id: filtro, warehouse_id: central, qty: 1 };
    const r1 = await http
      .post(`/v1/inventory/work-orders/${os}/parts`)
      .set({ ...auth(tecB.email), 'x-aurora-client-operation': op })
      .send(corpo);
    const r2 = await http
      .post(`/v1/inventory/work-orders/${os}/parts`)
      .set({ ...auth(tecB.email), 'x-aurora-client-operation': op })
      .send(corpo);
    expect(r1.status).toBe(403);
    expect(r2.status).toBe(403);
    expect(await movimentosDaOs(os)).toBe(0);
  });
});

/* ------------------------------------------------------------------------ */

describe('PATCH /work-orders/:id/team · a equipe da OS', () => {
  it('quem não atribui OS (técnico) não define equipe: 403 nomeando work_order.assign', async () => {
    const os = await novaOs('Equipe: técnico tenta', tecA.mem);
    const r = await definirEquipe(tecA.email, os, { team_id: equipe });
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).toContain('work_order.assign');
  });

  it('o coordenador define; a resposta cabe no contrato e a ficha mostra a equipe', async () => {
    const os = await novaOs('Equipe: coordenador define', tecA.mem);
    const r = await definirEquipe(coord.email, os, { team_id: equipe });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const corpo = workOrderSetTeam.response.parse(r.body);
    expect(corpo.team_id).toBe(equipe);

    const ficha = await http.get(`/v1/work-orders/${os}`).set(auth(coord.email));
    expect(ficha.body.team_id).toBe(equipe);
    expect(ficha.body.team_name).toBe('Equipe UTI');
    // O responsável individual não foi tocado.
    expect(ficha.body.assignee_membership_id).toBe(tecA.mem);
  });

  it('o efeito: o membro da equipe passa a executar; tirar a equipe (null) tira o direito', async () => {
    const os = await novaOs('Equipe: efeito na execução', tecA.mem);
    expect((await usar(tecEquipe.email, os)).status).toBe(403);
    expect(
      (
        await http
          .post(`/v1/work-orders/${os}/transitions`)
          .set(auth(tecEquipe.email))
          .send({ to: 'in_progress' })
      ).status
    ).toBe(403);

    expect((await definirEquipe(coord.email, os, { team_id: equipe })).status).toBe(200);
    expect((await usar(tecEquipe.email, os)).status).toBe(201);
    expect(
      (
        await http
          .post(`/v1/work-orders/${os}/transitions`)
          .set(auth(tecEquipe.email))
          .send({ to: 'in_progress' })
      ).status
    ).toBe(201);

    const tirar = await definirEquipe(coord.email, os, { team_id: null });
    expect(tirar.status).toBe(200);
    expect(tirar.body.team_id).toBeNull();
    expect((await usar(tecEquipe.email, os)).status).toBe(403);
  });

  it('equipe de OUTRA organização é 404 (não existe aqui), e a OS não muda', async () => {
    const os = await novaOs('Equipe: de outra organização');
    const r = await definirEquipe(coord.email, os, { team_id: equipeB });
    expect(r.status).toBe(404);
    const [w] = await t.raw(`SELECT team_id FROM aurora.work_orders WHERE id = $1`, [os]);
    expect(w!.team_id).toBeNull();
  });

  it('equipe inativa ou apagada não recebe ordem nova (422 em team_id)', async () => {
    const os = await novaOs('Equipe: inativa');
    const [inativa, apagada] = await withTenant(t.db, ctxSistema(A.org), async (s) => {
      const i = await createTeam(s, { name: 'Equipe desativada' });
      const a = await createTeam(s, { name: 'Equipe apagada' });
      await s.query(`UPDATE aurora.teams SET status = 'inactive' WHERE id = $1`, [i]);
      await s.query(`UPDATE aurora.teams SET deleted_at = now() WHERE id = $1`, [a]);
      return [i, a];
    });
    for (const id of [inativa, apagada]) {
      const r = await definirEquipe(coord.email, os, { team_id: id });
      expect(r.status, JSON.stringify(r.body)).toBe(422);
      expect(JSON.stringify(r.body)).toContain('team_id');
    }
  });

  it('OS cancelada não muda de equipe (409)', async () => {
    const os = await novaOs('Equipe: cancelada');
    await withTenant(t.db, ctxSistema(A.org), (s) =>
      transitionWorkOrder(s, os, 'cancelled', { cancellationReason: 'aberta por engano' })
    );
    const r = await definirEquipe(coord.email, os, { team_id: equipe });
    expect(r.status).toBe(409);
  });

  it('versão desatualizada (a OS mudou de situação no meio do caminho) é 409; a certa passa', async () => {
    const os = await novaOs('Equipe: versão', tecA.mem);
    const ficha = await http.get(`/v1/work-orders/${os}`).set(auth(coord.email));
    const versao = ficha.body.version as number;
    // O técnico inicia a OS enquanto o coordenador olha a ficha carregada antes.
    expect(
      (await http.post(`/v1/work-orders/${os}/transitions`).set(auth(tecA.email)).send({ to: 'in_progress' }))
        .status
    ).toBe(201);
    const velha = await definirEquipe(coord.email, os, { team_id: equipe, version: versao });
    expect(velha.status).toBe(409);
    expect(velha.body.details).toMatchObject({ expected_version: versao, current_version: versao + 1 });

    const certa = await definirEquipe(coord.email, os, { team_id: equipe, version: versao + 1 });
    expect(certa.status, JSON.stringify(certa.body)).toBe(200);
    // A versão é a da SITUAÇÃO (sobe só em transição, gatilho da 0022): trocar a
    // equipe não a mexe, e um arrastar de cartão concorrente não vira conflito falso.
    expect(certa.body.version).toBe(versao + 1);
  });

  it('corpo fora do contrato é 422: sem team_id, id malformado, campo a mais', async () => {
    const os = await novaOs('Equipe: corpo inválido');
    for (const corpo of [
      {},
      { team_id: 'nao-e-uuid' },
      { team_id: equipe, assignee_membership_id: tecA.mem },
    ]) {
      const r = await definirEquipe(coord.email, os, corpo);
      expect(r.status, JSON.stringify(corpo)).toBe(422);
    }
  });

  it('coordenador de outro escopo: a OS "não existe" para ele (404)', async () => {
    const os = await novaOs('Equipe: fora do escopo do coordenador');
    expect((await definirEquipe(coordDeFora.email, os, { team_id: equipe })).status).toBe(404);
  });

  it('a troca de equipe fica na trilha de auditoria da OS', async () => {
    const os = await novaOs('Equipe: auditoria');
    await definirEquipe(coord.email, os, { team_id: equipe });
    const linhas = await t.raw(
      `SELECT count(*)::int AS c FROM aurora.audit_logs
        WHERE entity_type = 'work_orders' AND entity_id = $1 AND action = 'update'
          AND changes ? 'team_id'`,
      [os]
    );
    expect(Number(linhas[0]!.c)).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------------ */

describe('pacote do dia · OS da equipe (PF-14)', () => {
  it('o membro da equipe recebe a OS da equipe; quem é da equipe mas está fora do escopo, não', async () => {
    const os = await novaOs('Pacote: OS da equipe');
    expect((await definirEquipe(coord.email, os, { team_id: equipe })).status).toBe(200);

    const doMembro = await http.get('/v1/field/sync').set(auth(tecEquipe.email));
    expect(doMembro.status).toBe(200);
    expect(doMembro.body.work_orders.map((o: { id: string }) => o.id)).toContain(os);

    const deFora = await http.get('/v1/field/sync').set(auth(tecDeFora.email));
    expect(deFora.status).toBe(200);
    expect(deFora.body.work_orders.map((o: { id: string }) => o.id)).not.toContain(os);

    // Quem não é da equipe nem responsável, não recebe.
    const outro = await http.get('/v1/field/sync').set(auth(tecB.email));
    expect(outro.body.work_orders.map((o: { id: string }) => o.id)).not.toContain(os);
  });
});

/* ------------------------------------------------------------------------ */

describe('gestão de equipes (BL-017): criar, editar, ativar e desativar, compor', () => {
  const criar = (email: string, corpo: Record<string, unknown>) =>
    http.post('/v1/teams').set(auth(email)).send(corpo);
  const editar = (email: string, id: string, corpo: Record<string, unknown>) =>
    http.patch(`/v1/teams/${id}`).set(auth(email)).send(corpo);
  const incluir = (email: string, id: string, mem: string, role_in_team = 'member') =>
    http.put(`/v1/teams/${id}/members/${mem}`).set(auth(email)).send({ role_in_team });
  const retirar = (email: string, id: string, mem: string) =>
    http.delete(`/v1/teams/${id}/members/${mem}`).set(auth(email));

  it('sem team.manage (coordenador, técnico): 403; administrador e gestor de manutenção criam', async () => {
    expect((await criar(coord.email, { name: 'Equipe do coordenador' })).status).toBe(403);
    expect((await criar(tecA.email, { name: 'Equipe do técnico' })).status).toBe(403);

    const r = await criar(A.email, { name: 'Equipe Centro Cirúrgico', code: 'CC' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const g = await criar(gestor.email, { name: 'Equipe Imagem' });
    expect(g.status, JSON.stringify(g.body)).toBe(201);

    const lista = await http.get('/v1/teams').set(auth(A.email));
    const nova = lista.body.items.find((e: { id: string }) => e.id === r.body.id);
    expect(nova).toMatchObject({
      name: 'Equipe Centro Cirúrgico',
      code: 'CC',
      status: 'active',
      members: [],
    });
  });

  it('nome repetido (sem diferenciar maiúsculas) volta 409; corpo inválido, 422', async () => {
    expect((await criar(A.email, { name: 'Equipe Repetida' })).status).toBe(201);
    expect((await criar(A.email, { name: '  equipe repetida ' })).status).toBe(409);
    expect((await criar(A.email, { name: 'X' })).status).toBe(422);
    expect((await criar(A.email, { name: 'Equipe Extra', cobertura: 'tudo' })).status).toBe(422);
  });

  it('renomear, desativar e reativar: a inativa não recebe OS nova; a OS que já tinha continua com ela', async () => {
    const { body } = await criar(A.email, { name: 'Equipe Rotativa' });
    const id = body.id as string;
    const comEquipe = await novaOs('Equipe: desativada depois');
    expect((await definirEquipe(coord.email, comEquipe, { team_id: id })).status).toBe(200);

    const r = await editar(A.email, id, { name: 'Equipe Rotativa Noturna', code: 'RN', status: 'inactive' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ id, status: 'inactive' });

    const os = await novaOs('Equipe: inativa recusada');
    expect((await definirEquipe(coord.email, os, { team_id: id })).status).toBe(422);
    const [antiga] = await t.raw(`SELECT team_id FROM aurora.work_orders WHERE id = $1`, [comEquipe]);
    expect(antiga!.team_id).toBe(id);

    expect((await editar(A.email, id, { status: 'active' })).status).toBe(200);
    expect((await definirEquipe(coord.email, os, { team_id: id })).status).toBe(200);

    // Limpar o código com null; o nome fica.
    expect((await editar(A.email, id, { code: null })).status).toBe(200);
    const [linha] = await t.raw(`SELECT name, code FROM aurora.teams WHERE id = $1`, [id]);
    expect(linha).toMatchObject({ name: 'Equipe Rotativa Noturna', code: null });
  });

  it('editar sem permissão é 403; equipe de outra organização é 404', async () => {
    expect((await editar(coord.email, equipe, { status: 'inactive' })).status).toBe(403);
    expect((await editar(A.email, equipeB, { status: 'inactive' })).status).toBe(404);
    expect((await incluir(A.email, equipeB, tecA.mem)).status).toBe(404);
    const [b] = await t.raw(`SELECT status::text AS status FROM aurora.teams WHERE id = $1`, [equipeB]);
    expect(b!.status).toBe('active');
  });

  it('só pessoa da equipe interna entra: portal é 422, vínculo de outra organização é 404', async () => {
    const { body } = await criar(A.email, { name: 'Equipe Composição' });
    const portal = await criarPessoa(t, A, 'portal.equipe', 'requester', { seatType: 'portal' });
    expect((await incluir(A.email, body.id, portal.mem)).status).toBe(422);
    expect((await incluir(A.email, body.id, metroB.mem)).status).toBe(404);
    expect((await incluir(A.email, body.id, tecB.mem, 'chefe')).status).toBe(422);
    expect((await incluir(A.email, body.id, tecB.mem, 'lead')).status).toBe(200);
    // Repetir só muda a função (idempotente).
    expect((await incluir(A.email, body.id, tecB.mem, 'member')).status).toBe(200);
    const membros = await t.raw(`SELECT role_in_team FROM aurora.team_members WHERE team_id = $1`, [body.id]);
    expect(membros).toEqual([{ role_in_team: 'member' }]);
  });

  it('incluir dá o direito de executar; retirar o revoga na hora (403) e a OS sai do aparelho na sincronização seguinte', async () => {
    const { body } = await criar(A.email, { name: 'Equipe Revogação' });
    const id = body.id as string;
    const os = await novaOs('Equipe: revogação');
    expect((await definirEquipe(coord.email, os, { team_id: id })).status).toBe(200);

    // Antes de entrar: não executa nem recebe.
    expect((await usar(tecB.email, os)).status).toBe(403);

    expect((await incluir(A.email, id, tecB.mem)).status).toBe(200);
    const completo = await http.get('/v1/field/sync').set(auth(tecB.email));
    expect(completo.body.work_orders.map((o: { id: string }) => o.id)).toContain(os);
    expect(completo.body.work_order_ids).toContain(os);
    expect((await usar(tecB.email, os)).status).toBe(201);

    expect((await retirar(coord.email, id, tecB.mem)).status).toBe(403);
    expect((await retirar(A.email, id, tecB.mem)).status).toBe(200);
    expect((await retirar(A.email, id, tecB.mem)).status).toBe(404);

    const r = await usar(tecB.email, os);
    expect(r.status).toBe(403);
    expect(r.body.message).toMatch(/não está atribuída a você/);

    const incremental = await http
      .get('/v1/field/sync')
      .query({ since: completo.body.synced_at })
      .set(auth(tecB.email));
    expect(incremental.status).toBe(200);
    expect(incremental.body.incremental).toBe(true);
    expect(incremental.body.work_order_ids).not.toContain(os);
  });
});

describe('pacote do dia · a OS que sai do escopo some do aparelho (work_order_ids)', () => {
  it('trocar a equipe da OS: o incremental do membro antigo não lista mais a OS; o do novo, sim', async () => {
    const os = await novaOs('Pacote: troca de equipe');
    expect((await definirEquipe(coord.email, os, { team_id: equipe })).status).toBe(200);
    const antes = await http.get('/v1/field/sync').set(auth(tecEquipe.email));
    expect(antes.body.work_order_ids).toContain(os);

    const outra = await withTenant(t.db, ctxSistema(A.org), async (s) => {
      const id = await createTeam(s, { name: 'Equipe Destino' });
      await addTeamMember(s, id, tecA.mem);
      return id;
    });
    expect((await definirEquipe(coord.email, os, { team_id: outra })).status).toBe(200);

    const depois = await http
      .get('/v1/field/sync')
      .query({ since: antes.body.synced_at })
      .set(auth(tecEquipe.email));
    expect(depois.body.work_orders.map((o: { id: string }) => o.id)).not.toContain(os);
    expect(depois.body.work_order_ids).not.toContain(os);

    const doNovo = await http.get('/v1/field/sync').set(auth(tecA.email));
    expect(doNovo.body.work_order_ids).toContain(os);
  });

  it('a lista de vigentes segue o escopo: quem é da equipe e está fora do cliente não a recebe', async () => {
    const os = await novaOs('Pacote: vigentes no escopo');
    expect((await definirEquipe(coord.email, os, { team_id: equipe })).status).toBe(200);
    const deFora = await http.get('/v1/field/sync').set(auth(tecDeFora.email));
    expect(deFora.body.work_order_ids).not.toContain(os);
  });
});

describe('almoxarife e metrologista não contornam organização, cliente nem setor', () => {
  it('almoxarife restrito a outro cliente: a OS "não existe" (404) e nada sai do estoque', async () => {
    const os = await novaOs('Escopo: almoxarife de fora');
    const r = await usar(almoxDeFora.email, os);
    expect(r.status, JSON.stringify(r.body)).toBe(404);
    expect(await movimentosDaOs(os)).toBe(0);
    // O mesmo almoxarife sem restrição lança (controle).
    expect((await usar(almox.email, os)).status).toBe(201);
  });

  it('metrologista restrito a outro cliente, ou de outra organização: abrir medição na OS é 404', async () => {
    const os = await novaOs('Escopo: metrologista de fora');
    for (const quem of [metroDeFora, metroB]) {
      const r = await http
        .post(`/v1/work-orders/${os}/measurement-sessions`)
        .set(auth(quem.email))
        .send({ response_id: os, instrument_id: os, measured_on: '2026-12-04' });
      expect(r.status, `${quem.email}: ${JSON.stringify(r.body)}`).toBe(404);
    }
    const [n] = await t.raw(
      `SELECT count(*)::int AS c FROM aurora.measurement_sessions WHERE work_order_id = $1`,
      [os]
    );
    expect(Number(n!.c)).toBe(0);
  });

  it('almoxarife de outra organização: a OS é 404', async () => {
    const almoxB = await criarPessoa(t, B, 'almox.b', 'storekeeper');
    const os = await novaOs('Escopo: almoxarife de B');
    expect((await usar(almoxB.email, os)).status).toBe(404);
    expect(await movimentosDaOs(os)).toBe(0);
  });
});

/*
 * O SETOR, E NÃO SÓ O CLIENTE. Quem é restrito a um setor do MESMO cliente
 * (a UTI e o centro cirúrgico do mesmo hospital) não alcança a OS do outro
 * setor — nem por peça, nem por medição, nem pela equipe, nem pelo aparelho.
 */
describe('setor autorizado: equipe, peça, medição e pacote do dia', () => {
  let outroSetor = '';
  let almoxSetor: { mem: string; email: string };
  let metroSetor: { mem: string; email: string };
  let coordSetor: { mem: string; email: string };
  let tecSetor: { mem: string; email: string };

  beforeAll(async () => {
    outroSetor = await withTenant(t.db, ctxSistema(A.org), async (s) => {
      const [tipo] = await s.query<{ location_type_id: string }>(
        `SELECT location_type_id FROM aurora.locations WHERE id = $1`,
        [A.setor]
      );
      return createLocation(s, {
        customerId: A.cliente,
        parentId: A.unidade,
        locationTypeId: tipo!.location_type_id,
        name: 'Centro cirúrgico',
      });
    });
    const soOutroSetor = { locationIds: [outroSetor] };
    almoxSetor = await criarPessoa(t, A, 'almox.setor', 'storekeeper', soOutroSetor);
    metroSetor = await criarPessoa(t, A, 'metro.setor', 'metrologist', soOutroSetor);
    coordSetor = await criarPessoa(t, A, 'coord.setor', 'coordinator', soOutroSetor);
    tecSetor = await criarPessoa(t, A, 'tec.setor', 'technician', soOutroSetor);
    await withTenant(t.db, ctxSistema(A.org), (s) => addTeamMember(s, equipe, tecSetor.mem));
  });

  it('almoxarife de outro setor do mesmo cliente: 404 e nada sai do estoque', async () => {
    const os = await novaOs('Setor: almoxarife');
    expect((await usar(almoxSetor.email, os)).status).toBe(404);
    expect(await movimentosDaOs(os)).toBe(0);
  });

  it('metrologista de outro setor: abrir medição é 404 e nenhuma sessão é gravada', async () => {
    const os = await novaOs('Setor: metrologista');
    const r = await http
      .post(`/v1/work-orders/${os}/measurement-sessions`)
      .set(auth(metroSetor.email))
      .send({ response_id: os, instrument_id: os, measured_on: '2026-12-04' });
    expect(r.status, JSON.stringify(r.body)).toBe(404);
    const [n] = await t.raw(
      `SELECT count(*)::int AS c FROM aurora.measurement_sessions WHERE work_order_id = $1`,
      [os]
    );
    expect(Number(n!.c)).toBe(0);
  });

  it('coordenador de outro setor não troca a equipe da OS (404)', async () => {
    const os = await novaOs('Setor: coordenador');
    expect((await definirEquipe(coordSetor.email, os, { team_id: equipe })).status).toBe(404);
  });

  it('técnico da equipe, restrito a outro setor: não executa (404) nem recebe a OS da equipe', async () => {
    const os = await novaOs('Setor: técnico da equipe');
    expect((await definirEquipe(coord.email, os, { team_id: equipe })).status).toBe(200);
    expect((await usar(tecSetor.email, os)).status).toBe(404);
    const pacote = await http.get('/v1/field/sync').set(auth(tecSetor.email));
    expect(pacote.body.work_orders.map((o: { id: string }) => o.id)).not.toContain(os);
    expect(pacote.body.work_order_ids).not.toContain(os);
  });

  it('revogação por setor: o responsável que perde o setor deixa de receber a OS dele', async () => {
    const tec = await criarPessoa(t, A, 'tec.revogado', 'technician');
    const os = await novaOs('Setor: revogação do responsável', tec.mem);
    const antes = await http.get('/v1/field/sync').set(auth(tec.email));
    expect(antes.body.work_order_ids).toContain(os);

    await t.raw(
      `UPDATE aurora.membership_scopes SET location_scope = 'listed', location_ids = $2 WHERE membership_id = $1`,
      [tec.mem, [outroSetor]]
    );
    expect((await usar(tec.email, os)).status).toBe(404);
    const depois = await http
      .get('/v1/field/sync')
      .query({ since: antes.body.synced_at })
      .set(auth(tec.email));
    expect(depois.status).toBe(200);
    expect(depois.body.work_orders.map((o: { id: string }) => o.id)).not.toContain(os);
    expect(depois.body.work_order_ids).not.toContain(os);
  });
});
