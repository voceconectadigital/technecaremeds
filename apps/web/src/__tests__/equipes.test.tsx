/**
 * Aurora — a tela de equipes (BL-017 · PF-14).
 *
 * Quem tem `team.manage` cria, edita, ativa e desativa, inclui e retira; quem só lê, vê. Incluir
 * oferece só usuário da equipe interna, ativo ou convidado, que ainda não está na equipe. A regra
 * de verdade está no servidor (`pente-fino-lacunas.test.ts`); aqui se prova a tela.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ApiClient, OperationDefinition, Team } from '@aurora/contracts';
import { ToastProvider, TooltipProvider } from '@aurora/ui';
import { ApiProvider, PermissionsProvider, SessionProvider, ThemeProvider } from '@aurora/app-kit';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...p }: { children: ReactNode }) => <a {...(p as object)}>{children}</a>,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  useParams: () => ({}),
  useRouterState: () => '/configuracoes/equipes',
}));

import { CartaoDaEquipe, DialogoDaEquipe } from '../features/configuracoes/equipes';

const EQ = '0193dd00-0000-7000-8000-0000000000e1';
const ANA = '0193dd00-0000-7000-8000-0000000000a1';
const BETO = '0193dd00-0000-7000-8000-0000000000a2';
const CAIO = '0193dd00-0000-7000-8000-0000000000a3';
const PORTAL = '0193dd00-0000-7000-8000-0000000000a4';
const SAIU = '0193dd00-0000-7000-8000-0000000000a5';

const equipe = (over: Partial<Team> = {}): Team => ({
  id: EQ,
  name: 'Equipe UTI',
  code: 'UTI',
  status: 'active',
  calendar_id: null,
  lead_membership_id: null,
  members: [{ membership_id: ANA, name: 'Ana', role_in_team: 'lead', skills: [], unavailable_now: false }],
  ...over,
});

const membro = (membership_id: string, name: string, seat_type = 'staff', status = 'active') => ({
  membership_id,
  user_id: membership_id,
  name,
  email: `${name}@x.test`,
  status,
  seat_type,
  is_owner: false,
  roles: [],
  customer_scope: 'all',
  location_scope: 'all',
});

function montar(ui: ReactNode, permissions: string[]) {
  const chamadas: { op: string; args: unknown }[] = [];
  const client: ApiClient = {
    urlFor: (op: OperationDefinition) => `/v1${op.path}`,
    call: (async (op: OperationDefinition, args: unknown) => {
      chamadas.push({ op: op.operationId, args });
      if (op.operationId === 'members.list') {
        return {
          items: [
            membro(ANA, 'Ana'),
            membro(BETO, 'Beto'),
            membro(CAIO, 'Caio', 'staff', 'invited'),
            membro(PORTAL, 'Cliente do portal', 'portal'),
            membro(SAIU, 'Quem saiu', 'staff', 'removed'),
          ],
        };
      }
      if (op.operationId === 'teams.update') return { id: EQ, status: 'inactive' };
      if (op.operationId === 'teams.create') return { id: EQ };
      if (op.operationId === 'teams.putMember' || op.operationId === 'teams.removeMember')
        return { ok: true };
      if (op.operationId === 'teams.list') return { items: [] };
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
                <PermissionsProvider permissions={permissions}>{ui}</PermissionsProvider>
              </ToastProvider>
            </TooltipProvider>
          </QueryClientProvider>
        </ApiProvider>
      </SessionProvider>
    </ThemeProvider>
  );
  return chamadas;
}

const GERE = ['team.read', 'team.manage', 'organization.manage_members'];

describe('equipes · cartão da equipe', () => {
  it('quem só lê vê a equipe, os integrantes e a situação, sem botões', () => {
    montar(<CartaoDaEquipe equipe={equipe()} gerencia={false} />, ['team.read']);
    const cartao = screen.getByRole('region', { name: 'Equipe Equipe UTI' });
    expect(within(cartao).getByText('Ativa')).toBeTruthy();
    expect(within(cartao).getByText('Ana')).toBeTruthy();
    expect(within(cartao).getByText('(líder)')).toBeTruthy();
    expect(within(cartao).queryByRole('button')).toBeNull();
  });

  it('desativar manda status inactive; a inativa oferece reativar', async () => {
    const chamadas = montar(<CartaoDaEquipe equipe={equipe()} gerencia />, GERE);
    await userEvent.click(screen.getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(chamadas.find((c) => c.op === 'teams.update')).toBeTruthy());
    expect(chamadas.find((c) => c.op === 'teams.update')!.args).toEqual({
      params: { id: EQ },
      body: { status: 'inactive' },
    });
  });

  it('a inativa mostra "Inativa" e o botão "Reativar"', () => {
    montar(<CartaoDaEquipe equipe={equipe({ status: 'inactive' })} gerencia />, GERE);
    expect(screen.getByText('Inativa')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reativar' })).toBeTruthy();
  });

  it('retirar manda a equipe e a pessoa', async () => {
    const chamadas = montar(<CartaoDaEquipe equipe={equipe()} gerencia />, GERE);
    await userEvent.click(screen.getByRole('button', { name: 'Retirar Ana da equipe' }));
    await waitFor(() => expect(chamadas.find((c) => c.op === 'teams.removeMember')).toBeTruthy());
    expect(chamadas.find((c) => c.op === 'teams.removeMember')!.args).toEqual({
      params: { id: EQ, membershipId: ANA },
    });
  });

  it('incluir oferece só equipe interna ativa ou convidada, fora da equipe, e manda a função', async () => {
    const chamadas = montar(<CartaoDaEquipe equipe={equipe()} gerencia />, GERE);
    await userEvent.click(screen.getByRole('button', { name: 'Incluir pessoa' }));
    const pessoa = await screen.findByLabelText('Pessoa');
    await waitFor(() => expect(within(pessoa).getAllByRole('option')).toHaveLength(3));
    expect(
      within(pessoa)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Escolha…', 'Beto', 'Caio']);

    await userEvent.selectOptions(pessoa, BETO);
    await userEvent.selectOptions(screen.getByLabelText('Função na equipe'), 'lead');
    await userEvent.click(screen.getByRole('button', { name: 'Incluir' }));
    await waitFor(() => expect(chamadas.find((c) => c.op === 'teams.putMember')).toBeTruthy());
    expect(chamadas.find((c) => c.op === 'teams.putMember')!.args).toEqual({
      params: { id: EQ, membershipId: BETO },
      body: { role_in_team: 'lead' },
    });
  });

  it('sem organization.manage_members não há "Incluir pessoa" (a lista de usuários é dele)', () => {
    montar(<CartaoDaEquipe equipe={equipe()} gerencia />, ['team.read', 'team.manage']);
    expect(screen.queryByRole('button', { name: 'Incluir pessoa' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
  });
});

describe('equipes · criar e editar', () => {
  it('criar manda nome e código aparados; código vazio vira null', async () => {
    const chamadas = montar(<DialogoDaEquipe onFechar={() => {}} />, GERE);
    const salvar = screen.getByRole('button', { name: 'Salvar' });
    expect((salvar as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Nome'), '  Equipe Imagem ');
    await userEvent.click(salvar);
    await waitFor(() => expect(chamadas.find((c) => c.op === 'teams.create')).toBeTruthy());
    expect(chamadas.find((c) => c.op === 'teams.create')!.args).toEqual({
      body: { name: 'Equipe Imagem', code: null },
    });
  });

  it('editar manda o nome e o código novos para a equipe certa', async () => {
    const chamadas = montar(<DialogoDaEquipe equipe={equipe()} onFechar={() => {}} />, GERE);
    const nome = screen.getByLabelText('Nome');
    await userEvent.clear(nome);
    await userEvent.type(nome, 'Equipe UTI Adulto');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(chamadas.find((c) => c.op === 'teams.update')).toBeTruthy());
    expect(chamadas.find((c) => c.op === 'teams.update')!.args).toEqual({
      params: { id: EQ },
      body: { name: 'Equipe UTI Adulto', code: 'UTI' },
    });
  });
});
