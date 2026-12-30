-- =============================================================================
-- 0095 — a aplicação só apaga o que o código apaga (auditoria 29/12/2026, IT-SEC-09)
--
-- `aurora_app` tinha DELETE em 78 tabelas, entre elas `organizations`,
-- `memberships`, `documents` e `document_signatures`. O código apaga linha em
-- nove. O que sobra não serve a tela nenhuma e serviria a um defeito ou a uma
-- injeção futura: apagar uma organização leva tudo dela em cascata.
--
-- 1. DELETE fica só na lista abaixo. Quem usa cada uma:
--      asset_identifiers, fact_work_order  gatilhos e reconstrução (rodam como quem chama)
--      membership_permission_overrides, membership_roles, role_permissions   papéis
--      membership_registrations            conselhos profissionais da pessoa
--      quote_items                         itens de orçamento em rascunho
--      store_item_customers                público do item da Store
--      team_members                        equipe
--    Tabela nova que precise de DELETE concede na própria migration; o teste
--    `privilegios-minimos` cobra a lista.
--
-- 2. O histórico de situação de orçamento e de documento só se acrescenta, como
--    já era o de OS e o de solicitação. O gatilho vale também para o dono do
--    banco; DELETE não entra nele porque a exclusão da organização (massa de
--    teste) passa em cascata por aqui.
--
-- SÓ RETIRA PRIVILÉGIO: nenhuma tabela, coluna, dado ou política muda, e a API
-- anterior funciona igual. Para voltar atrás:
--   GRANT DELETE ON <tabela> TO aurora_app;
--   GRANT UPDATE ON aurora.quote_status_history, aurora.document_status_history TO aurora_app;
--   DROP TRIGGER quote_status_history_append_only ON aurora.quote_status_history;
--   DROP TRIGGER document_status_history_append_only ON aurora.document_status_history;
-- =============================================================================

DO $do$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'aurora' AND c.relkind IN ('r', 'p')
       AND has_table_privilege('aurora_app', c.oid, 'DELETE')
       AND c.relname NOT IN (
         'asset_identifiers', 'fact_work_order',
         'membership_permission_overrides', 'membership_registrations', 'membership_roles',
         'quote_items', 'role_permissions', 'store_item_customers', 'team_members'
       )
  LOOP
    EXECUTE format('REVOKE DELETE ON aurora.%I FROM aurora_app', t);
  END LOOP;
END
$do$;

REVOKE UPDATE ON aurora.quote_status_history, aurora.document_status_history FROM aurora_app;

CREATE FUNCTION aurora.fn_historico_so_acrescenta() RETURNS trigger
LANGUAGE plpgsql
SET search_path = aurora, pg_catalog
AS $fn$
BEGIN
  RAISE EXCEPTION 'histórico de situação não se altera' USING ERRCODE = '23514';
END
$fn$;
ALTER FUNCTION aurora.fn_historico_so_acrescenta() OWNER TO aurora_owner;

CREATE TRIGGER quote_status_history_append_only
  BEFORE UPDATE ON aurora.quote_status_history
  FOR EACH ROW EXECUTE FUNCTION aurora.fn_historico_so_acrescenta();
CREATE TRIGGER document_status_history_append_only
  BEFORE UPDATE ON aurora.document_status_history
  FOR EACH ROW EXECUTE FUNCTION aurora.fn_historico_so_acrescenta();
