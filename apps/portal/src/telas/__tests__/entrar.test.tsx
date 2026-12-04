/**
 * Portal — a entrada segue o provedor do servidor. Em produção (`password`)
 * pede senha e não fala em "ambiente de desenvolvimento"; o modo sem senha só
 * aparece quando o servidor diz `local`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

let config: { provider: string } | undefined;
const mutate = vi.fn();
const signIn = vi.fn();
const navigate = vi.fn();

vi.mock('@aurora/app-kit', () => ({
  MARCA: { logoHorizontal: '', logoHorizontalEscuro: '', produto: 'Produto de teste' },
  useSession: () => ({ signIn }),
  useApiQuery: () => ({ data: config, isPending: false }),
  useApiMutation: () => ({ mutate, isPending: false }),
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

import { EntrarPage } from '../entrar';

const AVISO = /Ambiente de desenvolvimento/;

beforeEach(() => {
  mutate.mockReset();
  signIn.mockReset();
  navigate.mockReset();
});

describe('Entrada do portal', () => {
  it('produção (password): pede senha, não mostra o aviso e manda e-mail e senha à API', () => {
    config = { provider: 'password' };
    render(<EntrarPage />);
    expect(screen.queryByText(AVISO)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Seu e-mail/), { target: { value: ' Ana@Cliente.com.br ' } });
    fireEvent.change(screen.getByLabelText(/Senha/), { target: { value: 'segredo-de-teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(mutate).toHaveBeenCalledWith({ body: { email: 'ana@cliente.com.br', senha: 'segredo-de-teste' } });
    expect(signIn).not.toHaveBeenCalled();
  });

  it('sem senha não envia nada', () => {
    config = { provider: 'password' };
    render(<EntrarPage />);
    fireEvent.change(screen.getByLabelText(/Seu e-mail/), { target: { value: 'ana@cliente.com.br' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(screen.getByText('Informe a sua senha.')).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('servidor sem resposta: assume o modo seguro (pede senha, sem aviso, sem entrada local)', () => {
    config = undefined;
    render(<EntrarPage />);
    expect(screen.queryByText(AVISO)).toBeNull();
    expect(screen.getByLabelText(/Senha/)).toBeTruthy();
  });

  it('desenvolvimento (local): sem senha, com o aviso, e o token local', () => {
    config = { provider: 'local' };
    render(<EntrarPage />);
    expect(screen.getByText(AVISO)).toBeTruthy();
    expect(screen.queryByLabelText(/Senha/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Seu e-mail/), { target: { value: 'ana@cliente.com.br' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(signIn).toHaveBeenCalledWith('local:ana@cliente.com.br:ana@cliente.com.br');
    expect(mutate).not.toHaveBeenCalled();
  });
});
