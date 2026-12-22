/** Portal no celular: senha temporária, troca obrigatória e página da conta. */
import { test, expect } from '@playwright/test';
import { E2E } from '../fixtures/aurora';
import { TEMPORARIA, DEFINITIVA, usarApiDeSenha, darSenhaTemporaria, escolherSenha } from '../fixtures/senha';

test('usuário do portal troca a senha temporária e entra no próprio portal', async ({ page }) => {
  await darSenhaTemporaria(page, '0193d900-0002-7000-8000-00000000001e');
  await usarApiDeSenha(page);
  await page.goto('/entrar');
  await page.getByLabel('Seu e-mail').fill(E2E.emailPortalA);
  await page.getByLabel('Senha', { exact: true }).fill(TEMPORARIA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Escolha sua senha' })).toBeVisible();
  await escolherSenha(page, DEFINITIVA);
  await expect(page).not.toHaveURL(/\/entrar/);

  await page.getByRole('link', { name: 'Minha conta' }).click();
  await expect(page.getByRole('heading', { name: 'Alterar minha senha' })).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/entrar/);
});
