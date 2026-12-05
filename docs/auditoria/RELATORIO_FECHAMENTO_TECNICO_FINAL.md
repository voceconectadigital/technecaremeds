# Fechamento técnico final — 04/12/2026

Repositório público: nomes de clientes, credenciais e mapas privados ficam fora deste arquivo. Códigos de cliente e plano
seguem a convenção dos relatórios anteriores (P1–P9, contrato de demonstração).

## 1. O que estava pendente

| Item | Origem |
|---|---|
| Publicar a PR #60 (equipes, OS revogada sai do campo, escopo por setor no pacote) | rodada 04/12 |
| Aviso de "ambiente de desenvolvimento" na entrada do portal em produção | rodada 25/11 |
| Conferir contratos, automações, OS e ciclos desde 25/11 | rodada 25/11 |
| Horas técnicas de ponta a ponta | rodada 24/11 (D-3) |
| Provar a recuperação do backup só com a chave externa | rodada 25/11 §13 |
| Limites do offline: 500 OS, rascunho de OS revogada, pacote incompleto | PR #60 |
| PRs #32 e #43 obsoletas; #31 substituída; AI-HANDOFF | Git |
| P4 sem geração automática (ciclo de 12/12); regularização dos planos | rodada 26/11 |

## 2. O que foi corrigido

**PR #60 (já mesclada antes desta rodada, `fc462df`)**
- Equipes: tela Configurações → Equipes (criar, renomear, ativar/desativar, incluir/retirar pessoa), com a permissão
  `team.manage` que já existia.
- Pacote do campo: lista completa de OS vigentes (`work_order_ids`); o aparelho apaga a OS que saiu do escopo só com
  lista válida e coerente.
- Pacote do campo: o filtro de clientes **e setores** passa a valer também para a OS atribuída direto à pessoa (antes,
  quem perdia um setor continuava recebendo as OS de lá, com toda ação voltando 404).

**PR #61 (esta rodada)**
- **Portal:** a entrada lê `/auth/config` como o sistema. Produção usa senha (`provider: password`); a tela antiga só
  conhecia o modo de desenvolvimento, mostrava o aviso sempre e **a entrada nem funcionava em produção** (a API recusa
  o modo local). Agora pede senha e não avisa; sem resposta do servidor, assume o modo seguro. O modo local só aparece
  com `provider: local`, e o boot da API continua recusando-o fora de desenvolvimento.
- **Campo:** a OS que sai do aparelho leva o texto não concluído (diagnóstico, parecer, resolução, horas, assinatura)
  para a tela Atenção, com o motivo. Sem botão de reenvio (rascunho não é comando); some só pelo descarte confirmado.

## 3. O que foi publicado

Todas a partir da `main` `2a10ce6` (merge da PR #61), na ordem API → conferir impressão → fronts. Nenhum
componente ficou de fora sem motivo: os quatro tinham código novo.

| Componente | Publicação | Conferência | Volta |
|---|---|---|---|
| API + workers (HostPanel) | job `d365bc9f…`, 04/12 23:36–23:38 UTC, imagem `2a10ce6cb094` | `/v1/health/version` → impressão **`9054c26c6391`** (= `main`); saúde: Postgres sem porta pública, API e workers rodando com 0 reinícios, endpoint 200, login da aplicação sem privilégio; migrate sem DDL novo | deploy de `cb712959b3908fd3d2f3763b72d0813b38e5e68b` (impressão `374412eb7b9d`) |
| Sistema (Pages `technecare-web`) | deploy `b1c91b50`, `index-YjIeuXzg.js` | servindo o pacote novo, CSP ativa | rebuild de `cb71295` + deploy |
| Portal (`technecare-portal`) | deploy `b73b2917`, `index-TAXkR8uF.js` | entrada com senha, **sem** o aviso; CSP ativa | idem |
| Campo (`technecare-field`) | deploy `3603243a`, `index-B-puuJyS.js` | entrada com senha, sem aviso; CSP ativa | idem |

Compatibilidade: campo antigo com a API nova ignora `work_order_ids`; campo novo com API antiga não apaga nada (o
campo é opcional). Nenhuma mudança de banco.

## 4. Testes e CI

| PR | HEAD | Estático | Gate | PostgreSQL 16 | Ponta a ponta |
|---|---|---|---|---|---|
| #60 | `e0911ac` | ✅ | ✅ | ✅ | ✅ |
| #61 | `a416183` | ✅ | ✅ | ✅ (3.072 testes; o 1º disparo falhou só pela regra de marca num teste novo, corrigida) | ✅ |

Local: campo 98 testes, portal 5, suítes afetadas da API 197; typecheck, lint e formatação limpos.

Cobertura das homologações pedidas, por teste automatizado:

| Fluxo | Onde |
|---|---|
| Equipes: criar, editar, desativar/reativar, incluir/retirar, permissões, outra organização | `apps/api/src/__tests__/pente-fino-lacunas.test.ts`, `apps/web/src/__tests__/equipes.test.tsx` |
| Equipe da OS, troca de equipe, execução pelo membro | `pente-fino-lacunas.test.ts` (PATCH /work-orders/:id/team) |
| Peças e medições: almoxarife/metrologista fora do cliente, do setor ou da organização → 404 sem gravar | `pente-fino-lacunas.test.ts` |
| Sincronização: revogação por equipe, por setor e do responsável; lista inválida/incompleta; pacote cortado; rede/servidor fora; fila e rascunho preservados | `pente-fino-lacunas.test.ts`, `apps/field/src/__tests__/sincronizacao.test.ts`, `apps/field/src/telas/__tests__/atencao.test.tsx` |
| Horas: início/término obrigatórios, validação, conclusão no sistema e no campo, apuração por contrato separando preventiva e corretiva | `api-conclusao-anderson-2026-11-24.test.ts` (D-3), `e2e/specs/jornada.spec.ts`, `pente-fino-campo.test.ts` |
| Portal: entrada por senha em produção, modo local só em desenvolvimento | `apps/portal/src/telas/__tests__/entrar.test.tsx` |

## 5. Migrations e backups

- Nenhuma migration nova desde a `0092` (produção: 92 migrations, última `0092`). A publicação não roda DDL novo.
- **Backup** `2d5e6c05-2533-47ae-b7f3-a9c97e1ac328` (job `00754ff3…`), 04/12 23:20–23:22 UTC, 3.215.392 bytes, cifrado,
  cópia externa verificada.
- **Teste de restauração** (job `2aa40046…`), 23:22–23:24 UTC: restaurado **da cópia externa** num banco descartável,
  já removido; `pg_restore` saída 0, sem avisos; **75.465 linhas e 130 tabelas esperadas e obtidas**; impressão do
  conteúdo confere. Produção não foi tocada.
- **Chave externa:** o resultado registra `keySource: local-file` — a decifragem usou a chave do próprio servidor.
  A opção que faltava foi implementada no HostPanel: `restore_drill` com `keySource: "escrow"` usa **só** a cópia
externa, sem cair na chave local, e o job é reprovado se a chave não vier dela
([voceconectadigital/hostpanel#369](https://github.com/voceconectadigital/hostpanel/pull/369), 12 testes novos, suíte
completa 9.818 testes e CI do projeto aprovados). Publicada e provada em 05/12 (§5.1).

### 5.1 Recuperação com a chave externa — provada (05/12/2026, 02:08–02:41 UTC)

| Etapa | Evidência |
|---|---|
| Revisão do código | A chave em escrow só é liberada ao agente autenticado do próprio servidor (rota de agente, auditada, com chave de emergência); com `escrow_required` o arquivo local e o cache não são lidos; falha do escrow reprova o drill; o painel reprova (`chave_nao_veio_do_escrow`) se o agente não provar a origem |
| Backup do HostPanel antes | Banco do control plane `98030a6b…`, 805 MB, cópia no S3, SHA-256 conferido (2.850 entradas) |
| CI | Docker local, perfil release, no commit da merge `e945e98d` (install, typecheck, unitários, segurança): aprovado, evidência assinada |
| Painel | Merge da #369 em `e945e98d`; Worker publicado da `main` (versão `7f5c35b4…`, varredura de segredos do bundle aprovada). Volta: `wrangler rollback 8b3a2654-d5d4-41cd-a31b-1e917f7a3743` (commit `f2aa25f`) |
| Agente do servidor | Só `pgvps/backup.mjs` trocado (SHA-256 igual ao da `main`), sintaxe e import conferidos, serviço reiniciado, heartbeat ok. Volta: cópia anterior em `agent.bak-0.21.2-202612050239-pr369` |
| Drill | Job `0d46a21f…` do backup `2d5e6c05…` com `keySource: "escrow"`: **`result.restore.keySource = "control-plane-escrow"`**, política `escrow_required`, artefato da cópia externa (SHA-256 igual ao do backup), `pg_restore` saída 0 sem avisos, **130 tabelas e 75.465 linhas esperadas e obtidas**, impressão confere, banco descartável removido, veredito aprovado |
| Produção | Nenhuma restauração nem escrita: 32 OS, 3 contratos, 6 planos ativos, 92 migrations, 0 OS alteradas na última hora, banco sem reinício; API do Téchne Care no ar; containers dos outros serviços do servidor inalterados |

Limite: o drill roda no mesmo servidor. Prova que a cópia externa da chave existe, é liberada só ao agente e abre o
backup sem o arquivo local; a restauração completa em outra máquina não foi ensaiada. A chave liberada fica em cache
protegido (600) no próprio servidor, como já acontecia nas liberações anteriores.

## 6. Estado da produção

**Depois da publicação (04/12 ~23:40 UTC):** API `ready` 200, impressão `9054c26c6391`; 92 migrations; dados
idênticos aos de antes (32 OS, 3 contratos, 1 renovação, 6 planos ativos, 10 ciclos, 16 itens, 15 equipamentos,
0 equipes); nenhuma OS alterada; 0 eventos com erro; logs da API e dos workers sem erro nos primeiros 15 minutos;
fronts servindo os pacotes novos com CSP.

**Não homologado em produção com login:** não há sessão no navegador desta máquina e senhas não são digitadas por
mim. Equipes, permissões, OS, planos, contratos/SLA, Store/orçamentos, qualidade/certificados, relatórios, portal
autenticado e sincronização real ficam para a homologação com o Anderson (roteiro na §7); estão cobertos pelo CI
(§4). Atribuir equipe a uma OS real não foi feito: alteraria uma OS operacional.

**Leitura de 04/12 (transação somente leitura, sem alteração):**

| Verificação | Resultado |
|---|---|
| Renovações desde 25/11 | 1, a manual autorizada de 26/11 (contrato de demonstração, até 23/11/2027). Nenhuma inesperada |
| Contratos | 3 ativos e vigentes; nenhum suspenso, bloqueado ou vencido |
| OS criadas desde 25/11 | 0 |
| OS duplicadas por plano | 0 (nenhum item de ciclo com duas OS). Há 1 par aberto com mesmo equipamento e título — a OS errada já conhecida do P4, parte da regularização |
| Ciclos abertos / itens gerados desde 25/11 | 0 / 0 |
| Eventos com erro ou presos; notificações com falha (10 dias) | 0; 0. Regras de automação: 0 |
| Relógios de SLA rodando em OS encerrada | 0 |
| OS abertas sem contrato | 8 de 26 (OS anteriores ao vínculo com contrato; dado, não defeito) |
| OS concluídas desde 25/11 | 0 — nenhuma conclusão autorizada para homologar horas em produção |
| Maior número de OS abertas por pessoa | 15 (limite do pacote do campo: 500) |
| Planos | P4 e P7 desligados (e P9). Nenhum procedimento novo cadastrado pelo cliente desde 26/11 (3 publicados) |
| Equipes | 0 cadastradas |
| Usuário de portal | 1 ativo, **sem senha definida** |

## 7. Pendências operacionais do Anderson

1. **Definir a senha do usuário do portal** (redefinição pelo administrador). Sem ela o cliente não entra — e antes
   desta correção ele também não entrava.
2. **Cadastrar os procedimentos** que faltam (monitor, ventilador, desfibrilador, ultrassom, calibração de monitor) e
   escolher, no próprio sistema, o procedimento de cada equipamento dos planos. Só então a regularização P1–P8 é
   preparada (desligar/substituir/dispensar pede autorização específica).
3. **P4 segue desligado:** não haverá OS automática do ciclo de 12/12/2026 para a ultrassonografia mensal. Se a
   manutenção desse mês for necessária, abrir a OS manualmente ou criar o plano novo com o procedimento escolhido.
4. **Montar as equipes** em Configurações → Equipes, se quiser distribuir OS por grupo.
5. **Homologar horas com uma OS real** quando houver uma conclusão autorizada (nenhuma desde 25/11).
6. **Roteiro da homologação com login:** criar uma equipe, incluir e retirar uma pessoa, desativar; atribuir a equipe a
   uma OS escolhida por ele; lançar peça e abrir medição com almoxarife/metrologista; sincronizar o campo, retirar a
   pessoa da equipe e sincronizar de novo (a OS sai do aparelho; texto não concluído aparece em Atenção); concluir
   uma OS no sistema e outra no campo com início e término e conferir Horas técnicas do contrato.

## 8. Itens que exigem aprovação comercial

Sem mudança desde a rodada de 24/11: composição e valor dos pacotes, tarifas de hora técnica, fechamento mensal,
faturamento/cobrança. Nada disso foi implementado.

## 9. Riscos remanescentes e ações

| Risco | Ação |
|---|---|
| Pacote do campo sem paginação (500 OS; ativos 2.000) | Hoje o máximo é 15 por pessoa. Paginação exige mudar o protocolo de sincronização (cursor por página, marca só depois da última); registrado como item separado, fora desta fase |
| Recuperação completa em outra máquina não ensaiada (a chave externa já foi provada no drill, §5.1) | Ensaiar num servidor novo quando houver janela; não bloqueia a homologação |
| Estorno de movimento de estoque segue a visibilidade do almoxarifado, não o setor da OS | Regra existente do estoque; decidir na homologação se deve mudar |
| PR #33 (animações da apresentação) | Mantida aberta: decisão de produto |

## 10. Prontidão para homologação

**PRONTO PARA HOMOLOGAÇÃO OPERACIONAL**, com três condições já conhecidas: (1) definir a senha do usuário do portal
antes de o cliente entrar; (2) homologar com login, na presença do Anderson, os fluxos da §6; (3) a regularização dos
planos depende dos procedimentos do cliente. Nenhum risco crítico aberto no código publicado.
