/**
 * Aurora — entrada (SPEC v0.2 §36).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A TELA PERGUNTA AO SERVIDOR COMO SE ENTRA, EM VEZ DE SUPOR
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `GET /v1/auth/config` diz qual provedor de identidade aquele processo usa. A
 * tela desenha o formulário conforme a resposta:
 *
 *   password → e-mail e senha, que é o login de verdade;
 *   local    → só e-mail, sem senha, com o aviso de que é desenvolvimento.
 *
 * Por que não fixar o formulário de senha e pronto: contra um servidor com
 * provedor local, um campo de senha pareceria conferir algo que ninguém confere
 * — uma tela que parece de produção e não é ensina a confiar nela. E o contrário
 * também: esconder a senha quando o servidor a exige deixaria a pessoa sem como
 * entrar.
 *
 * O provedor NÃO é segredo e não é autorização: é a diferença entre uma tela que
 * funciona e uma que mente.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * O ERRO DE CREDENCIAL NÃO DIZ QUAL DOS DOIS ESTAVA ERRADO
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A mensagem vem do servidor e é a mesma para e-mail inexistente e senha errada.
 * A tela a repete como veio: "não encontramos este e-mail" transformaria o
 * formulário num oráculo de cadastro, e a gentileza aparente custaria a lista de
 * quem tem conta aqui.
 */
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button, Field, Input, PasswordInput, FormularioDeSenha } from '@aurora/ui';
import { useSession, useApiQuery, useApiMutation, MARCA, ApiError } from '@aurora/app-kit';
import { authConfig, authFirstAccess, authLogin, type AuthConfig, type LoginResult } from '@aurora/contracts';
import { MolduraDeEntrada } from './entrar-vitrine';

export function EntrarPage() {
  const { signIn } = useSession();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [erroSenha, setErroSenha] = useState<string | null>(null);

  /*
   * `retry: false` e `staleTime` alto: a configuração de um servidor não muda
   * durante uma sessão de login, e uma tentativa repetida contra uma API fora do
   * ar só atrasa a mensagem de que ela está fora do ar.
   */
  const { data: config, isPending: carregandoConfig } = useApiQuery(authConfig, undefined, {
    staleTime: 5 * 60_000,
    retry: false,
  }) as { data: AuthConfig | undefined; isPending: boolean };

  // Senha temporária: o servidor não abre sessão; pede a definitiva aqui mesmo.
  const [temporaria, setTemporaria] = useState(false);
  const primeiroAcesso = useApiMutation(authFirstAccess, {
    onSuccess: (dados) => {
      signIn((dados as LoginResult).token);
      void navigate({ to: '/organizacoes' });
    },
  });
  const erroDoPrimeiroAcesso = primeiroAcesso.error as ApiError | null;

  const login = useApiMutation(authLogin, {
    onSuccess: (dados) => {
      signIn((dados as LoginResult).token);
      /*
       * Sempre para a escolha de organização: quem tem uma só é levado adiante
       * por lá, e quem tem duas escolhe. Adivinhar aqui daria a tela errada para
       * metade das pessoas.
       */
      void navigate({ to: '/organizacoes' });
    },
    onError: (e: ApiError) => {
      /*
       * A mensagem do servidor é a que aparece. Ela já foi escrita para ser lida
       * por gente — inclusive a do bloqueio por tentativas, que é a única que
       * fala diferente, porque a pessoa certa precisa saber por que a senha
       * certa não entra.
       */
      if (e.problem.code === 'password_change_required') return setTemporaria(true);
      setErro(e.message || 'Não foi possível entrar. Tente de novo.');
    },
  });

  const provedor = config?.provider ?? 'password';
  const pedeSenha = provedor !== 'local';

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
      // Provedor de desenvolvimento: o token É o e-mail, e não há o que conferir.
      signIn(`local:${limpo}:${limpo}`);
      void navigate({ to: '/organizacoes' });
      return;
    }

    if (senha.length === 0) {
      setErroSenha('Informe a sua senha.');
      return;
    }

    login.mutate({ body: { email: limpo, senha } });
  }

  const entrando = login.isPending;

  if (temporaria) {
    return (
      <MolduraDeEntrada>
        <div className="flex flex-col gap-5">
          <header className="mb-2">
            <h1 className="text-2xl font-bold tracking-display text-text">Escolha sua senha</h1>
            <p className="mt-1.5 text-base text-muted">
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
      </MolduraDeEntrada>
    );
  }

  return (
    /*
     * Painel de marca + formulário (ver `MolduraDeEntrada`). O formulário não
     * mora num cartão de vidro: sobre o fundo limpo, ele é o único objeto da
     * metade direita, e é isso que o faz parecer produto e não template.
     */
    <MolduraDeEntrada>
      {/*
       * `noValidate`: a validação NOSSA é a que roda.
       *
       * Sem isto, o navegador recusa o envio antes de o React ver o clique e
       * mostra a bolha dele — no idioma do sistema operacional, sem relação
       * com o campo, e invisível para leitor de tela. A nossa mensagem fica
       * no campo, é anunciada, e está em português.
       */}
      <form onSubmit={entrar} noValidate className="flex flex-col gap-5">
        <header className="mb-2">
          <h1 className="text-2xl font-bold tracking-display text-text">Entrar</h1>
          <p className="mt-1.5 text-base text-muted">{MARCA.descricao}</p>
        </header>

        {/*
         * O ERRO FICA ACIMA DOS CAMPOS E É ANUNCIADO.
         *
         * `role="alert"` faz o leitor de tela ler a recusa no instante em que
         * ela chega. Sem isso, quem não vê a tela aperta "Entrar" e não recebe
         * notícia nenhuma — o formulário simplesmente continua ali.
         */}
        {erro && (
          <p
            role="alert"
            className="rounded-control border border-bad/30 bg-bad-soft px-3 py-2.5 text-sm font-medium text-bad-text"
            data-testid="erro-de-entrada"
          >
            {erro}
          </p>
        )}

        <Field label="E-mail" required hint="O mesmo endereço com que você foi convidado.">
          <Input
            type="email"
            name="email"
            autoComplete="username"
            autoFocus
            value={email}
            disabled={entrando}
            onChange={(e) => {
              setEmail(e.target.value);
              setErro(null);
            }}
            placeholder="voce@empresa.com.br"
          />
        </Field>

        {pedeSenha && (
          <Field label="Senha" error={erroSenha} required>
            <PasswordInput
              name="senha"
              /*
               * `current-password`: é o que faz o gerenciador de senhas do
               * navegador oferecer a senha guardada em vez de propor uma nova.
               * Com `new-password`, todo login viraria uma oferta de troca.
               */
              autoComplete="current-password"
              value={senha}
              disabled={entrando}
              onChange={(e) => {
                setSenha(e.target.value);
                setErro(null);
                setErroSenha(null);
              }}
            />
          </Field>
        )}

        <Button type="submit" variant="primary" size="lg" fullWidth disabled={entrando || carregandoConfig}>
          {entrando ? 'Entrando…' : 'Entrar'}
        </Button>

        {/*
         * O aviso aparece SOMENTE quando o servidor está de fato no provedor
         * de desenvolvimento. Deixá-lo fixo faria a homologação exibir um
         * aviso falso, e aviso falso treina a pessoa a ignorar os verdadeiros.
         */}
        {provedor === 'local' && (
          <p className="rounded-control bg-warn-soft px-3 py-2 text-xs text-warn-text">
            Ambiente de desenvolvimento: a entrada não pede senha e aceita qualquer e-mail com vínculo. A API
            recusa este provedor em homologação e em produção.
          </p>
        )}

        {pedeSenha && (
          <p className="border-t border-border-subtle pt-4 text-xs text-subtle">
            Esqueceu a senha? Peça uma senha temporária ao administrador — a recuperação por e-mail ainda não
            está disponível.
          </p>
        )}
      </form>
    </MolduraDeEntrada>
  );
}
