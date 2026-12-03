-- =============================================================================
-- 057 · Robô do Diário + observação no Banco de processos
--
-- Por quê: na reunião de 03/12/2026 o Renato pediu que a plataforma levante
-- sozinha os processos do Diário (comunica.pje.jus.br: palavra "precatório",
-- todos os tribunais), ~50 mil por semana, e que a lista tenha uma coluna de
-- observação. O robô (lib/djen/coleta-banco.ts) busca tribunal por tribunal,
-- porque a API devolve no máximo 10.000 publicações por consulta.
--
-- 1. diario_coletas: uma linha por (dia, tribunal) que o robô tem que buscar.
--    É a fila dele (pendente → rodando → feito | erro) e o registro do que
--    trouxe; a tela do banco lê daqui o "o que chegou esta noite".
-- 2. prospeccao_precatorios: observação livre da gestão (texto, quem, quando)
--    e índice por data de chegada (filtro "Chegaram: hoje / ontem / semana").
--
-- O robô grava com a service role; usuário não escreve na fila.
-- =============================================================================

CREATE TABLE public.diario_coletas (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  dia           date        NOT NULL,
  tribunal      text        NOT NULL,
  status        text        NOT NULL DEFAULT 'pendente'
                            CHECK (status IN ('pendente', 'rodando', 'feito', 'erro')),
  publicacoes   integer,
  processos     integer,
  novos         integer,
  descartados   jsonb,
  cortado       boolean     NOT NULL DEFAULT false,
  erro          text,
  iniciado_em   timestamptz,
  terminado_em  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dia, tribunal)
);

COMMENT ON TABLE public.diario_coletas IS
  'Fila e registro do robô que busca "precatório" no Diário (DJEN) por dia e tribunal e alimenta o Banco de processos.';
COMMENT ON COLUMN public.diario_coletas.cortado IS
  'O Diário tinha 10.000 publicações ou mais (teto da API): a busca não viu tudo daquele tribunal no dia.';

CREATE INDEX idx_diario_coletas_pendentes ON public.diario_coletas (dia, tribunal)
  WHERE status = 'pendente';

ALTER TABLE public.diario_coletas ENABLE ROW LEVEL SECURITY;

-- Só a gestão vê a fila (o Banco de processos é da gestão).
CREATE POLICY diario_coletas_select ON public.diario_coletas FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'gestao'));

ALTER TABLE public.prospeccao_precatorios
  ADD COLUMN observacao     text,
  ADD COLUMN observacao_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  ADD COLUMN observacao_em  timestamptz;

COMMENT ON COLUMN public.prospeccao_precatorios.observacao IS
  'Anotação livre da gestão sobre o processo (pedido do Renato em 03/12/2026).';

CREATE INDEX idx_prospeccao_created_at ON public.prospeccao_precatorios (created_at DESC);
CREATE INDEX idx_prospeccao_numero_processo ON public.prospeccao_precatorios (numero_processo);
