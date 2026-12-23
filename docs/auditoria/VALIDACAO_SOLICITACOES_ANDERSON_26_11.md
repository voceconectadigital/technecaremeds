# Validação das solicitações do Anderson de 26/11/2026

> **Atualização de 23/12/2026, 11:08 UTC (produção conferida de novo, só leitura).** O veredito continua **PARCIALMENTE**, e o
> que falta é só configuração e operação: não há defeito técnico conhecido em aberto nas solicitações de 26/11.
>
> - **Resolvido depois desta verificação:** o assistente corrigido (PR #63) foi aberto em produção com login; preventiva
>   reaberta e vencimento exibido como "vence agora" foram corrigidos (PR #67); o administrador passou a liberar senhas pela
>   tela (PR #64).
> - **Produção agora:** API `a9c8d6b912da`, sistema `b3befbb`, 94 migrations.
> - **Sem mudança desde 26/11:** 3 procedimentos, 6 planos ativos, P4, P7 e P9 desligados, 25 OS abertas.
> - **Prazos:** a tolerância de OS-11 e OS-12 termina em 26/12 e a da OS-09 em 27/12/2026.
>
> Quadro consolidado: `RELATORIO_HOMOLOGACAO_FINAL_2026-12-22.md`, §9. As seções abaixo são o retrato de 22/12, preservado.

**As solicitações de 26/11 estão totalmente atendidas? PARCIALMENTE.**

- O sistema publicado permite o que ele pediu: periodicidade livre por plano, procedimento por equipamento e planos
  diferentes para o mesmo equipamento.
- Os dados de produção continuam como em 26/11: nenhum procedimento novo foi cadastrado e as 9 OS com procedimento errado
  seguem abertas.
- Havia um defeito no assistente: o atalho "Aplicar a todos de [categoria]" trocava procedimentos já escolhidos e tratava
  ventilador de UTI e de transporte como iguais. Corrigido e publicado no mesmo dia, depois da verificação (§8).

Verificação de 22/12/2026, 14:21 UTC, em transação somente leitura. Depois dela, a única mudança em produção foi a
publicação da correção da §8, só no sistema web, autorizada no mesmo dia. Nenhum dado, plano, OS ou contrato foi alterado.
Planos e OS usam os códigos de `REGULARIZACAO_PLANOS_2026-11-26.md` (P1–P9, OS-01 a OS-13); os identificadores reais
ficam fora do repositório.

## 1. Estado da produção em 22/12/2026

| Item | Situação |
|---|---|
| Versão da API | impressão `9054c26c6391`, a mesma publicada em 04/12 a partir da `main` `2a10ce6` |
| Versão do sistema web | `main` `362eebb`, publicada em 22/12 por volta das 15h UTC, depois da verificação; antes, `2a10ce6` |
| Migrations | 92, última `0092` |
| Organizações | 1 (não há dados de outra organização a separar) |
| Alterações registradas desde 26/11, 12h UTC | 3 na auditoria: a renovação do contrato e o desligamento de P4 e P7. Nenhuma em OS, tarefas de plano ou procedimentos |
| OS | 32 no total, 25 abertas, 0 criadas e 0 canceladas desde 26/11 |
| Planos | 9: 6 ativos, 3 desligados (P4, P7 e P9) |
| Varredura dos planos | rodando sem erro nas últimas 48 h; nas execuções conferidas, 0 ciclos e 0 OS |

## 2. Requisitos e situação

| # | Requisito | Situação | Evidência |
|---|---|---|---|
| 1 | Periodicidade conforme a necessidade de cada cliente | IMPLEMENTADO_E_VALIDADO | Intervalo de 1 a 60 com unidade à escolha, na criação e na edição. Em produção convivem planos mensal, trimestral, semestral e anual |
| 2 | Procedimento definido por equipamento | IMPLEMENTADO_E_VALIDADO | O assistente tem um seletor por equipamento e não avança se faltar algum; o servidor também recusa. O atalho foi corrigido: item 6 |
| 3 | Vários procedimentos na mesma OS | IMPLEMENTADO_E_VALIDADO | Um principal e adicionais por equipamento; todos vão para a OS |
| 4 | Planos diferentes por tipo de manutenção no mesmo equipamento | IMPLEMENTADO_E_VALIDADO | Preventiva, calibração, segurança elétrica, qualificação e educação continuada. O mesmo equipamento já aparece em mais de um plano |
| 5 | Checklists separados para ventilador de UTI e de transporte | PENDENTE_CONFIGURACAO | O sistema aceita um procedimento para cada, com versões próprias. Nenhuma das duas preventivas foi cadastrada |
| 6 | O atalho por categoria respeita a diferença entre UTI e transporte | IMPLEMENTADO_E_VALIDADO | Era defeito, reproduzido em teste. Corrigido, coberto por testes, publicado em 22/12 e conferido em produção com login, sem salvar (§8) |
| 7 | Impedir checklist de outra natureza (ex.: calibração como principal de uma preventiva) | IMPLEMENTADO_E_VALIDADO | A tela só lista os do tipo do plano e o servidor recusa os outros |
| 8 | Impedir checklist de outra tipologia (ex.: incubadora em ultrassom) | FORA_DO_ESCOPO | O procedimento não guarda a que tipo de equipamento se destina, então o sistema não avisa nem bloqueia. A escolha é de quem cria o plano. Bloqueio automático seria função nova |
| 9 | Procedimentos cadastrados pelo Anderson | PENDENTE_CONFIGURACAO | 0 novos desde 26/11 (§3) |
| 10 | Planos ativos com procedimento adequado | PENDENTE_CONFIGURACAO | Nenhum dos 6 ativos está correto: 3 com procedimento errado, 3 sem procedimento (§4) |
| 11 | OS com procedimento errado corrigidas | DEPENDENCIA_OPERACIONAL | 9 abertas e intocadas (§5) |
| 12 | P4 e P7 desligados | IMPLEMENTADO_E_VALIDADO | Desligados desde 26/11; o ciclo de 12/12 do P4 não foi aberto |

Nenhum item está em CONFIGURADO_PELO_CLIENTE: não há procedimento nem plano novo do cliente.

**Testes executados agora, sobre o mesmo código publicado:** 46 de 46 aprovados (procedimentos e planos, respostas de
24/11 no servidor e na tela, regularização). O defeito do item 6 não era coberto por eles.

## 3. Procedimentos

**Existentes (3, todos na versão 1, publicados antes de 26/11):**

| Procedimento | Natureza | Itens | Observação |
|---|---|---|---|
| Preventiva de incubadora neonatal de transporte | preventiva | 4 | Natureza correta. Não há incubadora cadastrada. É o procedimento usado por engano em P2, P3 e P4 |
| Preventiva de bomba de infusão | preventiva | 2 | Natureza correta; título com erro de digitação |
| Calibração de ventilador pulmonar | calibração | 1 | Natureza correta. Não distingue UTI de transporte; um único item, com a palavra "volume" digitada errado |

A tipologia só aparece no título: o cadastro não tem esse campo.

**Ausentes para os planos atuais:**

| Procedimento | Usado em |
|---|---|
| Preventiva de ventilador de UTI | P1 e P5 |
| Preventiva de ventilador de transporte | P2 |
| Preventiva de monitor multiparamétrico | P1 |
| Preventiva de desfibrilador | P2 e P3 |
| Preventiva de ultrassom | P4 e P6 |
| Calibração de monitor multiparamétrico | P8 |
| Calibração de eletrocardiógrafo | P9, se for religado |

## 4. Planos P1 a P9

Todos existem e são os originais; nenhum foi editado, arquivado ou substituído.

| Plano | Ativo | Gera sozinho | Procedimento hoje | Próxima abertura | Situação |
|---|---|---|---|---|---|
| P1 semestral, setor, 5 equipamentos | sim | sim | sem principal; adicional: calibração de ventilador em bomba, monitor e ventilador | 28/04/2027 | errado |
| P2 semestral, setor, 2 equipamentos | sim | sim | incubadora em desfibrilador e ventilador de transporte | 04/04/2027 | errado |
| P3 semestral, 1 equipamento | sim | sim | incubadora em desfibrilador | 16/04/2027 | errado |
| P4 mensal, setor, 1 equipamento | **não** | sim | incubadora em ultrassom | nenhuma enquanto desligado | desligado em 26/11 |
| P5 trimestral, categoria, 2 equipamentos | sim | não | nenhum | 17/02/2027 (só o ciclo, sem OS) | sem procedimento |
| P6 semestral, 1 equipamento | sim | sim | nenhum | 29/03/2027 | sem procedimento |
| P7 semestral, setor sem equipamento | **não** | sim | bomba de infusão | nenhuma enquanto desligado | desligado em 26/11 |
| P8 anual, categoria, 1 equipamento | sim | não | nenhum | 11/07/2027 (só o ciclo, sem OS) | sem procedimento |
| P9 semestral, setor, 1 equipamento | **não** | sim | nenhum | nenhuma enquanto desligado | desligado em 09/11 |

**Duplicidade:** nenhum ciclo repetido, nenhum equipamento repetido no mesmo ciclo e nenhuma OS ligada a dois itens.
Há sobreposição entre planos: os 2 ventiladores de UTI estão em P1 e P5, e o ultrassom tem OS aberta de P4 e de P6.
Planos diferentes para o mesmo equipamento são permitidos pela regra 4, mas os dois pares são de preventiva.

## 5. OS identificadas em 26/11

| OS | Situação em 22/12 |
|---|---|
| OS-01 a OS-05 (P1) | abertas, sem resposta nem técnico; vencem em 13/05/2027 |
| OS-06 e OS-07 (P2) | abertas, sem resposta nem técnico; vencem em 19/04/2027 |
| OS-08 (P3) | aberta, sem resposta nem técnico; vence em 21/04/2027 |
| **OS-09 (P4)** | aberta, sem resposta nem técnico; **vence hoje, 22/12/2026** |
| OS-10 (P4, ciclo 1) | concluída em 09/11 com checklist de incubadora num ultrassom, 3 respostas; preservada como histórico |
| **OS-11 e OS-12 (P5)** | não estavam erradas: agendada e em execução, sem checklist. O prazo do ciclo **venceu em 19/12/2026** com 0 de 2 concluídas |
| OS-13 (P6) | em execução, sem checklist; vence em 13/04/2027 |

Nenhuma foi dispensada, cancelada, corrigida ou substituída.

## 6. Risco de geração automática indevida

- **Até 28/03/2027 nenhum plano gera OS sozinho**, se nada mudar. As primeiras seriam P6 (29/03, sem procedimento), P2
  (04/04), P3 (16/04) e P1 (28/04), as três últimas com procedimento errado.
- **P4:** o ciclo previsto para 12/12 não foi gerado. **Se for religado como está, a próxima varredura abre o ciclo de
  22/12/2026 a 22/01/2027 e cria outra OS de incubadora para o ultrassom.** Não religar antes de corrigir.
- **P9:** se for religado, também abre ciclo na varredura seguinte e gera OS sem procedimento.
- **P5 e P8:** têm 2 e 1 itens pendentes. "Gerar OS deste ciclo" ou "Executar" criaria OS sem procedimento.
- **P7:** não alcança equipamento hoje; religado, geraria OS de bomba para o que entrasse no setor.
- **P8, ao editar:** a única calibração publicada é a de ventilador, então é a única opção oferecida para o monitor.
  Não escolher; cadastrar antes a calibração de monitor.

**Manutenção sem cobertura:** o ultrassom do P4 está sem OS válida para dezembro. Se a preventiva do mês for necessária,
abrir a OS à mão: Solicitações → Abrir solicitação → Aceitar e gerar OS (não há botão "Nova OS").

## 7. Pendências do Anderson

| # | Ação | Consegue pela tela? |
|---|---|---|
| 1 | Cadastrar os procedimentos da §3, com ventilador de UTI e de transporte separados | Sim: Planos → Procedimentos |
| 2 | Corrigir o título da preventiva de bomba e o item da calibração de ventilador (nova versão) | Sim: Planos → Procedimentos |
| 3 | P3, P5, P6 e P8: escolher o procedimento certo de cada equipamento | Sim: ficha do plano → Editar. Vale para as próximas OS |
| 4 | P1, P2 e P4: criar os planos novos por equipamento e desligar os antigos | Sim: assistente e "Desligar plano" |
| 5 | Dar andamento à OS-11 e à OS-12, vencidas em 19/12 | Sim: na própria OS |
| 6 | Encerrar as OS-01 a OS-07 e OS-09 sem que voltem a ser geradas | **Não pela tela.** A dispensa existe só na API. Cancelar pela tela devolve o item a "pendente" |

O item 6 pode ser executado pela equipe técnica com autorização específica, depois dos procedimentos.

**Já respondido, não perguntar de novo:**
- Ventilador de transporte tem procedimento próprio (D2 da regularização).
- Periodicidade e quais planos cada equipamento recebe são configuração dele no sistema (D1, D3 e D4).

**Ajuste no roteiro de 26/11:** o P4 novo previa o primeiro vencimento em 22/12/2026. A partir de amanhã o assistente
recusa essa data, por já ter passado. Usar início em 22/12/2026 e primeiro vencimento em 22/01/2027. As datas de P1 e P2
continuam válidas.

## 8. Defeito técnico: corrigido e publicado

**O atalho "Aplicar a todos de [categoria]" sobrescrevia escolhas já feitas.** Gravidade média. Ficou em produção
de 25/11 a 22/12/2026. A correção entrou pela PR 63 (merge `362eebb`) e está no ar no sistema web desde 22/12.

- **Efeito:** quem escolhia o procedimento do ventilador de transporte e depois usava o atalho a partir de um ventilador
  de UTI perdia a primeira escolha, sem aviso. A OS sairia com o checklist errado.
- **Causa:** `aplicarNaCategoria`, em `apps/web/src/features/planos/novo-plano.tsx`, atribuía o procedimento a todos da
  mesma categoria sem verificar escolha existente. Os dois tipos de ventilador estão na mesma categoria em produção e só
  diferem no modelo.
- **Correção:**
  - O atalho só preenche equipamentos da mesma categoria **e** do mesmo modelo que ainda não têm procedimento, adicional
    nem data (educação continuada). O que já foi definido nunca é trocado.
  - O botão diz a categoria, o modelo e quantos serão preenchidos, e some quando não há nenhum.
  - Equipamento sem modelo no cadastro não entra no atalho: sem o modelo não há como saber se é igual.
  - A revisão final mostra a categoria e o modelo de cada equipamento e marca o que veio do atalho.
  - "Criar plano" confere as escolhas de novo. Se entrou equipamento no setor depois do passo Procedimentos, não salva e diz
    qual está faltando.
- **Testes:** `apps/web/src/__tests__/planos-atalho-categoria.test.tsx`, 7 testes: mesmo modelo, modelos diferentes,
  categorias diferentes, escolhas e adicionais existentes, datas, sem modelo, revisão e gravação.
- **Publicação:** só o sistema web, sem migration. API, banco, portal e campo não mudaram.
  - Conferido no ar: o arquivo do assistente é idêntico ao gerado a partir da `main`, o texto antigo do botão não aparece
    mais, a API responde e a tela de entrada abre sem erros.
  - Conferido depois, com login em produção e sem salvar: seletor por equipamento, atalho só para categoria e modelo iguais
    e bloqueio quando falta procedimento.
  - Quem já estava com o sistema aberto precisa recarregar a página.
  - Para voltar atrás: gerar e publicar o sistema web a partir de `2a10ce6`. A reprodução idêntica foi conferida antes do
    deploy.
- **Alcance do defeito:** em produção, os ventiladores de UTI e de transporte estão em clientes diferentes, portanto o caso
  não ocorria num mesmo plano com os equipamentos atuais.

**Melhorias possíveis, não aprovadas e fora desta rodada:** tipologia no cadastro do procedimento, com aviso de
incompatibilidade; botão "Dispensar" na ficha do plano.

## 9. Próxima ação recomendada

1. **Anderson cadastra os procedimentos** da §3. É o que destrava todo o resto.
2. **Regularizar plano a plano**, com autorização e backup novo, pelo roteiro de 26/11 e com a data do P4 ajustada.
3. **Homologar** uma OS gerada de cada plano, conferindo o checklist de cada equipamento.

O prazo para regularizar P1, P2, P3 e P6 sem nova OS indevida é 28/03/2027. O ultrassom mensal e as duas OS vencidas do
P5 pedem atenção agora.
