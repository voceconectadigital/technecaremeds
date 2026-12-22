/**
 * Apoio dos testes de senha: a interface é a mesma, e o navegador é redirecionado
 * para a API com login por senha (porta 3321, ver `playwright.config.mts`).
 */
import { expect, type Page } from '@playwright/test';

export const ADMIN = { email: 'coord.a@e2e.test', senha: 'senha do admin so do e2e' };
export const TEMPORARIA = 'chave provisoria do e2e';
export const DEFINITIVA = 'bicicleta amarela do e2e';
export const API_DE_SENHA = 'http://localhost:3321/v1';

export async function usarApiDeSenha(page: Page): Promise<void> {
  await page
    .context()
    .route('http://localhost:3311/**', (rota) =>
      rota.continue({ url: rota.request().url().replace(':3311/', ':3321/') })
    );
}

/** O administrador define a senha temporária direto na API (a tela é provada à parte). */
export async function darSenhaTemporaria(page: Page, membershipId: string): Promise<void> {
  const login = await page.request.post(`${API_DE_SENHA}/auth/login`, {
    data: { email: ADMIN.email, senha: ADMIN.senha },
  });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  const r = await page.request.post(
    `${API_DE_SENHA}/organizations/current/members/${membershipId}/password`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        'x-aurora-organization': '0193d900-0000-7000-8000-00000000000a',
      },
      data: { minha_senha: ADMIN.senha, senha_temporaria: TEMPORARIA },
    }
  );
  expect(r.status()).toBe(200);
}

/** Na tela "Escolha sua senha". */
export async function escolherSenha(page: Page, nova: string): Promise<void> {
  await campo(page, 'Senha nova').fill(nova);
  await campo(page, 'Repita a senha nova').fill(nova);
  await page.getByRole('button', { name: 'Salvar e entrar' }).click();
}

/**
 * O campo de senha pelo rótulo inteiro. Obrigatório, ele se anuncia como
 * "Senha* (obrigatório)"; e "Senha" solto casaria também com "Senha nova" e com o
 * botão "Mostrar senha".
 */
export function campo(raiz: Pick<Page, 'getByLabel'>, rotulo: string) {
  const literal = rotulo.replace(/[()]/g, '\\$&');
  return raiz.getByLabel(new RegExp(`^${literal}\\*?( \\(obrigatório\\))?$`));
}
