-- =============================================================================
-- 0093 — gestão de credenciais: senha temporária, troca da própria senha e
--        redefinição pelo administrador da organização
--
-- O que NÃO muda: `aurora_app` continua sem privilégio nenhum sobre
-- `user_credentials` e `user_sessions`, e `aurora.definir_senha` continua só do
-- dono do banco (comando administrativo). A API ganha funções de consulta fixa.
--
-- SENHA TEMPORÁRIA: quem a definiu a conhece. Por isso ela não abre sessão — só
-- serve para escolher a definitiva — e vence em 24 horas. `temporary_expires_at`
-- vazio é senha DEFINITIVA, que não vence: é o caso de toda conta que já existe.
--
-- `abrir_sessao` recusa conta com senha temporária NO BANCO. A API anterior não
-- conhece a senha temporária: sem isto, voltar a ela depois de publicar faria a
-- temporária, vencida ou não, entrar como senha comum.
--
-- A CONTA É GLOBAL (uma pessoa, várias organizações). Deixar o administrador de
-- A redefinir a senha de quem também tem vínculo em B entregaria B a A. A função
-- recusa, e recusa AQUI: a RLS de `memberships` esconde a organização B da
-- aplicação, então só o banco consegue ver que ela existe.
--
-- Só aditiva: uma coluna com padrão e funções. A API anterior continua a rodar
-- sobre este esquema (ela só não conhece a senha temporária).
-- =============================================================================

ALTER TABLE aurora.user_credentials
  ADD COLUMN IF NOT EXISTS temporary_expires_at timestamptz;

GRANT SELECT ON aurora.memberships TO aurora_auth;
CREATE POLICY memberships_auth_read ON aurora.memberships FOR SELECT TO aurora_auth USING (true);
GRANT EXECUTE ON FUNCTION aurora.effective_permissions(uuid) TO aurora_auth;

-- O comando administrativo grava senha DEFINITIVA: limpa a marca de temporária.
CREATE OR REPLACE FUNCTION aurora.definir_senha(p_user_id uuid, p_hash text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = aurora, pg_catalog
AS $$
BEGIN
  INSERT INTO aurora.user_credentials (user_id, password_hash)
       VALUES (p_user_id, p_hash)
  ON CONFLICT (user_id) DO UPDATE
     SET password_hash = EXCLUDED.password_hash,
         password_set_at = now(),
         temporary_expires_at = NULL,
         failed_attempts = 0,
         locked_until = NULL,
         updated_at = now();

  UPDATE aurora.user_sessions
     SET revoked_at = now(), revoked_reason = 'senha redefinida'
   WHERE user_id = p_user_id AND revoked_at IS NULL;
END
$$;

CREATE OR REPLACE FUNCTION aurora.abrir_sessao(
  p_id            uuid,
  p_user_id       uuid,
  p_token_sha256  text,
  p_expires_at    timestamptz,
  p_client_ip     text,
  p_user_agent    text
)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = aurora, pg_catalog
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM aurora.user_credentials
     WHERE user_id = p_user_id AND temporary_expires_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'senha temporária não abre sessão' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO aurora.user_sessions
    (id, user_id, token_sha256, expires_at, client_ip, user_agent)
  VALUES
    (p_id, p_user_id, p_token_sha256, p_expires_at, p_client_ip, p_user_agent);
END
$$;

/** 'valida', 'vencida', ou vazio quando a senha é definitiva. */
CREATE OR REPLACE FUNCTION aurora.senha_temporaria(p_user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = aurora, pg_catalog
AS $$
  SELECT CASE WHEN temporary_expires_at > now() THEN 'valida' ELSE 'vencida' END
    FROM aurora.user_credentials
   WHERE user_id = p_user_id AND temporary_expires_at IS NOT NULL
$$;

/**
 * A própria pessoa troca a senha. Compara-e-grava: só troca se o resumo ainda é
 * o que a aplicação acabou de conferir com a senha atual, e se não é uma
 * temporária vencida.
 */
CREATE OR REPLACE FUNCTION aurora.trocar_propria_senha(p_user_id uuid, p_hash_anterior text, p_hash_novo text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = aurora, pg_catalog
AS $$
BEGIN
  UPDATE aurora.user_credentials
     SET password_hash = p_hash_novo,
         password_set_at = now(),
         temporary_expires_at = NULL,
         failed_attempts = 0,
         locked_until = NULL,
         updated_at = now()
   WHERE user_id = p_user_id AND password_hash = p_hash_anterior
     AND (temporary_expires_at IS NULL OR temporary_expires_at > now());
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE aurora.user_sessions
     SET revoked_at = now(), revoked_reason = 'senha trocada pelo titular'
   WHERE user_id = p_user_id AND revoked_at IS NULL;
  RETURN true;
END
$$;

/**
 * O administrador define uma senha TEMPORÁRIA, válida por 24 horas, para um vínculo da organização
 * corrente. Organização e autor saem do contexto da transação, e não de
 * parâmetro. Devolve o motivo da recusa, ou 'ok'.
 */
CREATE OR REPLACE FUNCTION aurora.definir_senha_temporaria(p_membership_id uuid, p_hash text)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = aurora, pg_catalog
AS $$
DECLARE
  v_org   uuid := nullif(current_setting('aurora.organization_id', true), '')::uuid;
  v_autor uuid := nullif(current_setting('aurora.actor_id', true), '')::uuid;
  v_alvo  record;
BEGIN
  IF v_org IS NULL OR v_autor IS NULL OR NOT EXISTS (
    SELECT 1
      FROM aurora.memberships m,
           LATERAL aurora.effective_permissions(m.id) p
     WHERE m.organization_id = v_org AND m.user_id = v_autor
       AND m.status = 'active' AND m.deleted_at IS NULL
       AND p.permission_key = 'organization.manage_members'
  ) THEN
    RETURN 'sem_permissao';
  END IF;

  SELECT m.user_id, m.status::text AS vinculo, m.is_owner, u.status::text AS usuario
    INTO v_alvo
    FROM aurora.memberships m
    JOIN aurora.users u ON u.id = m.user_id
   WHERE m.id = p_membership_id AND m.organization_id = v_org
     AND m.deleted_at IS NULL AND u.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN 'nao_encontrado';
  END IF;
  IF v_alvo.user_id = v_autor THEN
    RETURN 'propria_conta';
  END IF;
  IF v_alvo.is_owner THEN
    RETURN 'titular';
  END IF;
  IF v_alvo.vinculo <> 'active' OR v_alvo.usuario <> 'active' THEN
    RETURN 'inativo';
  END IF;
  IF EXISTS (
    SELECT 1 FROM aurora.memberships m
     WHERE m.user_id = v_alvo.user_id AND m.organization_id <> v_org AND m.deleted_at IS NULL
  ) THEN
    RETURN 'outra_organizacao';
  END IF;

  INSERT INTO aurora.user_credentials (user_id, password_hash, temporary_expires_at)
       VALUES (v_alvo.user_id, p_hash, now() + interval '24 hours')
  ON CONFLICT (user_id) DO UPDATE
     SET password_hash = EXCLUDED.password_hash,
         password_set_at = now(),
         temporary_expires_at = EXCLUDED.temporary_expires_at,
         failed_attempts = 0,
         locked_until = NULL,
         updated_at = now();

  UPDATE aurora.user_sessions
     SET revoked_at = now(), revoked_reason = 'senha redefinida pelo administrador'
   WHERE user_id = v_alvo.user_id AND revoked_at IS NULL;
  RETURN 'ok';
END
$$;

/** Quem, na organização corrente, tem senha — e se ela é temporária ou venceu. Nunca o resumo. */
CREATE OR REPLACE FUNCTION aurora.situacao_de_credenciais()
RETURNS TABLE (user_id uuid, tem_senha boolean, temporaria boolean, vencida boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = aurora, pg_catalog
AS $$
  SELECT m.user_id, c.user_id IS NOT NULL, c.temporary_expires_at IS NOT NULL,
         coalesce(c.temporary_expires_at <= now(), false)
    FROM aurora.memberships m
    LEFT JOIN aurora.user_credentials c ON c.user_id = m.user_id
   WHERE m.organization_id = nullif(current_setting('aurora.organization_id', true), '')::uuid
     AND m.deleted_at IS NULL
$$;

ALTER FUNCTION aurora.senha_temporaria(uuid)                   OWNER TO aurora_auth;
ALTER FUNCTION aurora.trocar_propria_senha(uuid, text, text)   OWNER TO aurora_auth;
ALTER FUNCTION aurora.definir_senha_temporaria(uuid, text)     OWNER TO aurora_auth;
ALTER FUNCTION aurora.situacao_de_credenciais()                OWNER TO aurora_auth;

REVOKE ALL ON FUNCTION aurora.senha_temporaria(uuid)                 FROM PUBLIC;
REVOKE ALL ON FUNCTION aurora.trocar_propria_senha(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION aurora.definir_senha_temporaria(uuid, text)   FROM PUBLIC;
REVOKE ALL ON FUNCTION aurora.situacao_de_credenciais()              FROM PUBLIC;

GRANT EXECUTE ON FUNCTION aurora.senha_temporaria(uuid)                 TO aurora_app;
GRANT EXECUTE ON FUNCTION aurora.trocar_propria_senha(uuid, text, text) TO aurora_app;
GRANT EXECUTE ON FUNCTION aurora.definir_senha_temporaria(uuid, text)   TO aurora_app;
GRANT EXECUTE ON FUNCTION aurora.situacao_de_credenciais()              TO aurora_app;
