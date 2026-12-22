/**
 * Assistente de planos — o atalho que repete a escolha de um equipamento nos iguais.
 *
 * Auditoria de 22/12/2026: o atalho trocava o que a pessoa já tinha escolhido e juntava ventilador de
 * UTI e de transporte, que são da mesma categoria e têm checklists diferentes (Anderson, 26/11/2026).
 * Agora ele só preenche quem é da mesma categoria E modelo e ainda não tem nada definido, e a revisão
 * mostra o que veio dele.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ApiClient, AssetRow, OperationDefinition } from '@aurora/contracts';
import { ToastProvider, TooltipProvider } from '@aurora/ui';
import { ApiProvider, PermissionsProvider, SessionProvider, ThemeProvider } from '@aurora/app-kit';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...p }: { children: ReactNode }) => <a {...(p as object)}>{children}</a>,
  useNavigate: () => vi.fn(),
  useRouterState: () => '/planos',
}));

import {
  NovoPlanoDialog,
  aplicarAosIguais,
  iguaisSemEscolha,
  type EscolhaDoEquipamento,
} from '../features/planos/novo-plano';

const CLIENTE = '11111111-1111-4111-8111-111111111111';
const SETOR = '33333333-3333-4333-8333-333333333333';

function equipamento(id: string, name: string, categoria: string, modelo: string | null): AssetRow {
  return {
    id,
    name,
    status: 'active',
    asset_category_id: categoria,
    category_name: categoria,
    asset_model_id: modelo,
    model_name: modelo,
  } as unknown as AssetRow;
}

const UTI1 = equipamento('a1', 'UTI 01', 'Ventilador', 'VM-700');
const UTI2 = equipamento('a2', 'UTI 02', 'Ventilador', 'VM-700');
const UTI3 = equipamento('a3', 'UTI 03', 'Ventilador', 'VM-700');
const TRANSPORTE = equipamento('a4', 'Transporte 01', 'Ventilador', 'VT-30');
const TODOS = [UTI1, UTI2, UTI3, TRANSPORTE];

const escolha = (principal: string, adicionais: string[] = [], data = ''): EscolhaDoEquipamento => ({
  principal,
  adicionais,
  data,
});

describe('aplicarAosIguais — quem o atalho pode preencher', () => {
  it('mesmo modelo recebe o procedimento e os adicionais; outro modelo da mesma categoria, não', () => {
    const antes = { a1: escolha('prev_uti', ['tse']) };
    const depois = aplicarAosIguais(UTI1, TODOS, antes, false);
    expect(depois.a2).toEqual({ principal: 'prev_uti', adicionais: ['tse'], data: '', copiadoDe: 'UTI 01' });
    expect(depois.a3?.principal).toBe('prev_uti');
    expect(depois.a4).toBeUndefined();
    // Cópia, não a mesma lista: mexer num equipamento não mexe no outro.
    expect(depois.a2!.adicionais).not.toBe(antes.a1.adicionais);
  });

  it('não troca procedimento nem adicional já definido', () => {
    const antes = {
      a1: escolha('prev_uti', ['tse']),
      a2: escolha('prev_outra', ['calib']),
      a3: escolha('', ['calib']),
    };
    expect(aplicarAosIguais(UTI1, TODOS, antes, false)).toEqual(antes);
    expect(iguaisSemEscolha(UTI1, TODOS, antes, false)).toEqual([]);
  });

  it('educação continuada: preenche só quem está sem data', () => {
    const antes = { a1: escolha('', [], '2027-01-10'), a2: escolha('', [], '2027-02-20') };
    const depois = aplicarAosIguais(UTI1, TODOS, antes, true);
    expect(depois.a2).toEqual(antes.a2);
    expect(depois.a3?.data).toBe('2027-01-10');
    expect(depois.a4).toBeUndefined();
  });

  it('sem modelo no cadastro não propaga; origem sem escolha também não', () => {
    const x = equipamento('b1', 'Sem modelo 1', 'Ventilador', null);
    const y = equipamento('b2', 'Sem modelo 2', 'Ventilador', null);
    const antes = { b1: escolha('prev_uti') };
    expect(aplicarAosIguais(x, [x, y], antes, false)).toEqual(antes);
    expect(aplicarAosIguais(UTI1, TODOS, {}, false)).toEqual({});
  });

  it('mesmo modelo em categorias diferentes não se misturam', () => {
    const outro = equipamento('c1', 'Outro', 'Monitor', 'VM-700');
    expect(iguaisSemEscolha(UTI1, [UTI1, outro], {}, false)).toEqual([]);
  });
});

function montar() {
  const chamadas: { op: string; args: unknown }[] = [];
  const itens = [...TODOS];
  const modelo = (key: string, title: string, procedure_kind: string | null = null) => ({
    key,
    title,
    version: 1,
    procedure_kind,
    item_count: 3,
  });
  const client: ApiClient = {
    urlFor: (op: OperationDefinition) => `/v1${op.path}`,
    call: (async (op: OperationDefinition, args: unknown) => {
      chamadas.push({ op: op.operationId, args });
      switch (op.operationId) {
        case 'customers.list':
          return { items: [{ id: CLIENTE, name: 'Hospital de Teste' }] };
        case 'customers.detail':
          return {
            locations: [
              { id: SETOR, parent_id: null, name: 'UTI', location_type_key: 'setor', asset_count: 4 },
            ],
          };
        case 'contracts.list':
          return { items: [] };
        case 'assets.list':
          return { items: [...itens] };
        case 'plans.formOptions':
          return {
            kinds: [
              { key: 'preventive', available: true, work_order_type: 'preventive', procedure_kind: null },
            ],
            templates: [
              modelo('prev_uti', 'Preventiva UTI'),
              modelo('prev_transp', 'Preventiva transporte'),
              modelo('prev_outra', 'Preventiva especial'),
              modelo('tse', 'TSE geral', 'electrical_safety'),
            ],
          };
        case 'plans.create':
          return {
            id: '77777777-7777-4777-8777-777777777777',
            task_count: 4,
            cycles_opened: 0,
            work_orders: 0,
          };
        default:
          throw new Error(`operação sem resposta no teste: ${op.operationId}`);
      }
    }) as ApiClient['call'],
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <SessionProvider>
        <ApiProvider client={client}>
          <QueryClientProvider client={qc}>
            <TooltipProvider>
              <ToastProvider>
                <PermissionsProvider permissions={['maintenance_plan.create']}>
                  <NovoPlanoDialog
                    open
                    onOpenChange={() => undefined}
                    clienteInicial={CLIENTE}
                    setorInicial={SETOR}
                  />
                </PermissionsProvider>
              </ToastProvider>
            </TooltipProvider>
          </QueryClientProvider>
        </ApiProvider>
      </SessionProvider>
    </ThemeProvider>
  );
  return { chamadas, itens, qc };
}

const seletor = (nome: string) => screen.getByLabelText<HTMLSelectElement>(`Procedimento de ${nome}`);

async function ateProcedimentos() {
  const u = userEvent.setup();
  const d = await screen.findByRole('dialog', { name: 'Novo plano de manutenção' });
  const continuar = () => u.click(within(d).getByRole('button', { name: 'Continuar' }));
  await screen.findByText(/Todos os equipamentos de UTI/);
  await continuar();
  await u.click(within(d).getByRole('button', { name: /Preventiva/ }));
  await continuar();
  await screen.findByLabelText('Procedimento de UTI 01');
  return { u, d, continuar };
}

describe('NovoPlanoDialog — atalho por categoria e modelo', () => {
  it('preserva a escolha própria, não alcança o transporte, e a revisão mostra o que foi copiado', async () => {
    const { chamadas } = montar();
    const { u, d, continuar } = await ateProcedimentos();

    await u.selectOptions(seletor('UTI 02'), 'prev_outra');
    await u.selectOptions(seletor('UTI 01'), 'prev_uti');
    await u.click(screen.getByRole('button', { name: 'Adicionar procedimento a UTI 01' }));
    await u.selectOptions(screen.getByLabelText('Procedimento adicional de UTI 01'), 'tse');
    const linha = screen.getByRole('listitem', { name: 'Equipamento UTI 01' });
    await u.click(
      within(linha).getByRole('button', { name: 'Aplicar aos demais Ventilador VM-700 sem procedimento (1)' })
    );

    expect(seletor('UTI 02').value).toBe('prev_outra');
    expect(seletor('UTI 03').value).toBe('prev_uti');
    expect(seletor('Transporte 01').value).toBe('');
    // Nada mais a preencher: o atalho some.
    expect(screen.queryByRole('button', { name: /Aplicar aos demais/ })).toBeNull();

    // O transporte continua exigido.
    await continuar();
    expect(screen.getByRole('alert').textContent).toMatch(/faltam 1/);
    await u.selectOptions(seletor('Transporte 01'), 'prev_transp');
    await continuar();
    await continuar();

    const tabela = await screen.findByRole('table', { name: 'Equipamentos do plano' });
    const doEquipamento = (nome: string) =>
      within(tabela).getByRole('row', { name: new RegExp(nome) }).textContent;
    expect(doEquipamento('UTI 03')).toMatch(/VM-700.*Preventiva UTI \+ TSE geral.*igual a UTI 01/);
    expect(doEquipamento('UTI 02')).toMatch(/Preventiva especial$/);
    expect(doEquipamento('Transporte 01')).toMatch(/VT-30.*Preventiva transporte$/);

    await u.click(within(d).getByRole('button', { name: 'Criar plano' }));
    await waitFor(() => expect(chamadas.some((c) => c.op === 'plans.create')).toBe(true));
    const { body } = chamadas.find((c) => c.op === 'plans.create')!.args as { body: { items: unknown[] } };
    expect(body.items).toEqual([
      { asset_id: 'a1', checklist_template_key: 'prev_uti', extra_checklist_template_keys: ['tse'] },
      { asset_id: 'a2', checklist_template_key: 'prev_outra', extra_checklist_template_keys: [] },
      { asset_id: 'a3', checklist_template_key: 'prev_uti', extra_checklist_template_keys: ['tse'] },
      { asset_id: 'a4', checklist_template_key: 'prev_transp', extra_checklist_template_keys: [] },
    ]);
  });

  it('equipamento que entrou no setor durante a revisão impede salvar até ter procedimento', async () => {
    const { chamadas, itens, qc } = montar();
    const { u, d, continuar } = await ateProcedimentos();
    for (const a of TODOS) await u.selectOptions(seletor(a.name), 'prev_uti');
    await continuar();
    await continuar();
    await screen.findByRole('table', { name: 'Equipamentos do plano' });

    itens.push(equipamento('a5', 'UTI 05', 'Ventilador', 'VM-700'));
    await act(() => qc.invalidateQueries());
    await screen.findByRole('row', { name: /UTI 05/ });
    await u.click(within(d).getByRole('button', { name: 'Criar plano' }));
    expect(screen.getByRole('alert').textContent).toMatch(/falta o procedimento de UTI 05/);
    expect(chamadas.some((c) => c.op === 'plans.create')).toBe(false);
  });
});
