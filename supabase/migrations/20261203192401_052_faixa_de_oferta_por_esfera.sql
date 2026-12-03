-- =============================================================================
-- 052_faixa_de_oferta_por_esfera.sql
--
-- O percentual da LOA (041) era um número só, e a tela sugeria esse número
-- como preço. Na reunião de 03/12/2026 o Renato explicou que esse número é o
-- TETO que a gestora paga, não o que ele oferece:
--
--   "esse percentual é o percentual que a gestora me passa (...) por estratégia
--    de venda eu não boto o teto. Eu tenho que desse preço tirar o valor da
--    minha consultoria (...) percentual a pagar pro servidor 45 é o meu valor
--    mínimo. Mas se o servidor me pedir uma proposta melhor, aí eu aumento."
--
-- E o estagiário negocia dentro da faixa: "uma seta, o cara clica e arrasta".
-- Também: "o precatório estadual tem um preço e o federal tem um preço".
--
-- Por isso cada vigência passa a ter:
--   - esfera: federal, estadual ou municipal. NULL = vale pra todas (é como a
--     linha de 03/12 continua funcionando até ele separar);
--   - oferta_min_pct / oferta_max_pct: a faixa que se oferece ao credor.
--     Mínimo ≤ máximo ≤ teto da gestora (`percentual`). Os dois juntos ou
--     nenhum.
--
-- A unicidade e a trava do passado (041/042) passam a valer por LOA + esfera.
-- A faixa entra na lista do que não muda depois de usado em proposta: ela
-- define o preço tanto quanto o percentual.
--
-- O número 052 era da visibilidade entre brokers (ainda pendente); aquela
-- passa a ser a 053.
-- =============================================================================

ALTER TABLE public.fatores_loa
  ADD COLUMN esfera text,
  ADD COLUMN oferta_min_pct numeric(6,3),
  ADD COLUMN oferta_max_pct numeric(6,3);

ALTER TABLE public.fatores_loa
  ADD CONSTRAINT fatores_loa_esfera_valida
    CHECK (esfera IS NULL OR esfera IN ('federal', 'estadual', 'municipal')),
  ADD CONSTRAINT fatores_loa_faixa_oferta_valida
    CHECK (
      (oferta_min_pct IS NULL) = (oferta_max_pct IS NULL)
      AND (
        oferta_min_pct IS NULL
        OR (oferta_min_pct > 0 AND oferta_min_pct <= oferta_max_pct AND oferta_max_pct <= percentual)
      )
    );

COMMENT ON COLUMN public.fatores_loa.percentual IS
  'Teto: o percentual que a gestora paga. Não é o que se oferece ao credor (ver oferta_min_pct/oferta_max_pct).';
COMMENT ON COLUMN public.fatores_loa.esfera IS
  'federal, estadual ou municipal. NULL = vale para todas as esferas sem vigência própria.';
COMMENT ON COLUMN public.fatores_loa.oferta_min_pct IS
  'Primeira oferta ao credor (% sobre a base). O estagiário negocia entre o mínimo e o máximo.';
COMMENT ON COLUMN public.fatores_loa.oferta_max_pct IS
  'Oferta máxima ao credor. Nunca acima do teto da gestora.';

ALTER TABLE public.fatores_loa DROP CONSTRAINT fatores_loa_unico_por_vigencia;
ALTER TABLE public.fatores_loa
  ADD CONSTRAINT fatores_loa_unico_por_vigencia
    UNIQUE NULLS NOT DISTINCT (loa_ano, esfera, vigente_desde);

DROP INDEX IF EXISTS public.idx_fatores_loa_busca;
CREATE INDEX idx_fatores_loa_busca
  ON public.fatores_loa (loa_ano, esfera, vigente_desde DESC);

CREATE OR REPLACE FUNCTION public.fatores_loa_nao_reescreve_passado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_ultima date;
BEGIN
  SELECT max(vigente_desde) INTO v_ultima
  FROM fatores_loa
  WHERE loa_ano = NEW.loa_ano
    AND esfera IS NOT DISTINCT FROM NEW.esfera
    AND (TG_OP = 'INSERT' OR id <> NEW.id);

  IF v_ultima IS NOT NULL AND NEW.vigente_desde < v_ultima THEN
    RAISE EXCEPTION
      'Não dá pra criar vigência em % para a LOA %: já existe uma a partir de %. O percentual do passado não muda, senão uma proposta já feita passaria a ser explicada por um número que não foi o usado.',
      NEW.vigente_desde, NEW.loa_ano, v_ultima
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.percentual, NEW.base, NEW.loa_ano, NEW.vigente_desde, NEW.esfera,
        NEW.oferta_min_pct, NEW.oferta_max_pct)
         IS DISTINCT FROM (OLD.percentual, OLD.base, OLD.loa_ano, OLD.vigente_desde, OLD.esfera,
        OLD.oferta_min_pct, OLD.oferta_max_pct)
       AND EXISTS (SELECT 1 FROM operacoes WHERE fator_loa_id = OLD.id)
    THEN
      RAISE EXCEPTION
        'O percentual da LOA % a partir de % já foi usado em proposta e não pode mais ser alterado. Para mudar o preço, cadastre uma nova vigência.',
        OLD.loa_ano, OLD.vigente_desde
        USING ERRCODE = 'check_violation';
    END IF;

    NEW.criado_por := OLD.criado_por;
    NEW.created_at := OLD.created_at;
    NEW.atualizado_por := auth.uid();
    NEW.atualizado_em := now();
  END IF;

  RETURN NEW;
END;
$$;
