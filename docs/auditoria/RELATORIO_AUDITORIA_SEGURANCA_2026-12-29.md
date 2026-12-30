# Auditoria de segurança de 29/12/2026: o que foi corrigido e o que falta

Base: `784765b` (a mesma versão auditada). Branch: `fix/auditoria-seguranca-2026-12-29`.
**Nada foi publicado.** Produção segue como estava.

## 1. Resumo

- A falha crítica (IT-SEC-01) foi confirmada e corrigida.
- Ao conferir a auditoria, apareceram **duas falhas que ela não trazia**, também corrigidas: pessoas restritas a um
  cliente conseguiam importar e criar registros em outro cliente da mesma organização.
- Dos 18 itens, 3 foram corrigidos por inteiro (01, 09 e 14), 4 em parte (05, 13, 15 e 17) e 11 dependem de decisão ou
  de acesso (§4).
- Os testes novos falham no código antigo e passam no novo.

## 2. Corrigido

| Item | O que acontecia | Como ficou |
|---|---|---|
| **IT-SEC-01** (crítico) | A organização A cadastrava o e-mail de alguém, definia a senha e, quando a organização B convidava o mesmo e-mail, A entrava em B | O convite recusa (409) conta que já existe fora da organização. Quem opera várias organizações liga `AURORA_CONTA_ENTRE_ORGANIZACOES` (desligada por padrão) |
| **Novo: importação** | Gestor restrito ao Hospital A listava, lia, processava e criava lotes do Hospital B | Lista filtrada; o resto responde 404 |
| **Novo: criação** | OS, contrato, documento e importação direta aceitavam cliente, equipamento, local ou OS fora do alcance de quem cria | 404, sem gravar |
| **IT-SEC-05** (parte) | 7 dependências com falha conhecida, 1 crítica; o CI não conferia | Restam 2, com exceção datada até 31/03/2027 (§5). O CI passa a reprovar aviso alto ou crítico |
| **IT-SEC-09** | A aplicação podia apagar em 78 tabelas, inclusive `organizations` | Apaga só nas 9 que o código usa (migration `0095`). O histórico de situação de orçamento e documento não se altera mais. A API recusa subir se o login do banco herdar papel privilegiado |
| **IT-SEC-13** (parte) | O backup do Android levava sessão e ordens para a nuvem pessoal do técnico | `allowBackup="false"` |
| **IT-SEC-14** | Actions e imagem do Docker por etiqueta, que pode mudar de conteúdo; rota nova podia nascer sem conferência de escopo | Fixadas por SHA e digest. `openapi:check` falha se uma rota com identificador não tiver escopo nem exceção justificada |
| **IT-SEC-15** (parte) | Quem chamava a API podia assinar a própria ação como rotina automática (`job`, `import`) | Esses valores não são mais aceitos de fora |
| **IT-SEC-17** (parte) | Rota pública de versão tinha campo de commit; API sem HSTS | Campo retirado; HSTS de 1 ano enviado pela API |

O Dependabot foi configurado para **abrir** PRs mensais de atualização; não mescla nada.

## 3. Onde a auditoria estava desatualizada

- **IT-SEC-15:** `checklist_answers` e `attachments` já têm trilha de auditoria (migrations `0047` e `0053`). O erro
  vinha do `AI-HANDOFF.md`, corrigido, assim como a nota de que a CSP não bloqueava.
- **IT-SEC-02:** o histórico completo do Git (416 commits) foi varrido. Não há segredo real; só a senha de demonstração
  já conhecida e senhas de banco de teste.
- **IT-SEC-14:** a `main` está protegida, com `Gate` obrigatório e sem push forçado. Revisão de outra pessoa não é exigida.
- **IT-SEC-17:** em produção, o campo de commit já vinha vazio.

## 4. Falta, e quem resolve

| Item | O que fazer | Quem |
|---|---|---|
| IT-SEC-02 | Decidir se o repositório fica público; ligar varredura de segredos, proteção de push e alertas do Dependabot (hoje desligados); confirmar que a conta de demonstração não existe em produção | Dono do repositório |
| IT-SEC-03 | Criar o segundo administrador e ensaiar a redefinição de senha pelo servidor | Dono do sistema |
| IT-SEC-04 | Limite de requisições no Traefik; hoje só existe por processo, na API | Painel do servidor |
| IT-SEC-06 | Restaurar um backup em **outra** máquina. A restauração no mesmo servidor já foi provada em 05/12 | HostPanel |
| IT-SEC-07 | Definir alertas e prazo de retenção dos logs | HostPanel e dono |
| IT-SEC-08, 18 | Segundo fator, duração da sessão, recuperação por e-mail (exige serviço de e-mail) | Decisão de produto |
| IT-SEC-10, 11 | Prazos de LGPD e confidencialidade de certificados e automações | Cliente |
| IT-SEC-12 | Encerrar o projeto Supabase antigo e trocar a credencial exposta | Dono da conta |
| IT-SEC-13 (resto) | Limpar os dados do aparelho ao sair, sem perder trabalho não enviado | Decisão, depois código |
| IT-SEC-05 (resto) | Migrar o `zod` para a versão 4, em PR próprio | Desenvolvimento |
| IT-SEC-15 (resto) | Cópia externa da trilha com resumo encadeado | Depende do IT-SEC-06 |
| IT-SEC-16 | Impedir que alguém retire uma restrição aplicada a si mesmo. Pequeno, mas a auditoria exige aprovação do cliente | Cliente, depois código |
| IT-SEC-17 (resto) | Avaliar antivírus nos arquivos enviados | Decisão |

## 5. As duas exceções de dependência

- **`zod`** (produção, alta): uma lista grande demais pode esgotar a memória na validação. A correção exige a versão 4,
  que mexe em todos os contratos e merece PR próprio. Até lá o corpo da requisição tem teto (2 MB, até 12 MB em rotas
  específicas), o que reduz o risco, mas não o elimina.
- **`tar`** (só desenvolvimento, alta): vem do `@capacitor/cli`. Não entra na imagem de produção. Sai com o Capacitor 9.

Vencida a data, o CI volta a reprovar.

## 6. Antes de publicar

1. **O convite muda de comportamento:** conta que já existe em outra organização passa a ser recusada. Para saber se
   alguém depende disso hoje:

   ```sql
   SELECT count(*) FROM (SELECT user_id FROM aurora.memberships
                          GROUP BY user_id HAVING count(DISTINCT organization_id) > 1) x;
   ```

   Os vínculos que já existem continuam funcionando.
2. **A API pode recusar subir** se o login do banco herdar mais que `aurora_app`. A documentação diz que não herda;
   confirme (esperado: nenhuma linha):

   ```sql
   SELECT rolname FROM pg_roles
    WHERE rolname IN ('aurora_owner','aurora_migrator','aurora_auth','aurora_identity','aurora_scheduler','aurora_publisher')
      AND pg_has_role('aurora_api_login', oid, 'MEMBER');
   ```

3. **Migration `0095` em janela separada da API**, como a auditoria recomenda. Ela só retira privilégio e funciona com a
   API atual; os comandos para desfazer estão no cabeçalho do arquivo.
4. **O repositório é público:** o PR e este relatório descrevem as falhas. Publique a correção logo depois da mescla.

## 7. Conferências

| Conferência | Resultado |
|---|---|
| Suíte completa (211 arquivos, banco em memória) | 3.108 testes aprovados, nenhuma falha, 42 pulados por exigirem PostgreSQL real |
| Contraprova: testes novos contra o código antigo | 9 falham, como esperado: convite, importação, criação e origem da trilha |
| Typecheck, lint, formatação, contratos da API, marca, especificação e segredos | Aprovados |
| Dependências (`tools/ci/check-audit.mjs`) | Aprovado, com as 2 exceções datadas |

**Não foi rodado aqui**, e o CI do GitHub roda no PR: testes contra PostgreSQL 16 real, testes no navegador e a imagem
Docker, que ganhou um job próprio (`Imagem de produção`): gera a imagem com o digest fixado, aplica as migrations por ela
e sobe API, workers e portão web. Antes, nenhum passo do CI testava a imagem. **Não foi testado:** o aplicativo Android.

A suíte foi executada em blocos porque a máquina estava com pouca memória; dois blocos caíram por isso e passaram ao
serem repetidos.
