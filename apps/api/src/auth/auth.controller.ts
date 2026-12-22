/**
 * Aurora — entrar e sair (SPEC v0.2 §36 · §37 camadas 1 e 2).
 *
 * As três rotas são públicas e estão na lista de isenção do middleware de
 * contexto (`context.middleware.ts`). Isenção de contexto NÃO é isenção de
 * verificação: o login confere a senha, e o logout exige o token em mãos.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * O QUE ESTE CONTROLLER NÃO FAZ, E É DE PROPÓSITO
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  · NÃO recupera senha esquecida: não há transporte de e-mail. Aqui só se troca
 *    a senha sabendo a atual (0093); esquecida, o administrador define uma
 *    temporária (`members.setPassword`).
 *  · NÃO escolhe organização. Quem escolhe é `GET /v1/me/organizations` com o
 *    token já em mãos, e o vínculo é conferido a cada requisição. Devolver a
 *    organização aqui faria o login parecer autorizar algo, e ele não autoriza:
 *    ele identifica.
 *  · NÃO emite cookie. O token viaja em `Authorization`, como em toda a API.
 *    Cookie traria CSRF para dentro de um produto que hoje não tem essa
 *    superfície, e a resposta seria uma segunda defesa para um problema que não
 *    precisamos criar.
 */
import { createHash } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { LoginInput, authChangePassword, authFirstAccess, type AuthConfig } from '@aurora/contracts';
import {
  abrirSessaoPorSenha,
  encerrarSessao,
  identidadePorToken,
  trocarPropriaSenha,
  type Database,
  type SessaoAberta,
  type RecusaDeLogin,
} from '@aurora/db';
import {
  UnauthenticatedError,
  RateLimitedError,
  PasswordChangeRequiredError,
  TemporaryPasswordExpiredError,
  ConflictError,
  ValidationError,
  SENHA_MINIMA,
} from '@aurora/domain';
import type { AuroraEnv } from '@aurora/config';
import { DATABASE, ENV, LOGGER } from '../common/tokens';
import { parseWith } from '../common/contract-validation';
import { AttemptLimiter } from '../common/attempt-limiter';
import type { AuroraRequest } from '../common/context.middleware';
import type { StructuredLogger } from '../common/logger';

/**
 * Dez tentativas por minuto e por origem.
 *
 * Generoso para gente — ninguém erra a própria senha dez vezes em um minuto — e
 * apertado para laço de shell. O contador por CONTA, que vive no banco, é o que
 * segura a tentativa lenta e distribuída; este segura a rajada.
 */
const TENTATIVAS_POR_MINUTO = 10;

@Controller('auth')
export class AuthController {
  private readonly limiter = new AttemptLimiter(TENTATIVAS_POR_MINUTO, 60_000);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ENV) private readonly env: AuroraEnv,
    @Inject(LOGGER) private readonly logger: StructuredLogger
  ) {}

  @Get('config')
  config(): AuthConfig {
    return {
      provider: this.env.AURORA_AUTH_PROVIDER,
      ambiente: this.env.AURORA_AMBIENTE,
      senha_minima: SENHA_MINIMA,
    };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Req() req: AuroraRequest, @Body() body: unknown) {
    /*
     * A chave é o endereço do SOQUETE, e não `x-forwarded-for`.
     *
     * `x-forwarded-for` é escrito por quem chama. Chavear o limite nele daria um
     * limitador que qualquer laço contorna trocando o cabeçalho a cada
     * requisição — pior do que não ter, porque pareceria proteger. Este é o
     * mesmo defeito que já foi corrigido uma vez na rota do QR.
     */
    const origem = req.ip ?? 'desconhecida';
    if (this.limiter.bloqueado(origem)) {
      throw new RateLimitedError(
        'Muitas tentativas de entrada desta origem. Aguarde um instante e tente de novo.',
        this.limiter.retryAfterSeconds(origem)
      );
    }

    const entrada = parseWith(LoginInput, body);

    // A tentativa conta ANTES da ida ao banco e é devolvida no acerto: assim
    // uma rajada paralela não passa inteira pela conferência acima.
    this.limiter.registrarFalha(origem);

    let resultado: Awaited<ReturnType<typeof abrirSessaoPorSenha>>;
    try {
      resultado = await abrirSessaoPorSenha(this.db, {
        email: entrada.email,
        senha: entrada.senha,
        clientIp: origem,
        userAgent: req.header('user-agent') ?? null,
      });
    } catch (e) {
      // Banco fora do ar não é tentativa de adivinhar senha: sem devolver a
      // cota, um hospital inteiro atrás de um NAT que insiste durante a queda
      // sairia dela bloqueado por 429 (revisão de 17/10/2026).
      this.limiter.perdoarFalha(origem);
      throw e;
    }

    // A senha conferiu: não é tentativa recusada, e a tela precisa saber o próximo passo.
    if ('motivo' in resultado && resultado.motivo === 'troca_obrigatoria') {
      this.limiter.perdoarFalha(origem);
      throw new PasswordChangeRequiredError();
    }
    if ('motivo' in resultado && resultado.motivo === 'temporaria_vencida') {
      this.limiter.perdoarFalha(origem);
      throw new TemporaryPasswordExpiredError();
    }

    if ('motivo' in resultado) {
      // SÓ A FALHA CONSOME COTA — ver `bloqueado()` em attempt-limiter.ts:
      // contar também o acerto puniria um hospital inteiro atrás de um NAT. A
      // falha já foi registrada antes da ida ao banco.

      /*
       * O LOG REGISTRA A TENTATIVA E NÃO REGISTRA A SENHA.
       *
       * Nem a senha, nem o resumo, nem o comprimento — comprimento de senha
       * numa linha de log é um filtro a menos para quem for quebrar o resumo.
       * O e-mail entra PSEUDONIMIZADO (auditoria 23/11/2026, SEG-07): domínio e resumo.
       * Quem investiga calcula o resumo do e-mail suspeito e acha as linhas; quem lê o log
       * não lê o endereço — nem a senha que alguém digitou no campo errado.
       */
      this.logger.warn('entrada recusada', {
        ...emailPseudonimizado(entrada.email),
        motivo: resultado.motivo,
        origem,
      });

      /*
       * MENSAGEM ÚNICA, inclusive para a conta bloqueada (pente-fino 17/10/2026).
       *
       * A frase própria de "conta bloqueada" só aparecia para e-mail que tem
       * conta ativa com senha — cinco erros e uma sexta tentativa enumeravam o
       * cadastro. A frase única avisa do bloqueio sem dizer de quem é.
       */
      throw new UnauthenticatedError(
        'E-mail ou senha não conferem. Depois de várias tentativas, a entrada fica bloqueada por alguns minutos.'
      );
    }

    this.limiter.perdoarFalha(origem);

    this.logger.info('entrada concedida', { user_id: resultado.user.id, origem });

    return {
      token: resultado.token,
      expires_at: resultado.expiresAt.toISOString(),
      user: resultado.user,
    };
  }

  @Post('password')
  @HttpCode(200)
  async changePassword(@Req() req: AuroraRequest, @Body() body: unknown) {
    this.exigirProvedorDeSenha();
    const authorization = req.header('authorization') ?? '';
    const bearer = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';
    const identidade = bearer ? await identidadePorToken(this.db, bearer) : null;
    if (!identidade) throw new UnauthenticatedError('Credencial inválida');

    const entrada = parseWith(authChangePassword.body!, body);
    const r = await this.comLimite(req, () =>
      trocarPropriaSenha(this.db, {
        email: identidade.email,
        senhaAtual: entrada.senha_atual,
        senhaNova: entrada.senha_nova,
        clientIp: req.ip ?? null,
        userAgent: req.header('user-agent') ?? null,
      })
    );
    // 422 e não 401: um 401 faria a tela encerrar uma sessão que continua válida.
    if ('motivo' in r) {
      throw new ValidationError(
        'A senha atual não confere. Depois de várias tentativas, a conta fica bloqueada por alguns minutos.',
        { field: 'senha_atual' }
      );
    }
    this.logger.info('senha trocada pelo titular', { user_id: r.user.id });
    return this.sessao(r);
  }

  @Post('password/first-access')
  @HttpCode(200)
  async firstAccess(@Req() req: AuroraRequest, @Body() body: unknown) {
    this.exigirProvedorDeSenha();
    const entrada = parseWith(authFirstAccess.body!, body);
    const r = await this.comLimite(req, () =>
      trocarPropriaSenha(this.db, {
        email: entrada.email,
        senhaAtual: entrada.senha_atual,
        senhaNova: entrada.senha_nova,
        somenteTemporaria: true,
        clientIp: req.ip ?? null,
        userAgent: req.header('user-agent') ?? null,
      })
    );
    if ('motivo' in r && r.motivo === 'temporaria_vencida') throw new TemporaryPasswordExpiredError();
    if ('motivo' in r) {
      throw new UnauthenticatedError(
        'E-mail ou senha não conferem. Depois de várias tentativas, a entrada fica bloqueada por alguns minutos.'
      );
    }
    this.logger.info('senha temporária trocada no primeiro acesso', { user_id: r.user.id });
    return this.sessao(r);
  }

  private exigirProvedorDeSenha(): void {
    if (this.env.AURORA_AUTH_PROVIDER !== 'password') {
      throw new ConflictError('Este servidor não usa senha.');
    }
  }

  private sessao(r: SessaoAberta) {
    return { token: r.token, expires_at: r.expiresAt.toISOString(), user: r.user };
  }

  /** O mesmo limitador do login, por origem: só a tentativa recusada consome cota. */
  private async comLimite(
    req: AuroraRequest,
    tentar: () => Promise<SessaoAberta | RecusaDeLogin>
  ): Promise<SessaoAberta | RecusaDeLogin> {
    const origem = req.ip ?? 'desconhecida';
    if (this.limiter.bloqueado(origem)) {
      throw new RateLimitedError(
        'Muitas tentativas desta origem. Aguarde um instante e tente de novo.',
        this.limiter.retryAfterSeconds(origem)
      );
    }
    this.limiter.registrarFalha(origem);
    let r: SessaoAberta | RecusaDeLogin;
    try {
      r = await tentar();
    } catch (e) {
      this.limiter.perdoarFalha(origem);
      throw e;
    }
    if (!('motivo' in r)) this.limiter.perdoarFalha(origem);
    return r;
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: AuroraRequest): Promise<{ encerradas: number }> {
    const authorization = req.header('authorization') ?? '';
    const bearer = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';

    /*
     * SEM TOKEN, 0 — e não erro.
     *
     * Sair de uma sessão que já não existe é o estado desejado, não uma falha.
     * Devolver 401 aqui faria a tela de logout quebrar exatamente quando a
     * sessão expirou sozinha, que é quando ela mais é usada.
     */
    if (!bearer) return { encerradas: 0 };

    const encerradas = await encerrarSessao(this.db, bearer, 'encerrada pelo portador');
    return { encerradas };
  }
}

/** Domínio + 16 hex do SHA-256 do e-mail normalizado: correlaciona sem expor o endereço. */
export function emailPseudonimizado(email: string): { email_hash: string; email_dominio: string | null } {
  const normalizado = email.trim().toLowerCase();
  const arroba = normalizado.lastIndexOf('@');
  return {
    email_hash: createHash('sha256').update(normalizado, 'utf8').digest('hex').slice(0, 16),
    email_dominio: arroba > 0 ? normalizado.slice(arroba + 1).slice(0, 253) : null,
  };
}
