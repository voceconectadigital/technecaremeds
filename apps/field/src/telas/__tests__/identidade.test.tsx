/** O e-mail exibido e o dono da fila seguem o CADASTRO, não o que foi digitado na entrada. */
import { beforeEach, describe, expect, it } from 'vitest';
import { mesmaIdentidade } from '../../fila';
import { confirmarUsuario, identidadeAtual, lembrarUsuario } from '../../identidade';

const ANTIGO = 'tecnica@antigo.test';
const NOVO = 'tecnica@novo.test';
const P = { id: 'p1', email: NOVO };
const feitoCom = (usuario: string) => ({ organizacao: 'o1', usuario });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('aurora:organizacao', 'o1');
});

describe('troca de e-mail no cadastro', () => {
  it('com a sessão aberta, passa a valer o do servidor e o trabalho anterior segue dela', () => {
    lembrarUsuario(ANTIGO);
    confirmarUsuario(P);
    expect(identidadeAtual()?.usuario).toBe(NOVO);
    expect(mesmaIdentidade(feitoCom(ANTIGO), identidadeAtual())).toBe(true);
    confirmarUsuario(P);
    expect(mesmaIdentidade(feitoCom(ANTIGO), identidadeAtual())).toBe(true);
  });

  it('saindo e entrando com o novo, o trabalho anterior segue dela', () => {
    lembrarUsuario(ANTIGO);
    confirmarUsuario({ id: 'p1', email: ANTIGO });
    lembrarUsuario(NOVO);
    confirmarUsuario(P);
    expect(mesmaIdentidade(feitoCom(ANTIGO), identidadeAtual())).toBe(true);
  });

  it('outra pessoa no mesmo aparelho não herda o trabalho', () => {
    lembrarUsuario(ANTIGO);
    confirmarUsuario(P);
    lembrarUsuario('outro@novo.test');
    for (const usuario of [ANTIGO, NOVO]) {
      expect(mesmaIdentidade(feitoCom(usuario), identidadeAtual())).toBe(false);
    }
    confirmarUsuario({ id: 'p2', email: 'outro@novo.test' });
    for (const usuario of [ANTIGO, NOVO]) {
      expect(mesmaIdentidade(feitoCom(usuario), identidadeAtual())).toBe(false);
    }
  });

  it('e-mail que passou para outra pessoa deixa de ser de quem o tinha', () => {
    lembrarUsuario(ANTIGO);
    confirmarUsuario(P);
    lembrarUsuario(ANTIGO);
    confirmarUsuario({ id: 'p2', email: ANTIGO });
    lembrarUsuario(NOVO);
    confirmarUsuario(P);
    expect(mesmaIdentidade(feitoCom(ANTIGO), identidadeAtual())).toBe(false);
  });

  it('memória local estragada não derruba o aplicativo', () => {
    lembrarUsuario(ANTIGO);
    localStorage.setItem('aurora:campo:emails', '{');
    confirmarUsuario(P);
    expect(identidadeAtual()?.usuario).toBe(NOVO);
  });
});
