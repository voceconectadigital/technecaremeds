/**
 * Aurora — descer o dia e subir o trabalho (SPEC v0.2 §20 · EPIC-014).
 *
 * DUAS DIREÇÕES, E A ORDEM ENTRE ELAS IMPORTA.
 *
 * Subir primeiro, descer depois. Se o pacote descesse antes, ele sobrescreveria
 * a base local com o estado do servidor — que ainda não sabe do trabalho que
 * está na fila. O técnico veria a OS voltar para "em execução" depois de ter
 * concluído, e concluiria de novo.
 *
 * A REDE NÃO É PERGUNTADA, É TENTADA.
 *
 * `navigator.onLine` mente nos dois sentidos: diz `true` num wi-fi de hospital
 * que não roteia nada, e `false` em algumas VPNs. Usá-lo para decidir se vale a
 * pena tentar produziria um aparelho que não sincroniza estando conectado. Aqui
 * ele serve só para a TELA dizer o que provavelmente está acontecendo.
 */
import type { ArmazenamentoOffline } from './armazenamento';
import {
  MENSAGEM_SESSAO_EXPIRADA,
  mesmaIdentidade,
  type FilaDeSaida,
  type Identidade,
  type PendenciaDeAtencao,
} from './fila';

/** Código da pendência que guarda o rascunho de uma OS que saiu do aparelho. */
export const RASCUNHO_DE_OS_REVOGADA = 'rascunho_de_os_revogada';

/**
 * Os rascunhos de TEXTO de uma OS (ver `telas/ordem.tsx`), com o nome que a
 * pessoa reconhece. Checklist e respostas não entram: cada resposta já é
 * comando na fila no instante do toque.
 */
const RASCUNHOS_DA_OS: [sufixo: string, rotulo: string][] = [
  ['diagnostico', 'Diagnóstico'],
  ['parecer', 'Parecer técnico'],
  ['resolucao', 'O que foi feito'],
  ['hora-inicio', 'Início'],
  ['hora-fim', 'Fim'],
  ['assina-nome', 'Quem assinou'],
  ['assina-doc', 'Documento de quem assinou'],
];

/**
 * A credencial venceu ao pedir o dia (401). Lançada por quem baixa o pacote,
 * para esta camada não confundir "entre de novo" com "sem rede" nem com
 * "o servidor caiu" — as três pedem coisas diferentes de quem está em campo.
 */
export class ErroDeSessaoExpirada extends Error {
  constructor() {
    super(MENSAGEM_SESSAO_EXPIRADA);
    this.name = 'ErroDeSessaoExpirada';
  }
}

/** O que o servidor devolve em `/field/sync`. Só o que esta camada usa. */
export interface PacoteDoDia {
  synced_at: string;
  incremental: boolean;
  work_orders: { id: string }[];
  assets: { id: string }[];
  locations: { id: string }[];
  checklist_templates: { id: string }[];
  catalogs: { id: string }[];
  statuses: { id: string }[];
  transitions: { from_key: string; to_key: string }[];
  wait_reasons: { id: string }[];
  stock: { item_id: string; warehouse_id: string }[];
  /**
   * O cronômetro aberto desta pessoa (PF-65). Opcional: um servidor anterior
   * não manda, e aí a coleção local não é tocada.
   */
  open_timers?: { id: string; work_order_id: string; started_at: string }[];
  /**
   * Todas as OS vigentes da pessoa, mesmo no incremental (PF-14). Opcional: um
   * servidor anterior não manda, e aí nada é apagado — como antes.
   */
  work_order_ids?: string[];
  counts: Record<string, number>;
}

export interface ResultadoDaSincronizacao {
  enviados: number;
  recusados: number;
  baixados: Record<string, number>;
  em: string;
  /** O que impediu, quando impediu. A tela mostra isto, e não "erro". */
  falha: string | null;
  /**
   * A falha foi de REDE, e não do servidor.
   *
   * A distinção decide o que a tela diz. "Sem rede" é uma situação normal
   * deste aplicativo e a pessoa sabe o que fazer com ela — sair do subsolo.
   * "O servidor respondeu 500" é outra coisa inteiramente, e chamá-la de falta
   * de rede mandaria o técnico procurar sinal por uma hora.
   *
   * E é esta a fonte de verdade do indicador, e não `navigator.onLine`: aquele
   * mente nos dois sentidos — diz `true` num wi-fi de hospital que não roteia
   * nada. O aplicativo sabe que está sem rede porque TENTOU.
   */
  semRede: boolean;
  /**
   * O servidor respondeu 401: a sessão venceu. A fila fica INTACTA e parada, e
   * a tela pede para entrar de novo — em vez de mandar o dia para a atenção.
   */
  sessaoExpirada: boolean;
}

/**
 * O que a tela mostra no lugar do texto cru do erro.
 *
 * "Failed to fetch" é a mensagem do navegador para "não houve resposta", em
 * inglês, e ela aparecia literalmente na tela da sincronização e embaixo de
 * cada comando esperando. Para quem está no subsolo, a informação útil é outra:
 * o trabalho está guardado e vai sozinho. O texto original continua no comando
 * (é o que diagnostica); só a TELA traduz.
 */
export function mensagemParaATela(falha: string | null | undefined): string | null {
  if (!falha) return null;
  if (ehFalhaDeRede(new Error(falha))) {
    return 'Sem conexão com o servidor. O trabalho fica guardado no aparelho e é enviado quando a rede voltar.';
  }
  const status = /o servidor respondeu (\d{3})/.exec(falha)?.[1];
  if (status) {
    return `O servidor não conseguiu atender agora (código ${status}). O aparelho tenta de novo sozinho.`;
  }
  return falha;
}

/**
 * O `fetch` falhando por rede lança `TypeError`, e não devolve status.
 *
 * A checagem também olha o texto porque o navegador varia a mensagem, e porque
 * um erro nosso lançado no meio do caminho não pode ser confundido com falta de
 * sinal.
 */
function ehFalhaDeRede(e: unknown): boolean {
  if (e instanceof TypeError) return true;
  const texto = e instanceof Error ? e.message : String(e);
  return /failed to fetch|networkerror|network request failed|load failed|err_internet/i.test(texto);
}

/**
 * As coleções do pacote e a chave de cada registro.
 *
 * `transitions` e `stock` não têm identificador próprio: a chave é composta.
 * Sem isto, cada sincronização sobrescreveria a mesma linha e o aparelho
 * ficaria com uma transição só — e uma tela offline sem grafo oferece todos os
 * botões, o que é a origem de metade dos conflitos de um dia.
 */
const DESTINOS: {
  campo: keyof PacoteDoDia;
  colecao: string;
  chave: (r: Record<string, unknown>) => string;
  /**
   * Vem INTEIRO em toda descida, inclusive na incremental — e por isso
   * substitui. É o caso do cronômetro aberto: parado na web, ele precisa sumir
   * do aparelho, e o corte incremental nunca traria a ausência dele.
   */
  sempreInteiro?: boolean;
}[] = [
  { campo: 'work_orders', colecao: 'ordens', chave: (r) => String(r.id) },
  { campo: 'assets', colecao: 'ativos', chave: (r) => String(r.id) },
  { campo: 'locations', colecao: 'locais', chave: (r) => String(r.id) },
  { campo: 'checklist_templates', colecao: 'checklists', chave: (r) => String(r.id) },
  { campo: 'catalogs', colecao: 'catalogos', chave: (r) => String(r.id) },
  { campo: 'statuses', colecao: 'situacoes', chave: (r) => String(r.id) },
  {
    campo: 'transitions',
    colecao: 'transicoes',
    chave: (r) => `${String(r.from_key)}->${String(r.to_key)}`,
  },
  { campo: 'wait_reasons', colecao: 'motivos', chave: (r) => String(r.id) },
  {
    campo: 'stock',
    colecao: 'estoque',
    chave: (r) => `${String(r.item_id)}@${String(r.warehouse_id)}`,
  },
  { campo: 'open_timers', colecao: 'cronometros', chave: (r) => String(r.id), sempreInteiro: true },
];

/**
 * A lista de OS vigentes, ou `null` quando ela não merece confiança.
 *
 * Apagar é a única coisa irreversível da descida, então a lista precisa ser
 * de texto (um `null` no meio viraria "null" e apagaria tudo) e conter toda
 * OS que veio neste mesmo pacote — se uma OS recebida agora não está nela, a
 * lista está incompleta ou é de outra consulta, e nada é apagado. Servidor
 * anterior, sem o campo, também devolve `null`.
 */
function listaDeVigentes(pacote: PacoteDoDia): Set<string> | null {
  const lista: unknown = pacote.work_order_ids;
  if (!Array.isArray(lista)) return null;
  if (!lista.every((id) => typeof id === 'string' && id.length > 0)) return null;
  const vigentes = new Set(lista as string[]);
  const recebidas = Array.isArray(pacote.work_orders) ? pacote.work_orders : [];
  if (!recebidas.every((o) => vigentes.has(String(o?.id)))) return null;
  return vigentes;
}

export interface DependenciasDaSincronizacao {
  baixarPacote(desde: string | null): Promise<PacoteDoDia>;
  agora(): Date;
  /** A identidade da sessão atual. Ver `conferirIdentidade`. */
  identidade?(): Identidade | null;
}

export class Sincronizacao {
  constructor(
    private readonly base: ArmazenamentoOffline,
    private readonly fila: FilaDeSaida,
    private readonly deps: DependenciasDaSincronizacao
  ) {}

  /** O instante do último pacote que chegou INTEIRO. */
  async ultimaMarca(): Promise<string | null> {
    const meta = this.base.colecao<{ valor: string }>('meta');
    return (await meta.ler('synced_at'))?.valor ?? null;
  }

  /**
   * O DIA BAIXADO É DE UMA SESSÃO, e não do aparelho.
   *
   * O servidor filtra o pacote por quem pediu (as OS atribuídas a ela, na
   * organização escolhida), mas a marca `synced_at` era uma só por aparelho.
   * Trocar de pessoa ou de organização fazia a próxima sincronização ser
   * INCREMENTAL a partir da marca do outro: o novo dono via as OS de quem saiu
   * e não recebia as dele que não mudaram desde então.
   *
   * Quando a identidade muda, o que foi BAIXADO é limpo e a marca some — a
   * próxima descida é completa. A fila, a atenção, os anexos e os rascunhos NÃO
   * são tocados: são trabalho de alguém, e a fila sabe de quem (ver
   * `Identidade` em `fila.ts`).
   *
   * Marca sem identidade gravada (aparelho que veio da versão anterior) é
   * adotada pela sessão atual, sem limpar — é o que a versão anterior faria.
   */
  private async conferirIdentidade(atual: Identidade): Promise<void> {
    const meta = this.base.colecao<Identidade>('meta');
    const anterior = await meta.ler('identidade');
    if (anterior && mesmaIdentidade(anterior, atual)) {
      // Completa o que a sessão antiga não sabia (o e-mail), sem limpar nada.
      if (!anterior.usuario && atual.usuario) await meta.gravar('identidade', atual);
      return;
    }
    if (anterior) {
      for (const d of DESTINOS) await this.base.colecao(d.colecao).limpar();
      await this.base.colecao('meta').apagar('synced_at');
    }
    await meta.gravar('identidade', atual);
  }

  /**
   * O RASCUNHO DA OS QUE SAIU NÃO FICA ÓRFÃO.
   *
   * Sem a OS no aparelho, a tela dela não abre — e o texto que a pessoa
   * digitou sem concluir ficava guardado onde ninguém o vê. Ele vai para a
   * Atenção, inteiro, com o motivo; de lá a pessoa copia e fecha, ou apaga
   * com a confirmação de sempre. Gravado ANTES de o rascunho sair: se o
   * processo morrer no meio, o pior caso é o texto em dois lugares.
   */
  private async guardarRascunhosNaAtencao(id: string, numero: unknown, em: string): Promise<void> {
    const rascunhos = this.base.colecao<{ valor?: unknown }>('rascunhos');
    const texto: Record<string, string> = {};
    const chaves: string[] = [];
    for (const [sufixo, rotulo] of RASCUNHOS_DA_OS) {
      const chave = `os:${id}:${sufixo}`;
      const r = await rascunhos.ler(chave);
      if (r === undefined) continue;
      chaves.push(chave);
      if (typeof r.valor === 'string' && r.valor.trim() !== '') texto[rotulo] = r.valor;
    }
    if (Object.keys(texto).length > 0) {
      const pendencia: PendenciaDeAtencao = {
        id: `rascunho:${id}`,
        agregado: `work_order:${id}`,
        rotulo: `Rascunho da OS ${typeof numero === 'string' && numero ? numero : 'que saiu do aparelho'}`,
        caminho: '',
        corpo: texto,
        codigo: RASCUNHO_DE_OS_REVOGADA,
        mensagem:
          'Esta OS não está mais com você (mudou de responsável, de equipe ou de setor, ou foi encerrada). ' +
          'O que você tinha escrito e não concluiu está abaixo: copie se ainda precisar.',
        recusadoEm: em,
      };
      await this.base.colecao<PendenciaDeAtencao>('atencao').gravar(pendencia.id, pendencia);
    }
    for (const chave of chaves) await rascunhos.apagar(chave);
  }

  async rodar(): Promise<ResultadoDaSincronizacao> {
    const em = this.deps.agora().toISOString();

    const identidade = this.deps.identidade?.() ?? null;
    if (identidade) await this.conferirIdentidade(identidade);

    // SUBIR PRIMEIRO. Ver a nota do cabeçalho.
    const { enviados, recusados, sessaoExpirada } = await this.fila.escoar();

    const expirou = (): ResultadoDaSincronizacao => ({
      enviados,
      recusados,
      baixados: {},
      em,
      falha: MENSAGEM_SESSAO_EXPIRADA,
      semRede: false,
      sessaoExpirada: true,
    });
    // Com a credencial vencida, pedir o dia só traria outro 401.
    if (sessaoExpirada) return expirou();

    let pacote: PacoteDoDia;
    try {
      pacote = await this.deps.baixarPacote(await this.ultimaMarca());
    } catch (e) {
      if (e instanceof ErroDeSessaoExpirada) return expirou();
      /*
       * O QUE SUBIU, SUBIU. Falhar ao descer não desfaz o que foi enviado — e
       * o número precisa aparecer na tela, ou o técnico veria "falhou" depois
       * de a fila ter esvaziado, e sincronizaria de novo por desconfiança.
       */
      return {
        enviados,
        recusados,
        baixados: {},
        em,
        falha: e instanceof Error ? e.message : 'não foi possível baixar o dia',
        semRede: ehFalhaDeRede(e),
        sessaoExpirada: false,
      };
    }

    const baixados: Record<string, number> = {};
    for (const d of DESTINOS) {
      // Campo que o servidor não mandou não apaga o que o aparelho sabe.
      if (d.sempreInteiro && pacote[d.campo] === undefined) continue;
      const linhas = (pacote[d.campo] ?? []) as unknown as Record<string, unknown>[];
      const colecao = this.base.colecao<Record<string, unknown>>(d.colecao);

      /*
       * O PACOTE COMPLETO SUBSTITUI; O INCREMENTAL SOBREPÕE.
       *
       * Limpar sempre apagaria, na sincronização incremental, tudo que não
       * mudou — que é quase tudo. O técnico ficaria com uma OS na tela porque
       * foi a única alterada desde a manhã.
       */
      if (!pacote.incremental || d.sempreInteiro) await colecao.limpar();
      for (const linha of linhas) await colecao.gravar(d.chave(linha), linha);
      baixados[d.colecao] = linhas.length;
    }

    /*
     * A OS QUE DEIXOU DE SER DESTA PESSOA SAI DO APARELHO.
     *
     * O incremental só traz o que mudou e continua no escopo. Trocar a equipe
     * da OS, tirar a pessoa da equipe, reatribuir ou cancelar não trazia nada,
     * e a OS ficava na tela para sempre, com cada ação voltando 403. A lista
     * de vigentes vem inteira; o que não está nela é apagado. A fila, os
     * rascunhos e a atenção não são tocados: trabalho já feito sobe e, se for
     * recusado, aparece na atenção com o motivo.
     *
     * Só com lista VÁLIDA E COERENTE — ver `listaDeVigentes`. Na dúvida, não
     * apaga: o pior caso é uma OS a mais na tela até a próxima descida.
     */
    const vigentes = pacote.incremental ? listaDeVigentes(pacote) : null;
    if (vigentes) {
      const ordens = this.base.colecao<{ id?: unknown; number?: unknown }>('ordens');
      for (const o of await ordens.todos()) {
        const id = String(o.id);
        if (vigentes.has(id)) continue;
        await this.guardarRascunhosNaAtencao(id, o.number, em);
        await ordens.apagar(id);
      }
    }

    /*
     * A MARCA É GRAVADA POR ÚLTIMO, e só se tudo acima passou.
     *
     * Gravá-la antes faria uma falha no meio deixar o aparelho achando que
     * baixou o dia inteiro — e a próxima sincronização incremental pularia
     * justamente o que faltou. O pior caso desta ordem é baixar de novo o que
     * já estava; o pior caso da outra é um dia com buracos.
     */
    await this.base.colecao<{ valor: string }>('meta').gravar('synced_at', { valor: pacote.synced_at });

    return { enviados, recusados, baixados, em, falha: null, semRede: false, sessaoExpirada: false };
  }
}
