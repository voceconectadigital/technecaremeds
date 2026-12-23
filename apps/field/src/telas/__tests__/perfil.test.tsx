/** Sair do campo leva à tela de entrar — antes, a pessoa ficava na mesma tela, sem sinal de que saiu. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

const { navigate, signOut } = vi.hoisted(() => ({ navigate: vi.fn(), signOut: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@aurora/app-kit', () => ({ useSession: () => ({ token: null, signOut, renewToken: vi.fn() }) }));
vi.mock('../../armazenamento', () => ({ armazenamentoIndexedDb: vi.fn(), conferirConformidade: vi.fn() }));
vi.mock('../../campo', () => ({
  API: 'http://api.test/v1',
  useCampo: () => ({
    dispositivo: {
      nativo: false,
      camera: { nome: 'c' },
      leitorDeCodigo: { nome: 'l' },
      rede: { nome: 'r' },
    },
    base: { nome: 'memoria' },
    arquivos: null,
    estado: { pendentes: 0, bloqueados: 0 },
    anexosEstado: { pendentes: 0, falhados: 0 },
  }),
}));

import { PerfilPage } from '../perfil';

it('sair encerra a sessão e abre a tela de entrar', async () => {
  render(<PerfilPage />);
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
  expect(signOut).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenCalledWith({ to: '/entrar' });
});
