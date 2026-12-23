/**
 * Aurora — quem está usando este aparelho agora (EPIC-014).
 *
 * A sessão do `app-kit` guarda só o token opaco e a organização; nenhum dos
 * dois diz QUEM é a pessoa (o token muda a cada entrada da mesma pessoa). O
 * e-mail com que ela entrou é o que a fila precisa para não mandar o trabalho
 * de uma pessoa com a credencial de outra — ver `Identidade` em `fila.ts`. Ele
 * fica só no aparelho, como o token, e é gravado pela tela de entrar.
 *
 * O E-MAIL PODE MUDAR COM A SESSÃO ABERTA (a administração corrige o cadastro).
 * Por isso o aplicativo o confirma com o servidor (`confirmarUsuario`) e guarda,
 * por pessoa, os e-mails que ela já usou neste aparelho: o que foi feito antes
 * da troca continua sendo dela, e a fila não fica presa.
 *
 * Mora num arquivo próprio, e não em `campo.tsx`, porque a tela de entrar
 * precisa dele sem montar a base local.
 */
import type { Identidade } from './fila';

const CHAVE_USUARIO = 'aurora:campo:usuario';
/** O `id` da pessoa no servidor, quando ele já confirmou a sessão atual. */
const CHAVE_PESSOA = 'aurora:campo:pessoa';
/** `id` da pessoa → e-mails que ela já usou neste aparelho. */
const CHAVE_EMAILS = 'aurora:campo:emails';
const CHAVE_ORGANIZACAO = 'aurora:organizacao';

function lerEmails(): Record<string, string[]> {
  try {
    const lido: unknown = JSON.parse(localStorage.getItem(CHAVE_EMAILS) ?? '{}');
    return lido && typeof lido === 'object' ? (lido as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

export function lembrarUsuario(email: string): void {
  try {
    localStorage.setItem(CHAVE_USUARIO, email.trim().toLowerCase());
    // Quem entrou pode ser outra pessoa: só o servidor diz quem é.
    localStorage.removeItem(CHAVE_PESSOA);
  } catch {
    /* sem armazenamento: a conferência compara só a organização */
  }
}

/**
 * O servidor disse quem é a pessoa DESTA sessão e qual é o e-mail dela hoje.
 *
 * O e-mail anterior desta mesma sessão vira um apelido da pessoa. Um e-mail
 * pertence a uma pessoa só: se passou para outra, sai da lista de quem o tinha.
 */
export function confirmarUsuario(pessoa: { id: string; email: string }): void {
  const email = pessoa.email.trim().toLowerCase();
  if (!pessoa.id || !email) return;
  try {
    const anterior = localStorage.getItem(CHAVE_USUARIO);
    const emails = lerEmails();
    const dela = new Set([...(emails[pessoa.id] ?? []), ...(anterior ? [anterior] : []), email]);
    for (const id of Object.keys(emails)) {
      emails[id] = (emails[id] ?? []).filter((e) => e !== email && e !== anterior);
    }
    emails[pessoa.id] = [...dela];
    // Os apelidos ANTES do e-mail novo: interrompido no meio, nada fica sem dono.
    localStorage.setItem(CHAVE_EMAILS, JSON.stringify(emails));
    localStorage.setItem(CHAVE_PESSOA, pessoa.id);
    localStorage.setItem(CHAVE_USUARIO, email);
  } catch {
    /* sem armazenamento: segue com o que a pessoa digitou */
  }
}

/** A identidade da sessão de AGORA. `null` sem organização escolhida. */
export function identidadeAtual(): Identidade | null {
  try {
    const organizacao = localStorage.getItem(CHAVE_ORGANIZACAO);
    if (!organizacao) return null;
    const usuario = localStorage.getItem(CHAVE_USUARIO);
    const pessoa = localStorage.getItem(CHAVE_PESSOA);
    const antigos = pessoa ? (lerEmails()[pessoa] ?? []).filter((e) => e !== usuario) : [];
    return { organizacao, usuario, ...(antigos.length > 0 ? { emailsAnteriores: antigos } : {}) };
  } catch {
    return null;
  }
}
