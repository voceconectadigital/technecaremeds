# Roteiro de homologação — Anderson

Cerca de 1 hora. Repositório público: logins, nomes de clientes e senhas **não** entram aqui; vão em mensagem privada.
Como liberar cada pessoa: [`docs/SENHAS-E-ACESSOS.md`](../SENHAS-E-ACESSOS.md).

| Ambiente | Endereço | Quem entra |
|---|---|---|
| Sistema | https://technecaremeds.voceconecta.com.br | administrador, coordenação, técnicos |
| Portal do cliente | https://portal-technecaremeds.voceconecta.com.br | solicitante do cliente |
| Aplicativo de campo | https://campo-technecaremeds.voceconecta.com.br | técnicos |

## Antes de começar

- **É o ambiente de produção.** Use só registros com `[TESTE]` no nome. Não conclua OS existentes nem edite os planos atuais
  para testar.
- P4 e P7 continuam desligados.
- O que for gravado fica no histórico. Cliente e equipamento de teste não têm botão de excluir, e a OS de teste entra nos
  relatórios gerais. Crie um só de cada.
- Marque **OK** ou **Falhou**. Se falhar, anote a tela, a mensagem e a hora.

## 1. Login administrativo (5 min)

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 1.1 | Entre no sistema com a conta de administrador e a senha de sempre | Entra direto, sem pedir troca | |
| 1.2 | Abra Configurações → Usuários | Cada pessoa aparece com a situação; quem não tem senha mostra **Sem senha** | |
| 1.3 | Menu **⋯** da pessoa → **Definir senha**; informe a sua senha e uma temporária de 12 caracteres ou mais | A linha passa a **Senha temporária** | |
| 1.4 | Repita para as outras pessoas do teste, com uma senha diferente para cada | Idem | |

As temporárias valem 24 horas: defina no dia do teste.

## 2. Preparar os registros de teste (10 min)

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 2.1 | Clientes → **Novo cliente** `[TESTE] Homologação`; na ficha, **Novo setor** | Cliente e setor criados | |
| 2.2 | Na ficha, **Novo equipamento**: uma incubadora e uma bomba de infusão, com `[TESTE]` no nome | Os dois aparecem no setor | |

## 3. Gestão de equipes (5 min)

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 3.1 | Configurações → Equipes → **Nova equipe** `[TESTE] Campo` | Equipe criada | |
| 3.2 | **Incluir pessoa**: um técnico que vai usar o aplicativo | O nome aparece entre os integrantes | |

## 4. Planos com procedimento por equipamento (10 min)

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 4.1 | Planos de manutenção → **Novo plano**: cliente e setor de teste, os dois equipamentos, tipo Preventiva | Um seletor de procedimento para cada equipamento | |
| 4.2 | Escolha só o da incubadora e tente avançar | Não avança e diz quantos faltam | |
| 4.3 | Escolha o de bomba de infusão para a bomba e avance | A revisão mostra um procedimento diferente por equipamento | |
| 4.4 | Periodicidade à escolha, **desmarque** a geração automática, nome `[TESTE] Plano`, **Criar plano** | O plano mostra a data completa do vencimento, por exemplo 23/06/2027 | |
| 4.5 | Na página do plano, confira o Histórico e use **Desligar plano** | O plano fica desligado e não gera OS | |

## 5. OS com horas, no aplicativo de campo (15 min)

Não existe botão "Nova OS": a OS nasce de uma solicitação aceita ou de um plano.

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 5.1 | Solicitações → **Abrir solicitação** para um equipamento de teste → **Assumir triagem** → **Aceitar e gerar OS**, natureza corretiva | A OS é criada | |
| 5.2 | Na ficha da OS, escolha a equipe `[TESTE] Campo` | A equipe aparece na OS | |
| 5.3 | No celular, o técnico entra no campo com a senha temporária | O aplicativo **obriga** a escolher a senha definitiva e só depois abre | |
| 5.4 | Sincronize e abra a OS de teste | A OS está na lista | |
| 5.5 | Passe para **Em execução**. Desligue a internet, escreva o que foi feito e religue | O texto continua lá e a sincronização termina sem erro | |
| 5.6 | Tente concluir sem hora de início e término | Não conclui; pede as horas | |
| 5.7 | Preencha início, término, o que foi feito e o parecer; conclua | A OS vai para **Concluída** | |
| 5.8 | No sistema, passe a OS para **Validada** e depois **Fechada** | A ficha mostra as horas informadas | |

## 6. Portal do cliente (10 min)

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 6.1 | Numa janela anônima, entre no portal com a conta do solicitante e a senha temporária | Obriga a escolher a senha definitiva e só depois abre | |
| 6.2 | Abra Equipamentos e Chamados | Só aparecem dados do cliente daquela pessoa | |
| 6.3 | **Abrir chamado** com o texto `[TESTE] ignorar` | O chamado aparece no portal e em Solicitações, no sistema | |
| 6.4 | No sistema, **Recusar** esse chamado com o motivo "teste" | O portal mostra a nova situação | |
| 6.5 | Minha conta → **Alterar senha** | Troca pedindo a senha atual | |

Não aprove nem recuse orçamentos reais no portal.

## 7. Contratos, SLA e relatórios (10 min)

| # | Faça | Esperado | OK? |
|---|---|---|---|
| 7.1 | Ficha do cliente de teste → **Novo contrato**, sem marcar "Ativar agora" | Fica como rascunho | |
| 7.2 | Abra um contrato real, **só para olhar** | Vigência, renovações e horas técnicas aparecem | |
| 7.3 | Abra a ficha de um equipamento real, só para olhar | O SLA aparece com a origem dele | |
| 7.4 | Relatórios: gere um para o cliente de teste, em PDF e em Excel | Os dois arquivos abrem e trazem a OS do passo 5 | |

## 8. Encerrar o teste

- Desative a equipe `[TESTE] Campo` e confirme que o plano `[TESTE]` está desligado.
- Deixe o contrato de teste em rascunho.
- Em Usuários, ninguém do teste deve continuar com **Senha temporária**.
- Contas que não serão usadas: **Suspender acesso**.

## Resultado

| Bloco | Aprovado / Reprovado | Observação |
|---|---|---|
| 1. Login administrativo | | |
| 2. Registros de teste | | |
| 3. Equipes | | |
| 4. Planos | | |
| 5. Campo e OS com horas | | |
| 6. Portal | | |
| 7. Contratos, SLA e relatórios | | |
