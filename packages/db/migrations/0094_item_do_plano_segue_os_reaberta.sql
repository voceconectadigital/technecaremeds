-- =============================================================================
-- 0094 — o item do plano acompanha a OS REABERTA
--
-- A 0029 marcava o item como feito quando a OS era concluída, mas não desfazia
-- a marca quando ela era reaberta. A preventiva reaberta continuava contando
-- como executada no ciclo, na conformidade e na meta do contrato — e, se depois
-- fosse cancelada, contava para sempre: o ramo do cancelamento só olha item
-- "gerado", e o equipamento ficava sem preventiva e sem pendência.
--
-- Agora sair de concluída/fechada devolve o item a "gerado" e recalcula o
-- ciclo. Dali em diante valem as regras que já existiam: concluir de novo marca
-- como feito, cancelar devolve a "pendente". Item dispensado não muda.
--
-- Só troca o corpo da função; nenhuma linha existente é alterada e a API
-- anterior funciona igual sobre este esquema.
-- =============================================================================

CREATE OR REPLACE FUNCTION aurora.fn_cycle_item_follows_work_order() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  v_feita_antes  boolean := OLD.status_category IN ('done', 'closed');
  v_feita_agora  boolean := NEW.status_category IN ('done', 'closed');
  v_ciclos       uuid[];
BEGIN
  IF NEW.status_category IS NOT DISTINCT FROM OLD.status_category THEN
    RETURN NULL;
  END IF;

  -- Antes de qualquer mudança: o cancelamento desliga o item da OS, e depois
  -- dele não haveria como achar o ciclo.
  SELECT array_agg(DISTINCT cycle_id) INTO v_ciclos
    FROM aurora.plan_cycle_items WHERE work_order_id = NEW.id;
  IF v_ciclos IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_feita_antes AND NOT v_feita_agora THEN
    UPDATE aurora.plan_cycle_items
       SET status = 'generated'
     WHERE work_order_id = NEW.id AND status = 'done';
  END IF;

  IF v_feita_agora THEN
    UPDATE aurora.plan_cycle_items
       SET status = 'done'
     WHERE work_order_id = NEW.id AND status <> 'skipped';
  ELSIF NEW.status_category = 'cancelled' THEN
    -- A OS cancelada devolve o item para "pendente": o trabalho continua
    -- previsto, e alguém precisa decidir se refaz ou dispensa. Deixá-lo como
    -- "gerado" faria o item parecer resolvido.
    UPDATE aurora.plan_cycle_items
       SET status = 'pending', work_order_id = NULL
     WHERE work_order_id = NEW.id AND status = 'generated';
  END IF;

  IF v_feita_antes OR v_feita_agora THEN
    UPDATE aurora.plan_cycles c
       SET done_count = (
             SELECT count(*) FROM aurora.plan_cycle_items i
              WHERE i.cycle_id = c.id AND i.status = 'done'
           )
     WHERE c.id = ANY (v_ciclos);
  END IF;

  RETURN NULL;
END
$fn$;
