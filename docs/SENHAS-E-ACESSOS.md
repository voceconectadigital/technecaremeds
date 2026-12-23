# Senhas e acessos

Vale onde a API roda com `AURORA_AUTH_PROVIDER=password` (produção). Desde a migration `0093`.

## Liberar um técnico, um coordenador ou um usuário do portal

Feito pelo administrador, no sistema, sem desenvolvedor:

1. **Configurações → Usuários.** A lista mostra **Sem senha** em quem ainda não consegue entrar.
2. No menu da pessoa (**⋯**), escolha **Definir senha** (ou **Redefinir senha**).
3. Digite a **sua** senha, para confirmar, e uma **senha temporária** de 12 caracteres ou mais. Use uma diferente para
   cada pessoa.
4. Entregue a senha temporária por um canal seguro (pessoalmente ou por telefone), junto com o endereço certo:
   - equipe: sistema ou aplicativo de campo;
   - cliente: portal.
5. **A senha temporária vale 24 horas.** No primeiro acesso a pessoa é obrigada a escolher a própria senha; a temporária
   não abre sessão nenhuma. Passado o prazo, a lista mostra **Senha vencida**: repita os passos 2 a 4.

Trocar a própria senha: sistema, **Meu perfil**; portal, **Minha conta**; campo, tela de perfil. Exige a senha atual.

Redefinir ou trocar encerra as sessões anteriores. Nada disso muda papel, permissões, cliente, setor ou situação.

## Criar um segundo administrador

"Adicionar usuário" só oferece Operador, Solicitante e Gestor. O papel de administrador é dado depois:

1. Configurações → Usuários → **Adicionar usuário**, com o e-mail da própria pessoa.
2. Menu **⋯** → **Ver acesso e permissões** → **Papéis**: marque **Administrador** e use **Salvar papéis**.
3. Menu **⋯** → **Definir senha**, como acima.

O segundo administrador mantém a operação andando se o titular ficar sem acesso, mas **não redefine a senha do titular**.

## O que o sistema recusa

| Caso | Por quê | Saída |
| --- | --- | --- |
| Senha do titular da organização | só o próprio titular troca | Meu perfil; esquecida, comando abaixo |
| A própria conta pela tela de usuários | exige a senha atual | Meu perfil |
| Pessoa com permissão ou escopo maior que o seu | seria ganhar o acesso dela | outro administrador, com mais alcance |
| Pessoa com vínculo em outra organização | a conta é uma só; daria acesso à outra | ela mesma troca; esquecida, comando abaixo |
| Pessoa suspensa ou bloqueada | primeiro reativar | Reativar acesso |

## Comando administrativo (quem tem acesso ao servidor)

```bash
npm run admin:criar -- --redefinir-senha   # SÓ a senha de uma conta existente
npm run admin:criar                        # cria conta administrativa NOVA; recusa e-mail que já existe
```

O comando exige uma conexão de banco com privilégio para gravar credenciais (a da API não serve). O uso em produção
ainda não foi ensaiado: ensaie antes de precisar.

## Limites conhecidos

- **Não há recuperação por e-mail** (abaixo). Se o único administrador esquecer a senha, só o comando resolve: crie um
  segundo administrador (acima). A senha do titular, esquecida, só volta pelo comando.
- O e-mail não é verificado. Quem cria uma conta escolhe o endereço e a senha temporária; confira o endereço.
- **A senha acompanha a conta.** Se a organização A cria uma conta com o e-mail de alguém e define a senha, e depois
  a organização B adiciona o mesmo e-mail, quem conhece a senha também entra em B. A redefinição pela tela passa a ser
  recusada (dois vínculos), mas a senha já definida continua. Fecha com verificação de e-mail, que depende do envio.
  Hoje há uma só organização.
- A definitiva não vence por tempo.
- Sem MFA.

## Futuro: recuperação automática por link (não implementada)

Depende de um serviço de e-mail transacional, que é contratação e não está autorizada. Quando houver:

1. domínio de envio com SPF, DKIM e DMARC, e e-mails reais nas contas (os de demonstração `.invalid` e o domínio do
   administrador de demonstração não recebem nada);
2. tabela de tokens de uso único, só o resumo guardado, validade curta (30 min), ligada ao usuário;
3. `POST /auth/password/forgot` com resposta idêntica exista ou não a conta, e limite por origem e por conta;
4. `POST /auth/password/reset` que consome o token, grava a senha e encerra as sessões;
5. envio pelo worker, sem a senha e sem o token em log.
