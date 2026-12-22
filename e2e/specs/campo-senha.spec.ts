/** Campo: o técnico recebe senha temporária, troca na própria entrada e vê o dia. */
import { test, expect } from '@playwright/test';
import { TEMPORARIA, usarApiDeSenha, darSenhaTemporaria, escolherSenha } from '../fixtures/senha';

// O service worker atenderia por fora do redirecionamento.
test.use({ serviceWorkers: 'block' });

test('CAMPO · senha temporária é trocada na entrada do aplicativo', async ({ page }) => {
  await darSenhaTemporaria(page, '0193d900-0002-7000-8000-00000000001a');
  await usarApiDeSenha(page);
  await page.goto('/entrar');
  await page.getByLabel('Seu e-mail').fill('tec.a@e2e.test');
  await page.getByLabel('Senha', { exact: true }).fill(TEMPORARIA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByText('Sua senha é temporária')).toBeVisible();
  await escolherSenha(page, 'bicicleta azul do campo');
  await expect(page.getByRole('heading', { level: 1, name: 'Hoje' })).toBeVisible({ timeout: 20_000 });
});
