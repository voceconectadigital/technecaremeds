/**
 * Aurora — escolher uma senha nova (0093).
 *
 * Um formulário só para os três lugares que o usam — primeiro acesso, troca da
 * própria senha e senha temporária dada pelo administrador — porque a regra é
 * uma só: digitar duas vezes, respeitar o mínimo, e nunca mostrar a senha que
 * existe (ela nem chega à tela).
 *
 * Não fala com o servidor: quem usa decide a rota. A recusa dele volta em `erro`.
 */
import { useState } from 'react';
import { Button } from './button';
import { Field, PasswordInput } from './field';

export interface NovaSenha {
  /** Vazia quando `rotuloAtual` não é pedido. */
  atual: string;
  nova: string;
}

export interface FormularioDeSenhaProps {
  /** Quando presente, pede uma senha que já existe (a própria, ou a temporária). */
  rotuloAtual?: string;
  rotuloNova?: string;
  minima: number;
  botao: string;
  enviando?: boolean;
  erro?: { campo?: string | undefined; mensagem: string } | null | undefined;
  /** Nomes dos campos no corpo da requisição, para o erro cair no lugar certo. */
  campos?: { atual: string; nova: string };
  onEnviar: (valores: NovaSenha) => void;
}

export function FormularioDeSenha({
  rotuloAtual,
  rotuloNova = 'Senha nova',
  minima,
  botao,
  enviando,
  erro,
  campos = { atual: 'senha_atual', nova: 'senha_nova' },
  onEnviar,
}: FormularioDeSenhaProps) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [local, setLocal] = useState<{ campo: string; mensagem: string } | null>(null);

  const em = (campo: string) =>
    local?.campo === campo ? local.mensagem : erro?.campo === campo ? erro.mensagem : null;
  const geral = erro && erro.campo !== campos.atual && erro.campo !== campos.nova ? erro.mensagem : null;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    // O formulário pode estar dentro de outro contexto de envio (diálogo).
    e.stopPropagation();
    setLocal(null);
    if (rotuloAtual && !atual) return setLocal({ campo: campos.atual, mensagem: 'Informe a senha.' });
    if (nova.length < minima) {
      return setLocal({ campo: campos.nova, mensagem: `Use pelo menos ${minima} caracteres.` });
    }
    if (nova !== repetida) {
      return setLocal({ campo: 'repetida', mensagem: 'As duas digitações não são iguais.' });
    }
    onEnviar({ atual, nova });
  }

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={enviar}>
      {geral && (
        <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-sm text-bad-text">
          {geral}
        </p>
      )}
      {rotuloAtual && (
        <Field label={rotuloAtual} required error={em(campos.atual)}>
          <PasswordInput
            autoComplete="current-password"
            value={atual}
            disabled={enviando}
            onChange={(e) => setAtual(e.target.value)}
            className="min-h-12"
          />
        </Field>
      )}
      <Field label={rotuloNova} required error={em(campos.nova)} hint={`Mínimo de ${minima} caracteres.`}>
        <PasswordInput
          autoComplete="new-password"
          value={nova}
          disabled={enviando}
          onChange={(e) => setNova(e.target.value)}
          className="min-h-12"
        />
      </Field>
      <Field label="Repita a senha nova" required error={em('repetida')}>
        <PasswordInput
          autoComplete="new-password"
          value={repetida}
          disabled={enviando}
          onChange={(e) => setRepetida(e.target.value)}
          className="min-h-12"
        />
      </Field>
      <Button type="submit" variant="primary" className="min-h-12" disabled={enviando}>
        {enviando ? 'Salvando…' : botao}
      </Button>
    </form>
  );
}
