/**
 * Atenção — o rascunho de uma OS que saiu do aparelho aparece com o texto, não
 * oferece reenvio (não é comando) e só some pelo descarte confirmado.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { PendenciaDeAtencao } from '../../fila';

const rascunho: PendenciaDeAtencao = {
  id: 'rascunho:os-1',
  agregado: 'work_order:os-1',
  rotulo: 'Rascunho da OS WO-2026-0001',
  caminho: '',
  corpo: { Diagnóstico: 'filtro saturado' },
  codigo: 'rascunho_de_os_revogada',
  mensagem: 'Esta OS não está mais com você.',
  recusadoEm: '2026-12-04T10:00:00.000Z',
};
const descartar = vi.fn(async () => undefined);
const resolverAtencao = vi.fn(async () => undefined);

vi.mock('../../campo', () => ({
  useCampo: () => ({
    fila: {
      listarAtencao: async () => [rascunho],
      listar: async () => [],
      daSessaoAtual: () => true,
    },
    resolverAtencao,
    desbloquear: vi.fn(),
    descartar,
    estado: { atencao: 1, bloqueados: 0, pendentes: 0 },
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));

import { AtencaoPage } from '../atencao';

describe('Atenção · rascunho de OS revogada', () => {
  it('mostra o texto, não oferece reenvio, e apagar pede confirmação', async () => {
    render(<AtencaoPage />);
    await waitFor(() => expect(screen.getByText('Rascunho da OS WO-2026-0001')).toBeTruthy());
    expect(screen.getByText('filtro saturado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Já resolvi/ })).toBeNull();
    expect(resolverAtencao).not.toHaveBeenCalled();

    const apagar = screen.getAllByRole('button').find((b) => /apagar|descartar/i.test(b.textContent ?? ''));
    expect(apagar).toBeTruthy();
    fireEvent.click(apagar!);
    expect(descartar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apagar mesmo assim' }));
    await waitFor(() => expect(descartar).toHaveBeenCalledWith('rascunho:os-1'));
  });
});
