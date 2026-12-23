# Gestão de credenciais: conclusão e publicação (22/12/2026)

**Situação: PUBLICADA.** O administrador passa a liberar e redefinir acessos pela tela, sem desenvolvedor. Procedimento:
[`docs/SENHAS-E-ACESSOS.md`](../SENHAS-E-ACESSOS.md).

## 1. O que foi publicado

| Item | Valor |
|---|---|
| PR | #64, merge `aebbff9` (último commit da branch: `1e37c6c`) |
| API e workers | impressão `c7cd5e0572ea`, job `5ba9db97…` |
| Migration | `0093_gestao_de_credenciais.sql`; produção passou de 92 para 93 |
| Sistema | `index-BTa65lMM.js`, deploy `64885289` |
| Portal | `index-KlScRWJs.js`, deploy `496a99c5` |
| Campo | `index-CBIiOXm9.js`, deploy `ab41d93c` |

Ordem: API e workers, sistema, portal, campo.

## 2. Segurança conferida

| Pergunta | Resposta | Evidência |
|---|---|---|
| A senha temporária vence? | Sim, em 24 horas. Vencida, não entra nem permite escolher a definitiva | `user_credentials.temporary_expires_at`; teste de prazo e de renovação |
| Contas e senhas existentes mudam? | Não. Coluna vazia é senha definitiva, que não vence | Ensaio da subida da `0092` com conta e sessão abertas: resumo, data e sessão preservados |
| Redefinir altera papel, permissão, organização ou vínculo? | Não | Retrato de todos os vínculos, papéis, escopos e situações antes e depois, para técnico, portal, coordenação e administrador |
| Uma organização alcança a outra? | Não. Vínculo de outra organização responde "não encontrado"; pessoa com vínculo nas duas é recusada pelo banco | Testes de isolamento por HTTP |
| Dá para subir de privilégio? | Não. O autor precisa ter todas as permissões do alvo e um escopo que o contenha; titular e própria conta são recusados | Testes negativos |
| Há limite de tentativas? | Sim. Bloqueio progressivo da conta, limite por origem na entrada e no primeiro acesso, e 10 erros por minuto na confirmação do administrador | Teste da confirmação em série (429, mesmo com a senha certa) |
| As sessões antigas caem? | Sim, na redefinição e na troca | Testes de sessão |
| Alguma senha aparece em log, evento ou resposta? | Não, nem o resumo | Todo o log e todas as respostas da suíte são varridos |

**Risco fechado nesta rodada:** a API anterior não conhece senha temporária e, num rollback, a aceitaria como senha comum.
O próprio banco passou a recusar a abertura de sessão nesse caso.

## 3. Testes

- CI do último commit: Estático, PostgreSQL 16 (3.114 testes em 204 arquivos), Playwright (243 aprovados, 1 pulado) e Gate verdes.
- Credenciais por HTTP: 30 testes. `admin:criar` executado em PostgreSQL 16: 5 testes.
- Playwright: liberação pelo administrador e primeiro acesso no sistema, no portal e no campo.
- Ensaio de rollback: o código que estava em produção (`2a10ce6`) rodou sobre o esquema com a `0093`: 42 testes de entrada e
  de usuários aprovados.

## 4. Backup, migration e volta

| Etapa | Resultado |
|---|---|
| Backup | `3040bad5…` (job `3df864a9…`), 17:58–17:59 UTC, 3.143.712 bytes, verificado, com cópia externa |
| Restauração isolada | Job `94051c14…`, 18:00 UTC, só com a chave externa: 130 tabelas e 73.350 linhas, iguais ao esperado; `pg_restore` sem avisos; banco descartável removido |
| Migrations de produção | As 92 com checksum igual ao do repositório |
| `0093` | Só aditiva: uma coluna sem valor padrão, uma permissão de leitura para o papel interno de autenticação e funções |
| Volta da API | Publicar `2a10ce6` (imagem preservada no servidor). A `0093` pode ficar |
| Volta dos fronts | Sistema `362eebb` (`index-fqiBRf8R.js`), portal `2a10ce6` (`index-TAXkR8uF.js`), campo `2a10ce6` (`index-B-puuJyS.js`); pacotes regenerados e idênticos aos que estavam no ar |

Numa volta, quem recebeu senha temporária e ainda não a trocou não entra até a API nova voltar.

## 5. Produção depois da publicação

| Verificação | Resultado |
|---|---|
| Versão e saúde | `/v1/health/version` igual à impressão calculada do commit; `ready` 200; API e workers sem reinício |
| Logs | Nenhum erro na API, nos workers nem no banco nos 5 minutos após a publicação. Antes dela, o banco registrou 2 erros de consultas de leitura desta conferência (coluna inexistente), sem efeito |
| Dados | Idênticos aos de antes: usuários, vínculos, papéis, escopos, 32 OS, 3 contratos, 9 planos (conteúdo comparado por resumo) |
| Credenciais | As existentes seguem com a data original; nenhuma temporária criada |
| Permissões no banco | A API não lê a tabela de senhas; `PUBLIC` não executa nenhuma das funções; todas pertencem ao papel interno |
| Fronts | Todos os arquivos servidos iguais aos gerados (sistema 90, portal 5, campo 11), com CSP |

## 6. Homologação

**Feita em produção, sem tocar em conta real:** as três telas de entrada abrem com o texto novo; o campo abre com o modo
sem sinal ativo; entrada e primeiro acesso com conta inexistente respondem 401 com a mesma mensagem; trocar, redefinir e
listar usuários sem sessão respondem 401; as três origens são aceitas pela API.

**Provada só no ambiente de teste (Playwright e API):** definir senha, primeiro acesso no sistema, no portal e no campo,
troca da própria senha, prazo de 24 horas. **Nenhum login foi feito em produção nesta rodada**, nem o do administrador
existente: senhas não são digitadas por quem publica.

### Roteiro que depende de login (cerca de 5 minutos)

1. Abra o sistema e entre com a sua conta de administrador e a senha de sempre. Deve entrar direto, sem pedir troca.
2. Configurações → Usuários. Confira a situação da senha de cada pessoa.
3. Adicione um usuário de teste, com e-mail seu e papel de técnico (isso cria uma conta; suspenda-a no fim).
4. Menu **⋯** → **Definir senha**: digite a sua senha e uma temporária de 12 caracteres ou mais. A linha passa a mostrar
   **Senha temporária**.
5. Numa janela anônima, abra o aplicativo de campo e entre com a conta de teste. Ele deve exigir a escolha da senha
   definitiva e só então abrir.
6. Volte a Usuários: a linha não mostra mais **Senha temporária**. Suspenda a conta de teste.

## 7. Pendências reais

- Fazer o roteiro da §6.
- Liberar, quando o administrador decidir, as contas que ainda aparecem como **Sem senha**.
- Ter um segundo administrador: sem recuperação por e-mail, o esquecimento da única senha administrativa só se resolve pelo
  comando no servidor.
- O comando `npm run admin:criar -- --redefinir-senha` está testado em PostgreSQL 16, mas não foi ensaiado no servidor de
  produção.
- Fora desta rodada, por decisão: recuperação por e-mail e MFA.

