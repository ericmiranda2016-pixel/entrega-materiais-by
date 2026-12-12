-- Funcoes e triggers copiados do projeto principal em 11/12/2026 (somente leitura de la).
-- Aplicar no standby; idempotente nas funcoes, triggers com drop if exists.

CREATE OR REPLACE FUNCTION public.bloquear_frota_ocupada()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Impede que outro motorista assuma uma frota já ocupada por condutor diferente
  IF OLD.motorista_atual IS NOT NULL
     AND TRIM(OLD.motorista_atual) <> ''
     AND NEW.motorista_atual IS NOT NULL
     AND TRIM(NEW.motorista_atual) <> ''
     AND LOWER(TRIM(NEW.motorista_atual)) <> LOWER(TRIM(OLD.motorista_atual)) THEN
    RAISE EXCEPTION 'FROTA_OCUPADA: Esta frota já está sob condução de %.', OLD.motorista_atual;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_estoque_chave_id(p_modelo text, p_lote text, p_componente text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT upper(trim(coalesce(p_modelo, ''))) || '|' ||
         lower(trim(coalesce(p_lote, ''))) || '|' ||
         lower(trim(coalesce(p_componente, '')));
$function$;

CREATE OR REPLACE FUNCTION public.fn_estoque_meta_catalogo(p_modelo text, p_lote text, p_componente text)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_meta integer := 0;
  v_comp_norm text := lower(trim(coalesce(p_componente, '')));
  v_mod_norm  text := upper(trim(coalesce(p_modelo, '')));
BEGIN
  -- Pool AVULSO não possui meta fixa
  IF upper(trim(coalesce(p_lote, ''))) = 'AVULSO' THEN
    RETURN 0;
  END IF;

  SELECT
    CASE
      WHEN lower(trim(coalesce(m.componente1, ''))) = v_comp_norm THEN coalesce(m.meta1, 0)
      WHEN lower(trim(coalesce(m.componente2, ''))) = v_comp_norm THEN coalesce(m.meta2, 0)
      WHEN lower(trim(coalesce(m.componente3, ''))) = v_comp_norm THEN coalesce(m.meta3, 0)
      WHEN lower(trim(coalesce(m.componente4, ''))) = v_comp_norm THEN coalesce(m.meta4, 0)
      ELSE 0
    END
  INTO v_meta
  FROM public.modelos m
  WHERE upper(trim(m.modelo_base)) = v_mod_norm
  LIMIT 1;

  RETURN coalesce(v_meta, 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_recalcular_estoque_saldo(p_modelo text, p_lote text, p_componente text)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_id        text;
  v_mod_clean text := upper(trim(coalesce(p_modelo, '')));
  v_lot_clean text := trim(coalesce(p_lote, ''));
  v_cmp_clean text := trim(coalesce(p_componente, ''));
  v_meta      integer := 0;
  v_entrado   integer := 0;
  v_enviado   integer := 0;
BEGIN
  IF v_mod_clean = '' OR v_lot_clean = '' OR v_cmp_clean = '' THEN
    RETURN;
  END IF;

  v_id := public.fn_estoque_chave_id(v_mod_clean, v_lot_clean, v_cmp_clean);
  v_meta := public.fn_estoque_meta_catalogo(v_mod_clean, v_lot_clean, v_cmp_clean);

  SELECT coalesce(sum(qtd_recebida), 0)::integer
    INTO v_entrado
    FROM public.entradas_estoque
   WHERE upper(trim(modelo_base)) = v_mod_clean
     AND lower(trim(nome_lote)) = lower(v_lot_clean)
     AND lower(trim(componente)) = lower(v_cmp_clean)
     AND upper(trim(status)) = 'ATIVO';

  SELECT coalesce(sum(qtd_enviada), 0)::integer
    INTO v_enviado
    FROM public.apontamentos
   WHERE upper(trim(modelo_base)) = v_mod_clean
     AND lower(trim(nome_lote)) = lower(v_lot_clean)
     AND lower(trim(componente)) = lower(v_cmp_clean)
     AND upper(trim(coalesce(status, 'ENTREGUE'))) = 'ENTREGUE';

  INSERT INTO public.estoque_saldo (
    id,
    nome_lote,
    modelo_base,
    componente,
    meta,
    entrado_total,
    enviado_total,
    em_estoque,
    atualizado_em
  )
  VALUES (
    v_id,
    v_lot_clean,
    v_mod_clean,
    v_cmp_clean,
    v_meta,
    v_entrado,
    v_enviado,
    v_entrado - v_enviado,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    nome_lote     = EXCLUDED.nome_lote,
    modelo_base   = EXCLUDED.modelo_base,
    componente    = EXCLUDED.componente,
    meta          = EXCLUDED.meta,
    entrado_total = EXCLUDED.entrado_total,
    enviado_total = EXCLUDED.enviado_total,
    em_estoque    = EXCLUDED.entrado_total - EXCLUDED.enviado_total,
    atualizado_em = now();
END;
$function$;

CREATE OR REPLACE FUNCTION public.limpar_historico_operacional(p_dias_manter integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_data_corte date;
  v_apontamentos_removidos integer := 0;
  v_ciclos_removidos integer := 0;
BEGIN
  IF p_dias_manter < 3 THEN
    RAISE EXCEPTION 'p_dias_manter deve ser no mínimo 3 dias para segurança operacional.';
  END IF;
  v_data_corte := (current_date - p_dias_manter);
  -- Remove apontamentos antigos (mantém registros sem data_ref válida por segurança)
  DELETE FROM public.apontamentos
  WHERE data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    AND data_ref::date < v_data_corte;
  GET DIAGNOSTICS v_apontamentos_removidos = ROW_COUNT;
  -- Remove ciclos de viagens antigos já encerrados/estornados (preserva EM_CURSO)
  DELETE FROM public.ciclos_viagens
  WHERE COALESCE(UPPER(status), '') <> 'EM_CURSO'
    AND data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    AND data_ref::date < v_data_corte;
  GET DIAGNOSTICS v_ciclos_removidos = ROW_COUNT;
  INSERT INTO public.log_limpeza (data_corte, dias_mantidos, apontamentos_removidos, ciclos_removidos, ok)
  VALUES (v_data_corte, p_dias_manter, v_apontamentos_removidos, v_ciclos_removidos, true);
  RETURN jsonb_build_object(
    'ok', true,
    'data_corte', v_data_corte,
    'dias_mantidos', p_dias_manter,
    'apontamentos_removidos', v_apontamentos_removidos,
    'ciclos_removidos', v_ciclos_removidos,
    'executado_em', now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_apontamentos_estoque_sync()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.fn_recalcular_estoque_saldo(OLD.modelo_base, OLD.nome_lote, OLD.componente);
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    upper(trim(OLD.modelo_base)) <> upper(trim(NEW.modelo_base)) OR
    lower(trim(OLD.nome_lote)) <> lower(trim(NEW.nome_lote)) OR
    lower(trim(OLD.componente)) <> lower(trim(NEW.componente))
  ) THEN
    PERFORM public.fn_recalcular_estoque_saldo(OLD.modelo_base, OLD.nome_lote, OLD.componente);
  END IF;

  PERFORM public.fn_recalcular_estoque_saldo(NEW.modelo_base, NEW.nome_lote, NEW.componente);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_entradas_estoque_sync()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.fn_recalcular_estoque_saldo(OLD.modelo_base, OLD.nome_lote, OLD.componente);
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    upper(trim(OLD.modelo_base)) <> upper(trim(NEW.modelo_base)) OR
    lower(trim(OLD.nome_lote)) <> lower(trim(NEW.nome_lote)) OR
    lower(trim(OLD.componente)) <> lower(trim(NEW.componente))
  ) THEN
    PERFORM public.fn_recalcular_estoque_saldo(OLD.modelo_base, OLD.nome_lote, OLD.componente);
  END IF;

  PERFORM public.fn_recalcular_estoque_saldo(NEW.modelo_base, NEW.nome_lote, NEW.componente);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_modelos_estoque_sync()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE public.estoque_saldo es
     SET meta = public.fn_estoque_meta_catalogo(es.modelo_base, es.nome_lote, es.componente),
         atualizado_em = now()
   WHERE upper(trim(es.modelo_base)) = upper(trim(NEW.modelo_base))
     AND upper(trim(es.nome_lote)) <> 'AVULSO';
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_bloquear_frota_ocupada ON public.frotas_patio;
CREATE TRIGGER trg_bloquear_frota_ocupada BEFORE UPDATE ON public.frotas_patio FOR EACH ROW EXECUTE FUNCTION bloquear_frota_ocupada();

DROP TRIGGER IF EXISTS trg_after_entradas_estoque_sync ON public.entradas_estoque;
CREATE TRIGGER trg_after_entradas_estoque_sync AFTER INSERT OR DELETE OR UPDATE ON public.entradas_estoque FOR EACH ROW EXECUTE FUNCTION trg_entradas_estoque_sync();

DROP TRIGGER IF EXISTS trg_after_apontamentos_estoque_sync ON public.apontamentos;
CREATE TRIGGER trg_after_apontamentos_estoque_sync AFTER INSERT OR DELETE OR UPDATE ON public.apontamentos FOR EACH ROW EXECUTE FUNCTION trg_apontamentos_estoque_sync();

DROP TRIGGER IF EXISTS trg_after_modelos_estoque_sync ON public.modelos;
CREATE TRIGGER trg_after_modelos_estoque_sync AFTER INSERT OR UPDATE ON public.modelos FOR EACH ROW EXECUTE FUNCTION trg_modelos_estoque_sync();

