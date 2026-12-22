/**
 * Portal — a própria conta: trocar a senha e sair.
 */
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button, Card, FormularioDeSenha, useToast } from '@aurora/ui';
import { useApiMutation, useApiQuery, useSession, useEncerrarSessao, type ApiError } from '@aurora/app-kit';
import { authChangePassword, authConfig, type AuthConfig, type LoginResult } from '@aurora/contracts';
import { Casca } from '../casca';

export function ContaPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { renewToken } = useSession();
  const encerrarSessao = useEncerrarSessao();
  const [versao, setVersao] = useState(0);
  const { data: config } = useApiQuery(authConfig, undefined, { staleTime: 5 * 60_000 }) as {
    data: AuthConfig | undefined;
  };
  const trocar = useApiMutation(authChangePassword, {
    onSuccess: (dados) => {
      renewToken((dados as LoginResult).token);
      setVersao((v) => v + 1);
      toast.success('Senha alterada', 'As outras sessões desta conta foram encerradas.');
    },
  });
  const erro = trocar.error as ApiError | null;

  return (
    <Casca titulo="Minha conta">
      <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
        {config?.provider === 'password' && (
          <Card>
            <div className="flex flex-col gap-4 p-4">
              <h2 className="text-base font-semibold text-text">Alterar minha senha</h2>
              <FormularioDeSenha
                key={versao}
                rotuloAtual="Senha atual"
                minima={config.senha_minima}
                botao="Alterar senha"
                enviando={trocar.isPending}
                erro={erro ? { campo: erro.field, mensagem: erro.message } : null}
                onEnviar={({ atual, nova }) =>
                  trocar.mutate({ body: { senha_atual: atual, senha_nova: nova } })
                }
              />
            </div>
          </Card>
        )}
        <Button
          variant="secondary"
          className="min-h-12"
          onClick={() => void encerrarSessao().then(() => navigate({ to: '/entrar' }))}
        >
          Sair
        </Button>
      </div>
    </Casca>
  );
}
