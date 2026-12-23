# Homologação técnica final (22/12/2026)

**Situação: pronto para a homologação operacional.** Três defeitos encontrados, corrigidos e publicados. Nenhuma perda de
dados. O que falta depende de configuração do Anderson, de login de outras pessoas ou de autorização.

> **Quadro consolidado e atualizado em 23/12/2026: §9.** Roteiro para o Anderson:
> [`ROTEIRO_HOMOLOGACAO_ANDERSON.md`](ROTEIRO_HOMOLOGACAO_ANDERSON.md).

Repositório público: clientes, planos e OS usam os códigos de `REGULARIZACAO_PLANOS_2026-11-26.md` (P1–P9, OS-01 a OS-13).
Horários em UTC; a publicação foi às 02:29 de 23/12 (23:29 de 22/12 em Brasília).

## 1. Matriz

| Requisito | Status anterior | Correção executada | Teste e evidência | Produção | Bloqueio |
|---|---|---|---|---|---|
| Preventiva reaberta não conta como executada | Defeito desconhecido | Migration `0094` (só o corpo de uma função) | `plano-os-reaberta.test.ts`: 2 reprovam sem a 0094, 2 aprovam com ela | **CONCLUÍDO E PUBLICADO** | — |
| Vencimento de plano legível | Defeito desconhecido: 19/03/2027 aparecia como "vence agora" | Data do calendário na ficha, nas listas, no cronograma e em "Executar plano" | `planos-vencimento.test.tsx`, E2E `planos-gerar-os`, conferido em produção com login | **CONCLUÍDO E PUBLICADO** | — |
| Erro da fila diagnosticável no log | Defeito desconhecido: gravava `[object Object]` | Log com mensagem, código e fila | `erro-legivel.test.ts` | **CONCLUÍDO E PUBLICADO** | — |
| Diferença entre backups | 75.465 × 73.350 linhas, sem explicação | Nenhuma: é a retenção da fila | §3 | **CONCLUÍDO** | — |
| Login administrativo existente | Não homologado | Nenhuma | Sessão de administrador aberta às 18:46 de 22/12, depois da publicação das credenciais (18:12) | **CONCLUÍDO E PUBLICADO** | — |
| Identificar quem está sem senha | Só em teste | Nenhuma | Tela de Usuários com login: 4 das 6 contas marcadas "Sem senha", igual ao banco | **CONCLUÍDO E PUBLICADO** | — |
| Menu Definir/Redefinir senha; titular protegido | Só em teste | Nenhuma | Com login: menu presente nas 5 contas permitidas e ausente na do titular. Nada foi enviado | **CONCLUÍDO E PUBLICADO** | — |
| Senha temporária, 24 h, troca obrigatória, troca da própria senha, sessões anteriores encerradas | Só em teste | Nenhuma | `api-credenciais.test.ts`; E2E `senha`, `portal-senha`, `campo-senha` | **IMPLEMENTADO, MAS NÃO HOMOLOGADO COM LOGIN** | Exige definir senha numa conta real |
| Permissões e isolamento entre organizações | Em teste | Nenhuma | `api-credenciais`, `api-tenant-isolation`, `tenant-isolation`, `acesso-rbac` | **IMPLEMENTADO, MAS NÃO HOMOLOGADO COM LOGIN** | Produção tem uma só organização |
| Login do portal e do campo | Só em teste | Nenhuma | As duas entradas abrem pedindo senha; E2E aprovados | **IMPLEMENTADO, MAS NÃO HOMOLOGADO COM LOGIN** | A conta do portal não tem senha |
| Assistente de planos (PR #63) | Publicado, sem ver com login | Nenhuma | §5 | **CONCLUÍDO E PUBLICADO** | — |
| Contratos, OS, ciclos, SLA, estoque | Conferidos em 04/12 | Nenhuma | §4 | **CONCLUÍDO** | — |
| Procedimentos que faltam para P1–P9 | 0 cadastrados | Nenhuma | §5 | **PENDENTE DE CONFIGURAÇÃO DO ANDERSON** | 7 procedimentos |
| Encerrar as OS com procedimento errado | 9 abertas | Nenhuma | §5 | **DEPENDENTE DE AUTORIZAÇÃO OPERACIONAL** | Depois dos procedimentos |
| Religar P4 e P7 | Desligados | Nenhuma | Confirmado no banco | **DEPENDENTE DE AUTORIZAÇÃO OPERACIONAL** | Manter desligados |
| Recuperação de senha por e-mail, MFA, faturamento, V2, bloqueio de procedimento por tipologia | — | — | — | **FORA DO ESCOPO** | — |

Nada ficou em "CORRIGIDO, AGUARDANDO PUBLICAÇÃO".

## 2. Defeitos corrigidos (PR #67, merge `b3befbb`)

**Preventiva reaberta continuava como feita.** Reabrir uma OS fechada não desfazia a marca no item do plano. Se ela fosse
cancelada depois, o equipamento ficava sem preventiva e sem pendência, e a conformidade e a meta do contrato contavam a
execução. Produção não tinha nenhum caso (0 OS reabertas), portanto nenhum número muda.

**"Vence agora".** O formatador só conhecia o passado. Além disso, "Executar plano" e o título do cronograma mostravam a
véspera, por ler no fuso de Brasília um dia gravado à meia-noite UTC.

**Log da fila.** Às 01:03 de 23/12 o worker registrou 5 erros ilegíveis em menos de 1 segundo e voltou ao normal 6 segundos depois. O
banco não registrou erro nem reiniciou. A causa exata se perdeu por causa deste defeito. O servidor é compartilhado e
estava com carga alta uma hora depois (22,9), o que sugere lentidão, mas não prova. Se repetir, o log dirá.

## 3. Backups: a diferença é a fila de tarefas

**Nenhum dado de negócio foi perdido.** A contagem do backup soma todas as tabelas, inclusive a fila interna de tarefas, que
apaga sozinha o que terminou há mais de 7 dias.

| Pergunta | Resposta |
|---|---|
| Mesmo conjunto de tabelas? | Sim: 130 nos dois |
| Por que o número é tão alto? | A fila é particionada e o método conta cada tarefa duas vezes, na tabela-mãe e na partição |
| A conta do backup de 22/12 fecha? | Sim, exatamente: 2 × 35.194 tarefas + 31 linhas auxiliares da fila + 2.931 de negócio = **73.350** |
| E a do backup de 04/12? | A diferença de 2.115 linhas equivale a cerca de 1.060 tarefas; o sistema cria cerca de 4.690 por dia. É cálculo: as tarefas daquela semana já foram apagadas |
| Houve exclusão em tabela de negócio? | Não. Em todas as tabelas, inseridas menos removidas é igual à contagem atual. Fora da fila, só há remoções em três: fatos de relatório, que são recalculados (17), permissões de papel (4) e identificador de equipamento (1) |
| Quanto a fila já apagou? | 305.923 tarefas desde o início, todas da própria fila |
| Backups íntegros? | Sim: os dois passaram na restauração isolada, com 130 tabelas e contagens iguais às esperadas |

Melhoria possível no HostPanel, não feita: contar a fila à parte, para o total só variar com dado de negócio.

## 4. Contratos, OS e automações (somente leitura)

| Verificação | Resultado |
|---|---|
| Contratos | 3 ativos e vigentes; nenhum vencido, suspenso ou bloqueado |
| Renovações | 1, a manual autorizada em 26/11. Nenhuma inesperada |
| OS | 32; 25 abertas; 0 criadas ou alteradas desde 26/11 |
| OS ou ciclos duplicados | 0 números repetidos, 0 itens com duas OS, 0 ciclos repetidos ou sobrepostos, 0 equipamentos repetidos no ciclo |
| Relações entre cliente, local, equipamento, plano, contrato, OS e chamado | 0 incoerências em 10 verificações |
| Automações | 0 regras; 281 eventos, 0 presos, 0 com erro; nenhuma tarefa da fila falhou nos últimos 7 dias |
| SLA | 0 relógios correndo em OS encerrada, 0 repetidos, 0 vencidos sem marca |
| Estoque | 0 saldos diferentes dos movimentos, 0 negativos |
| Cronômetros esquecidos | 0 |
| Operação que deveria estar bloqueada | Nenhuma: sem contrato parado, não há bloqueio a aplicar. 7 OS abertas são de cliente sem contrato, o que a regra permite |

Os 44 relógios de SLA das OS abertas já estouraram: são OS antigas sem andamento, não erro de cálculo.

## 5. Planos de manutenção

**Assistente em produção, com login e sem salvar** (setor de P1, 5 equipamentos):

- Um seletor de procedimento por equipamento; só procedimentos preventivos são oferecidos para plano preventivo.
- O atalho cita categoria, modelo e quantidade, preenche só os iguais sem escolha e não troca o que já foi escolhido.
- Sem procedimento em algum equipamento, não avança e diz quantos faltam.

Periodicidade, vários planos, geração sem duplicação e recusa pelo servidor: cobertos por `maintenance-plans`,
`planos-procedimentos`, `regularizacao-planos-2026-11-26`, `conclusao-anderson-2026-11-24` e `api-plans`.

**Procedimentos:** 3 publicados, os mesmos de 26/11. Faltam 7: preventivas de ventilador de UTI, ventilador de transporte,
monitor, desfibrilador e ultrassom; calibrações de monitor e de eletrocardiógrafo (esta só se P9 for religado).

**Manutenções de dezembro:**

| Item | Vencimento | Fim da tolerância | Risco |
|---|---|---|---|
| OS-11 e OS-12 (P5, ventiladores de UTI) | 19/12/2026 | **26/12/2026** | Ventilador sem a preventiva trimestral. O sistema ainda mostra "no prazo", por causa dos 7 dias de tolerância |
| OS-09 (P4, ultrassom) | 22/12/2026 | **27/12/2026** | Procedimento errado. Não executar com esse checklist; se a preventiva do mês for necessária, abrir OS manual |

Nenhum plano gera OS sozinho até 28/03/2027. As primeiras são P6 (29/03), P2 (04/04), P3 (16/04) e P1 (28/04).

## 6. Módulos

Telas abertas em produção com login de administrador, só navegação, sem mensagem de erro: Hoje, Qualidade, Painel,
Relatórios, Ferramentas, Solicitações, OS, Agenda, Planos, Procedimentos, Clientes, Equipamentos, Estoque, Store, Contratos,
Orçamentos, Usuários, Equipes, Metas, Logomarcas, Automações e Meu perfil; fichas de OS, contrato, cliente, equipamento,
solicitação e plano.

| Módulo | Cobertura automática (CI) | Uso real em produção |
|---|---|---|
| Equipes | `pente-fino-lacunas`, `equipes`, `equipe-da-os` | 0 equipes |
| OS e horas técnicas | `api-work-orders`, `api-execution`, `api-conclusao-anderson-2026-11-24`, E2E `jornada` | Nenhuma conclusão desde 25/11 |
| Peças e estoque | `inventory`, `pente-fino-estoque*`, E2E `estoque` | 14 itens |
| Medições e calibração | `api-metrologia`, `medicao-imutavel` | 0 medições |
| Contratos e SLA | `contracts`, `sla`, `contrato-cadastro-sla`, E2E `contrato-atendimento` | 3 contratos |
| Store e orçamentos | `api-estoque-store`, `api-pedidos-store`, `quotes`, E2E `comercial` | 3 orçamentos, 0 ofertas |
| Qualidade e certificados | `api-qualidade*`, `documents`, E2E `qualidade` | 0 certificados |
| Relatórios | `api-relatorios*`, `relatorio-oficial`, E2E `relatorios` | Tela aberta; nenhum gerado |
| Portal | `api-portal*`, E2E `portal` | Conta sem senha |
| Campo e offline | `api-field-sync`, `sincronizacao`, `pente-fino-campo`, E2E `campo` | Não homologado com login |

As telas acima estão publicadas, mas **gravar** nesses módulos fica como IMPLEMENTADO, MAS NÃO HOMOLOGADO COM LOGIN.

## 7. Testes e publicação

| Item | Resultado |
|---|---|
| CI no commit final (`fb9bd91`) | Estático, PostgreSQL 16 (**3.120 testes, 207 arquivos**), ponta a ponta (**243 aprovados, 1 pulado**) e Gate verdes |
| Backup | `3040bad5…`, 22/12 17:59, restauração isolada aprovada; nenhum registro na auditoria entre ele e a publicação |
| API e workers | job `89dd7677…`, impressão `a9c8d6b912da`; `ready` 200; 0 reinícios; logs sem erro logo após subir |
| Migration | `0094`, checksum igual ao do repositório. Produção passou de 93 para 94 |
| Sistema | `index-X6r9iVs4.js`, deploy `9c5fc213`; 87 arquivos iguais aos gerados; CSP ativa |
| Portal e campo | Sem mudança |
| Dados antes e depois | OS, itens, ciclos, planos, tarefas, contratos, vínculos e datas de credencial idênticos |

A publicação deixou a API fora por alguns segundos, como nas anteriores.

**Volta:** API `aebbff9` (imagem preservada no servidor; a `0094` pode ficar, o código da API é o mesmo). Sistema `aebbff9`
(`index-BTa65lMM.js`): pacote regenerado antes da publicação, 86 de 86 arquivos iguais aos que estavam no ar.

## 8. O que falta

**Anderson, pela interface:**
1. Dar andamento à OS-11 e à OS-12 até 26/12.
2. Cadastrar os 7 procedimentos e escolher o de cada equipamento.
3. Liberar as 4 contas sem senha, inclusive a do portal, e criar um segundo administrador (passo a passo em
   `docs/SENHAS-E-ACESSOS.md`).
4. Usar uma vez, de verdade: concluir uma OS com horas, sincronizar o campo, entrar no portal.

**Autorização específica:** dispensar os itens das OS-01 a OS-07 e OS-09 (só pela API), cancelar e refazer a OS-08, criar os
planos novos e religar. Só faz sentido depois do item 2.

## 9. Situação consolidada em 23/12/2026

Conferida às 11:08 UTC, em transação somente leitura e por requisições públicas. Nada foi alterado em produção.

**Linha do tempo das PRs**

| PR | Merge | O que mudou | Publicação |
|---|---|---|---|
| #63 | `362eebb` | Atalho do assistente de planos não troca escolhas já feitas | Sistema, 22/12 |
| #65 | `ea84007` | Registro da publicação da #63 | Só documentação |
| #64 | `aebbff9` | Gestão de credenciais; migration `0093` | API, workers, sistema, portal e campo, 22/12 |
| #66 | `d5376e6` | Registro da publicação da #64 | Só documentação |
| #67 | `b3befbb` | Preventiva reaberta, vencimento e log da fila; migration `0094` | API, workers e sistema, 23/12 02:29 UTC |
| #68 | `06fd0f7` | Este relatório | Só documentação |
| #62 | `9a9df51` | Fechamento técnico de 04/12 | Só documentação |

**Produção**

| Item | Valor |
|---|---|
| API | impressão `a9c8d6b912da`; `ready` 200; entrada por senha, mínimo de 12 caracteres |
| Sistema, portal e campo | `index-X6r9iVs4.js`, `index-KlScRWJs.js`, `index-CBIiOXm9.js`; os três respondem 200 e são aceitos pela API |
| Banco | 94 migrations, última `0094` |
| OS | 32, 25 abertas; última alteração em 13/11/2026 |
| Planos | 6 ativos, 3 desligados (P4, P7 e P9) |
| Procedimentos | 3, nenhum novo |
| Equipes | 0 |
| Contas | 6 ativas: 2 com senha, 4 sem; nenhuma temporária em aberto, nenhuma bloqueada |

### 9.1 Concluído e publicado

- Assistente de planos com procedimento por equipamento, periodicidade livre e atalho corrigido.
- Senha temporária definida pelo administrador, troca obrigatória e troca da própria senha nos três aplicativos.
- Preventiva reaberta deixa de contar como feita; vencimento mostrado com a data certa; erro da fila legível.
- Bloqueio por contrato parado, renovação, horas técnicas, equipes e escopo por cliente e setor (rodadas anteriores).

### 9.2 Testado automaticamente

CI do commit final da #67: **3.120 testes** em PostgreSQL 16 e **243 E2E** aprovados, 1 pulado. Cobre o que está em 9.1 e os
módulos da §6. As PRs só de documentação não repetem essas suítes.

### 9.3 Homologado com login em produção

Só com a conta de administrador, e **só navegando, sem gravar**:

- entrada do administrador depois da publicação das credenciais;
- telas da §6 e fichas de OS, contrato, cliente, equipamento, solicitação e plano;
- lista de usuários com a situação da senha, e o menu de senha ausente para o titular;
- assistente de planos (fechado sem salvar) e a data de vencimento corrigida.

**Ainda não homologado com login:** senha temporária e primeiro acesso, portal, campo, conclusão de OS com horas, equipes,
geração de relatório e qualquer gravação. É o que o roteiro cobre.

### 9.4 Configuração que depende do Anderson

- Cadastrar os 7 procedimentos da §5 e escolher o de cada equipamento.
- Liberar as 4 contas sem senha e criar um segundo administrador.
- Criar as equipes, se for usá-las.

### 9.5 Pendências operacionais de OS e planos

| Pendência | Quem | Prazo |
|---|---|---|
| OS-11 e OS-12: preventivas de ventiladores de UTI vencidas em 19/12 | Anderson | 26/12/2026 |
| OS-09: ultrassom com procedimento errado; não executar com esse checklist | Anderson | 27/12/2026 |
| OS-01 a OS-07 e OS-09: dispensar os itens (só pela API); OS-08: cancelar e refazer | Equipe técnica, com autorização | Depois dos procedimentos |
| Planos novos no lugar de P1, P2 e P4; ajuste de P3, P5, P6 e P8 | Anderson | Antes de 29/03/2027, primeira geração automática |
| P4 e P7 | Manter desligados | Até a regularização |

A OS feita à mão nasce em Solicitações → Abrir solicitação → Aceitar e gerar OS. Não há botão "Nova OS".

### 9.6 Futuro e fora do escopo

Recuperação de senha por e-mail, MFA, faturamento e cobrança, V2, tipologia no procedimento com bloqueio automático, botão
"Dispensar" na ficha do plano, paginação do pacote do campo e restauração completa em outra máquina.
