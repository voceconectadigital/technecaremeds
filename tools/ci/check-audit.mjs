/**
 * Aurora — barreira contra dependência com falha conhecida (IT-SEC-05).
 *
 * Reprova aviso ALTO ou CRÍTICO do `npm audit`, em produção e em desenvolvimento.
 * O que não dá para corrigir agora fica aqui, com nome, motivo e DATA: passada a
 * data, o CI reprova de novo. Exceção que não casa com aviso nenhum também reprova,
 * para a lista não guardar o que já foi resolvido.
 *
 * Moderado e baixo não reprovam: aparecem no `npm audit` e nos PRs do Dependabot.
 */
import { execSync } from 'node:child_process';

/** `avisos`: os GHSA conhecidos; `null` = qualquer um do pacote, só se for de desenvolvimento. */
const EXCECOES = [
  {
    pacote: 'zod',
    avisos: ['GHSA-mrhx-c7xc-m3w5'],
    ate: '2027-03-31',
    motivo:
      'Esgotamento de memória ao validar coleção grande demais. A correção só existe na série 4 (versão ' +
      'maior, todos os contratos passam por ela). Até lá, o teto do corpo da requisição limita a coleção.',
  },
  {
    pacote: 'tar',
    avisos: null,
    ate: '2027-03-31',
    motivo:
      'Só chega pelo @capacitor/cli, que extrai o modelo de projeto que vem no próprio pacote. Não entra na ' +
      'imagem de produção nem no aplicativo. Sai com o Capacitor 9, que já usa o tar 8.',
  },
];

function auditar(argumentos) {
  let saida;
  try {
    saida = execSync(`npm audit --json ${argumentos}`, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    // `npm audit` sai com 1 quando encontra algo; o JSON vem do mesmo jeito.
    saida = e.stdout ?? '';
  }
  let relatorio;
  try {
    relatorio = JSON.parse(saida);
  } catch {
    relatorio = null;
  }
  // Sem relatório não há resposta: reprova, em vez de aprovar o que não foi conferido.
  if (!relatorio?.vulnerabilities) {
    console.error('✗ npm audit não respondeu; nada foi conferido. Rode de novo.');
    process.exit(1);
  }
  return relatorio.vulnerabilities;
}

const tudo = auditar('');
const producao = auditar('--omit=dev');
const hoje = new Date().toISOString().slice(0, 10);
const problemas = [];
const usadas = new Set();

for (const [pacote, v] of Object.entries(tudo)) {
  for (const via of v.via) {
    // Texto aponta para outro pacote da lista, que é conferido na vez dele.
    if (typeof via === 'string' || !['high', 'critical'].includes(via.severity)) continue;
    const aviso = via.url.split('/').pop();
    const excecao = EXCECOES.find(
      (e) => e.pacote === pacote && (e.avisos ? e.avisos.includes(aviso) : !(pacote in producao))
    );
    if (!excecao) problemas.push(`${pacote} (${via.severity}): ${via.title} — ${via.url}`);
    else {
      usadas.add(excecao);
      if (hoje > excecao.ate) problemas.push(`${pacote}: a exceção de ${aviso} venceu em ${excecao.ate}`);
    }
  }
}
for (const e of EXCECOES) {
  if (!usadas.has(e)) problemas.push(`${e.pacote}: a exceção não casa com aviso nenhum; retire-a daqui`);
}

if (problemas.length > 0) {
  console.error('✗ Dependência com falha conhecida:\n');
  for (const p of problemas) console.error(`  ${p}`);
  console.error('\nCorrija com `npm audit fix` ou registre exceção com motivo e data neste arquivo.');
  process.exit(1);
}
console.log(`✓ Sem aviso alto ou crítico fora das ${EXCECOES.length} exceções datadas.`);
for (const e of EXCECOES) console.log(`  ${e.pacote}, até ${e.ate}: ${e.motivo}`);
