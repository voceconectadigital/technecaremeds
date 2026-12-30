#!/usr/bin/env node
/**
 * Aurora — gera a imagem de produção e prova que ela FUNCIONA, não só que compila.
 *
 * POR QUE EXISTE: a suíte e os testes de navegador rodam o código-fonte. O que vai
 * para produção é outra coisa: a imagem do Dockerfile, com `dist/` compilado, sem
 * dependências de desenvolvimento e com usuário sem privilégio. Um pacote que falta
 * depois do `npm prune` só aparecia na hora de publicar.
 *
 * O QUE MONTA (igual ao manifesto do HostPanel): PostgreSQL 16 vazio, migrations
 * pela própria imagem, e API, workers e portão web com os logins de banco separados.
 *
 * Uso: roda no job `imagem` do CI. Fora dele recusa, porque usa o Docker da máquina;
 * para rodar mesmo assim: `node tools/imagem/testar.mjs --neste-docker`.
 * Só cria e apaga o que se chama `aurora-teste-imagem-*`. Dados e senhas sintéticos.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { impressao } from './versao.mjs';

if (process.env.CI !== 'true' && !process.argv.includes('--neste-docker')) {
  console.error('✗ Este teste usa o Docker da máquina e foi feito para o CI. Ver o cabeçalho do arquivo.');
  process.exit(1);
}

const P = 'aurora-teste-imagem';
const IMAGEM = `${P}:teste`;
const COMMIT = 'c0ffee1234567'; // precisa parecer um commit: a imagem ignora o que não é hexadecimal
const senha = randomBytes(24).toString('hex');
const url = (login) => `postgresql://${login}:${senha}@db:5432/aurora`;
const conteineres = ['ruim', 'web', 'workers', 'api', 'db'].map((n) => `${P}-${n}`);

/** Roda o docker e devolve { ok, saida }. `mostrar` manda a saída direto para o log. */
function docker(args, { mostrar = false } = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8', stdio: mostrar ? 'inherit' : 'pipe' });
  if (r.error) throw r.error;
  return { ok: r.status === 0, saida: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}
function exigir(args, opcoes) {
  const r = docker(args, opcoes);
  if (!r.ok) throw new Error(`docker ${args[0]} falhou: ${r.saida.replaceAll(senha, '***')}`);
  return r.saida;
}
const sql = (q) =>
  exigir(['exec', `${P}-db`, 'psql', '-U', 'postgres', '-d', 'aurora', '-v', 'ON_ERROR_STOP=1', '-tAc', q]);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(segundos, condicao) {
  for (let i = 0; i < segundos; i++) {
    if (await condicao()) return true;
    await espera(1000);
  }
  return false;
}

let falhas = 0;
function conferir(nome, certo, detalhe = '') {
  if (!certo) falhas++;
  console.log(`${certo ? '✓' : '✗'} ${nome}${detalhe ? ` · ${detalhe}` : ''}`);
}

const ambiente = Object.entries({
  AURORA_AMBIENTE: 'homologacao',
  AURORA_AUTH_PROVIDER: 'password',
  AURORA_DB_APP_ROLE: 'aurora_app',
  AURORA_PROXY_CONFIAVEL: 'rede-privada',
}).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
const subir = (nome, opcoes, comando = []) =>
  exigir(['run', '-d', '--name', `${P}-${nome}`, '--network', P, ...opcoes, IMAGEM, ...comando]);
/** Endereço, na máquina do teste, da porta publicada de um contêiner. */
const endereco = (nome, porta) => `http://${exigir(['port', `${P}-${nome}`, String(porta)]).split('\n')[0]}`;

function limpar() {
  docker(['rm', '-f', '-v', ...conteineres]);
  docker(['network', 'rm', P]);
  docker(['volume', 'rm', `${P}-arquivos`]);
}

async function testar() {
  console.log('\n— gerar a imagem');
  exigir(['build', '--build-arg', `AURORA_VERSAO=${COMMIT}`, '-t', IMAGEM, '.'], { mostrar: true });
  const usuario = exigir(['image', 'inspect', IMAGEM, '--format', '{{.Config.User}}']);
  conferir('roda com usuário sem privilégio', usuario === 'node', usuario || 'root');

  console.log('\n— banco e migrations');
  exigir(['network', 'create', P]);
  exigir([
    ...['run', '-d', '--name', `${P}-db`, '--network', P, '--network-alias', 'db'],
    ...['-e', `POSTGRES_PASSWORD=${senha}`, '-e', 'POSTGRES_DB=aurora', 'postgres:16'],
  ]);
  // Pelo TCP: na primeira subida a imagem do PostgreSQL abre antes só o soquete local.
  const banco = await ate(
    60,
    () => docker(['exec', `${P}-db`, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'aurora']).ok
  );
  if (!banco) throw new Error('o PostgreSQL do teste não subiu em 60 s');
  const migrar = ['node', 'tools/db/run.mjs', 'migrate'];
  const dono = ['-e', `DATABASE_URL=${url('postgres')}`];
  exigir(['run', '--rm', '--network', P, ...ambiente, ...dono, IMAGEM, ...migrar]);
  conferir('migrations aplicadas pela imagem', true, sql('SELECT count(*) FROM aurora.schema_migrations'));

  // Os logins que o HostPanel cria (deploy/hostpanel/README.md), e um terceiro com papel a mais.
  for (const [login, papeis] of [
    ['aurora_api_login', 'aurora_app'],
    ['aurora_api_login_workers', 'aurora_app, aurora_publisher, aurora_scheduler'],
    ['login_com_papel_a_mais', 'aurora_app, aurora_scheduler'],
  ]) {
    sql(`CREATE ROLE ${login} LOGIN PASSWORD '${senha}' NOSUPERUSER NOBYPASSRLS`);
    sql(`GRANT ${papeis} TO ${login}`);
  }
  sql('GRANT CREATE ON DATABASE aurora TO aurora_api_login_workers');

  console.log('\n— API, workers e portão web');
  subir('api', [
    ...['--network-alias', 'api', '--memory', '768m', '-p', '127.0.0.1::3000'],
    ...['-v', `${P}-arquivos:/data/arquivos`],
    ...[...ambiente, '-e', `DATABASE_URL=${url('aurora_api_login')}`],
  ]);
  subir(
    'workers',
    ['--memory', '512m', ...ambiente, '-e', `DATABASE_URL=${url('aurora_api_login_workers')}`],
    ['node', 'apps/workers/dist/main.js']
  );
  subir('web', ['--memory', '128m', '-p', '127.0.0.1::8080'], ['node', 'tools/imagem/servidor-web.mjs']);
  const web = endereco('web', 8080);
  const api = endereco('api', 3000);

  let corpo = '';
  const pronta = await ate(60, async () => {
    corpo = await fetch(`${web}/v1/health/ready`).then((r) => r.text(), String);
    return corpo.includes('"status":"ok"');
  });
  conferir('API pronta, com banco, através do portão', pronta, corpo.slice(0, 200));
  if (!pronta) return;

  const versao = await fetch(`${api}/v1/health/version`);
  const textoDaVersao = await versao.text();
  conferir('versão é a deste código', textoDaVersao.includes(impressao()), textoDaVersao);
  conferir('versão pública não mostra o commit', !textoDaVersao.includes(COMMIT));
  conferir('API envia HSTS', versao.headers.has('strict-transport-security'));

  const tela = await fetch(web);
  const html = await tela.text();
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  conferir('tela inicial servida', tela.status === 200 && html.includes('id="root"'), `HTTP ${tela.status}`);
  const js = script ? (await fetch(web + script)).status : 'sem script no HTML';
  conferir('código da tela servido', js === 200, String(js));

  const entrada = await fetch(`${web}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'ninguem@exemplo.test', password: 'senha-sintetica-0000' }),
  });
  conferir('credencial inexistente recusada', entrada.status === 401, `HTTP ${entrada.status}`);
  const semSessao = await fetch(`${web}/v1/members`);
  conferir('rota protegida sem sessão recusada', semSessao.status === 401, `HTTP ${semSessao.status}`);

  const gravar = 'touch /data/arquivos/teste && rm /data/arquivos/teste';
  conferir('volume de arquivos gravável', docker(['exec', `${P}-api`, 'sh', '-c', gravar]).ok);
  const fila = await ate(
    30,
    () => sql(`SELECT count(*) FROM pg_tables WHERE schemaname='aurora_jobs'`) !== '0'
  );
  conferir('workers criaram a fila', fila);

  console.log('\n— login com papel a mais');
  subir('ruim', [...ambiente, '-e', `DATABASE_URL=${url('login_com_papel_a_mais')}`]);
  const estado = (n) =>
    exigir(['inspect', `${P}-${n}`, '--format', '{{.State.Running}} {{.State.ExitCode}}']);
  const parou = await ate(30, () => estado('ruim').startsWith('false'));
  const motivo = docker(['logs', `${P}-ruim`]).saida.includes('herda aurora_scheduler');
  conferir(
    'API recusa subir e diz o motivo',
    parou && motivo && estado('ruim') === 'false 1',
    estado('ruim')
  );

  for (const n of ['api', 'workers', 'web'])
    conferir(`${n} continua de pé`, estado(n) === 'true 0', estado(n));
}

limpar();
try {
  await testar();
} catch (e) {
  falhas++;
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
} finally {
  if (falhas) {
    for (const c of [...conteineres].reverse()) {
      const r = docker(['logs', '--tail', '60', c]);
      if (r.ok) console.log(`\n--- registro de ${c}\n${r.saida.replaceAll(senha, '***')}`);
    }
  }
  limpar();
}
console.log(falhas ? `\n✗ ${falhas} conferência(s) da imagem falharam.` : '\n✓ A imagem sobe e funciona.');
process.exit(falhas ? 1 : 0);
