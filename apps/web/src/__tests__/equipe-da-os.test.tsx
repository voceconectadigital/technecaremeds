/**
 * Aurora — a equipe da OS na ficha (PF-14).
 *
 * Quem atribui (`work_order.assign` + `team.read`) troca a equipe; quem não atribui só vê. Só
 * equipe ativa é oferecida, OS encerrada não oferece a troca, e o pedido leva a `version` da OS
 * (o bloqueio otimista do servidor). A regra de verdade está no servidor
 * (`pente-fino-lacunas.test.ts`); aqui se prova a tela.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ApiClient, OperationDefinition, WorkOrderDetail } from '@aurora/contracts';
import { ToastProvider, TooltipProvider } from '@aurora/ui';
import { ApiProvider, PermissionsProvider, SessionProvider, ThemeProvider } from '@aurora/app-kit';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...p }: { children: ReactNode }) => <a {...(p as object)}>{children}</a>,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  useParams: () => ({}),
}));

import { EquipeDaOs } from '../features/ordens/ficha';

const OS_ID = '0193dd00-0000-7000-8000-0000000000b1';
const EQ_A = '0193dd00-0000-7000-8000-0000000000e1';
const EQ_B = '0193dd00-0000-7000-8000-0000000000e2';
const EQ_INATIVA = '0193dd00-0000-7000-8000-0000000000e3';

const equipe = (id: string, name: string, status = 'active') => ({
  id,
  name,
  code: null,
  status,
  calendar_id: null,
  lead_membership_id: null,
  members: [],
});

function osCom(p: Partial<WorkOrderDetail>): WorkOrderDetail {
  return {
    id: OS_ID,
    team_id: EQ_A,
    team_name: 'Equipe Fixa 1',
    status_category: 'open',
    version: 7,
    ...p,
  } as unknown as WorkOrderDetail;
}

function montar(os: WorkOrderDetail, permissions: string[]) {
  const chamadas: { op: string; args: unknown }[] = [];
  const client: ApiClient = {
    urlFor: (op: OperationDefinition) => `/v1${op.path}`,
    call: (async (op: OperationDefinition, args: unknown) => {
      chamadas.push({ op: op.operationId, args });
      if (op.operationId === 'teams.list') {
        return {
          items: [
            equipe(EQ_A, 'Equipe Fixa 1'),
            equipe(EQ_B, 'Equipe Fixa 2'),
            equipe(EQ_INATIVA, 'Equipe antiga', 'inactive'),
          ],
        };
      }
      if (op.operationId === 'workOrders.setTeam') return { team_id: EQ_B, version: 7 };
      throw new Error(`operação sem resposta no teste: ${op.operationId}`);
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
                <PermissionsProvider permissions={permissions}>
                  <dl>
                    <EquipeDaOs os={os} />
                  </dl>
                </PermissionsProvider>
              </ToastProvider>
            </TooltipProvider>
          </QueryClientProvider>
        </ApiProvider>
      </SessionProvider>
    </ThemeProvider>
  );
  return chamadas;
}

const ATRIBUI = ['work_order.read', 'work_order.assign', 'team.read'];

describe('PF-14 — a equipe da OS na ficha', () => {
  it('quem não atribui vê a equipe, sem "Alterar"', () => {
    montar(osCom({}), ['work_order.read', 'team.read']);
    expect(screen.getByText('Equipe Fixa 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Alterar' })).toBeNull();
  });

  it('OS cancelada não oferece a troca, nem para quem atribui', () => {
    montar(osCom({ status_category: 'cancelled' } as Partial<WorkOrderDetail>), ATRIBUI);
    expect(screen.queryByRole('button', { name: 'Alterar' })).toBeNull();
  });

  it('sem equipe, a ficha diz "Sem equipe"', () => {
    montar(osCom({ team_id: null, team_name: null }), ['work_order.read']);
    expect(screen.getByText('Sem equipe')).toBeTruthy();
  });

  it('quem atribui escolhe entre as ativas e o pedido leva a versão da OS', async () => {
    const chamadas = montar(osCom({}), ATRIBUI);
    await userEvent.click(screen.getByRole('button', { name: 'Alterar' }));

    const seletor = (await screen.findByRole('combobox')) as HTMLSelectElement;
    await waitFor(() => expect(seletor.disabled).toBe(false));
    const opcoes = Array.from(seletor.options).map((o) => o.textContent);
    expect(opcoes).toEqual(['Sem equipe', 'Equipe Fixa 1', 'Equipe Fixa 2']);

    await userEvent.selectOptions(seletor, EQ_B);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(chamadas.some((c) => c.op === 'workOrders.setTeam')).toBe(true));
    const pedido = chamadas.find((c) => c.op === 'workOrders.setTeam')!.args as {
      params: { id: string };
      body: { team_id: string | null; version: number };
    };
    expect(pedido.params.id).toBe(OS_ID);
    expect(pedido.body).toEqual({ team_id: EQ_B, version: 7 });
  });

  it('"Sem equipe" tira a equipe (team_id null)', async () => {
    const chamadas = montar(osCom({}), ATRIBUI);
    await userEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    const seletor = (await screen.findByRole('combobox')) as HTMLSelectElement;
    await waitFor(() => expect(seletor.disabled).toBe(false));
    await userEvent.selectOptions(seletor, '');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(chamadas.some((c) => c.op === 'workOrders.setTeam')).toBe(true));
    const pedido = chamadas.find((c) => c.op === 'workOrders.setTeam')!.args as {
      body: { team_id: string | null };
    };
    expect(pedido.body.team_id).toBeNull();
  });
});
