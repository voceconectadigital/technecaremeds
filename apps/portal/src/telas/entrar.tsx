/**
 * Aurora — entrada do portal.
 *
 * A DIFERENÇA PARA A TELA INTERNA É O QUE VEM DEPOIS.
 *
 * Na aplicação interna, entrar leva à escolha de organização: quem atende duas
 * empresas precisa dizer em qual está. No portal não existe essa escolha — um
 * usuário de portal pertence a UM cliente, e apresentar um seletor de
 * organização seria oferecer uma pergunta cuja resposta o servidor já sabe, e
 * cuja alternativa errada ele recusaria.
 *
 * Por isso a organização é resolvida na primeira consulta, e não escolhida
 * aqui.
 *
 * O PROVEDOR VEM DO SERVIDOR (`/auth/config`), como na tela interna.
 *
 * A primeira versão só conhecia o provedor de desenvolvimento e mostrava o
 * aviso dele SEMPRE — inclusive em produção, onde a API recusa esse modo e a
 * entrada sem senha nem funcionava. Agora: com `password` (ou sem resposta),
 * pede senha e não fala em desenvolvimento; só com `local` entra sem senha e
 * avisa. A recusa do modo local fora de desenvolvimento continua no boot da
 * API, e não na confiança desta tela.
 */
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button, Card, Field, Input, Logo, PasswordInput, FormularioDeSenha } from '@aurora/ui';
import { useApiMutation, useApiQuery, useSession, MARCA, type ApiError } from '@aurora/app-kit';
import { authConfig, authFirstAccess, authLogin, type AuthConfig, type LoginResult } from '@aurora/contracts';

export function EntrarPage() {
  const { signIn } = useSession();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [erroSenha, setErroSenha] = useState<string | null>(null);

  const { data: config, isPending: carregandoConfig } = useApiQuery(authConfig, undefined, {
    staleTime: 5 * 60_000,
    retry: false,
  }) as { data: AuthConfig | undefined; isPending: boolean };
  // Sem resposta do servidor, a tela assume o modo seguro: pede senha.
  const provedor = config?.provider ?? 'password';
  const pedeSenha = provedor !== 'local';

  // Senha temporária: o servidor não abre sessão; pede a definitiva aqui mesmo.
  const [temporaria, setTemporaria] = useState(false);
  const primeiroAcesso = useApiMutation(authFirstAccess, {
    onSuccess: (dados) => {
      signIn((dados as LoginResult).token);
      void navigate({ to: '/' });
    },
  });
  const erroDoPrimeiroAcesso = primeiroAcesso.error as ApiError | null;

  const login = useApiMutation(authLogin, {
    onSuccess: (dados) => {
      signIn((dados as LoginResult).token);
      // Direto para o início: um usuário de portal pertence a um cliente.
      void navigate({ to: '/' });
    },
    // A mensagem do servidor é a mesma para e-mail e senha errados, de propósito.
    onError: (e: ApiError) => {
      if (e.problem.code === 'password_change_required') return setTemporaria(true);
      setErro(e.message || 'Não foi possível entrar. Tente de novo.');
    },
  });
  const entrando = login.isPending;

  function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setErroSenha(null);
    const limpo = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(limpo)) {
      setErro('Informe um endereço de e-mail válido.');
      return;
    }
    if (!pedeSenha) {
      // Provedor de desenvolvimento: o token É o e-mail.
      signIn(`local:${limpo}:${limpo}`);
      void navigate({ to: '/' });
      return;
    }
    if (senha.length === 0) {
      setErroSenha('Informe a sua senha.');
      return;
    }
    login.mutate({ body: { email: limpo, senha } });
  }

  if (temporaria) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg p-4">
        <Card className="w-full max-w-sm">
          <div className="flex flex-col gap-5 p-6">
            <header className="text-center">
              <h1 className="text-xl font-semibold text-text">Escolha sua senha</h1>
              <p className="text-sm text-muted">
                A senha que você usou é temporária. Defina a sua para entrar.
              </p>
            </header>
            <FormularioDeSenha
              minima={config?.senha_minima ?? 12}
              botao="Salvar e entrar"
              enviando={primeiroAcesso.isPending}
              erro={
                erroDoPrimeiroAcesso
                  ? { campo: erroDoPrimeiroAcesso.field, mensagem: erroDoPrimeiroAcesso.message }
                  : null
              }
              onEnviar={({ nova }) =>
                primeiroAcesso.mutate({
                  body: { email: email.trim().toLowerCase(), senha_atual: senha, senha_nova: nova },
                })
              }
            />
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg p-4">
      <Card className="w-full max-w-sm">
        {/*
          `noValidate`: a validação nossa é a que roda. A do navegador aparece
          numa bolha no idioma do sistema, sem relação com o campo e invisível
          para leitor de tela.
        */}
        <form noValidate className="flex flex-col gap-5 p-6" onSubmit={entrar}>
          <header className="flex flex-col items-center gap-2 text-center">
            <Logo
              src={MARCA.logoHorizontal}
              srcEscuro={MARCA.logoHorizontalEscuro}
              nome={MARCA.produto}
              largura={168}
              className="mx-auto mb-2"
            />
            <h1 className="text-xl font-semibold text-text">Portal do cliente</h1>
            <p className="text-sm text-muted">Acompanhe seus chamados e abra novos, de onde estiver.</p>
          </header>

          <Field label="Seu e-mail" required error={erro}>
            <Input
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              disabled={entrando}
              onChange={(e) => {
                setEmail(e.target.value);
                setErro(null);
              }}
              placeholder="voce@suaempresa.com.br"
              autoFocus
              // `min-h-12`: o campo é tocado com o polegar, em pé.
              className="min-h-12"
            />
          </Field>

          {pedeSenha && (
            <Field label="Senha" required error={erroSenha}>
              <PasswordInput
                name="senha"
                autoComplete="current-password"
                value={senha}
                disabled={entrando}
                onChange={(e) => {
                  setSenha(e.target.value);
                  setErro(null);
                  setErroSenha(null);
                }}
                className="min-h-12"
              />
            </Field>
          )}

          <Button
            type="submit"
            variant="primary"
            className="min-h-12 w-full"
            disabled={entrando || carregandoConfig}
          >
            {entrando ? 'Entrando…' : 'Entrar'}
          </Button>

          {provedor === 'local' ? (
            <p className="text-center text-xs text-subtle">
              Ambiente de desenvolvimento: qualquer e-mail cadastrado entra sem senha. A API recusa este modo
              fora de desenvolvimento.
            </p>
          ) : (
            <p className="text-center text-xs text-subtle">
              Esqueceu a senha? Peça uma senha temporária a quem administra o seu acesso.
            </p>
          )}
        </form>
      </Card>
    </div>
  );
}
