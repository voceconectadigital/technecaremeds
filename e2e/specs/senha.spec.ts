/**
 * Senhas pela tela: o administrador libera um técnico, o técnico é obrigado a
 * trocar, e depois troca a própria senha.
 */
import { test, expect } from '@playwright/test';
import { ADMIN, TEMPORARIA, DEFINITIVA, usarApiDeSenha, escolherSenha } from '../fixtures/senha';

test('administrador define a senha; técnico troca no primeiro acesso e depois de novo', async ({
  page,
  browser,
  baseURL,
}) => {
  await usarApiDeSenha(page);
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(ADMIN.email);
  await page.getByLabel('Senha', { exact: true }).fill(ADMIN.senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).not.toHaveURL(/\/entrar/);

  await page.goto('/usuarios');
  const linha = page.getByRole('listitem').filter({ hasText: 'tec.a@e2e.test' });

  await linha.getByRole('button', { name: /Ações para/ }).click();
  await page.getByRole('menuitem', { name: /(Definir|Redefinir) senha/ }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Sua senha (confirmação)', { exact: true }).fill(ADMIN.senha);
  await dialogo.getByLabel('Senha temporária', { exact: true }).fill(TEMPORARIA);
  await dialogo.getByLabel('Repita a senha nova', { exact: true }).fill(TEMPORARIA);
  await dialogo.getByRole('button', { name: 'Salvar senha temporária' }).click();
  await expect(dialogo).toBeHidden();
  await expect(linha).toContainText('Senha temporária');

  const contexto = await browser.newContext({ baseURL });
  const tecnico = await contexto.newPage();
  await usarApiDeSenha(tecnico);
  await tecnico.goto('/entrar');
  await tecnico.getByLabel('E-mail').fill('tec.a@e2e.test');
  await tecnico.getByLabel('Senha', { exact: true }).fill(TEMPORARIA);
  await tecnico.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(tecnico.getByRole('heading', { name: 'Escolha sua senha' })).toBeVisible();
  await escolherSenha(tecnico, DEFINITIVA);
  await expect(tecnico).not.toHaveURL(/\/entrar/);

  await tecnico.goto('/perfil');
  await tecnico.getByLabel('Senha atual', { exact: true }).fill(DEFINITIVA);
  await tecnico.getByLabel('Senha nova', { exact: true }).fill(`${DEFINITIVA} dois`);
  await tecnico.getByLabel('Repita a senha nova', { exact: true }).fill(`${DEFINITIVA} dois`);
  await tecnico.getByRole('button', { name: 'Alterar senha' }).click();
  await expect(tecnico.getByText('Senha alterada')).toBeVisible();
  // A sessão nova continua valendo depois de recarregar.
  await tecnico.reload();
  await expect(tecnico.getByRole('heading', { level: 1, name: 'Meu perfil' })).toBeVisible();
  await contexto.close();
});
