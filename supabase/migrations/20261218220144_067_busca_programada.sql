-- =============================================================================
-- 067 · Busca programada + o que a olhada grátis descobriu
--
-- Por quê: o Renato quer programar o levantamento ("INSS, auxílio-acidente,
-- toda sexta à noite, 2.000 processos"), ver o resultado por cima e aprovar os
-- bons. O Banco não guarda o assunto do processo, e o que a olhada grátis vê
-- no Diário fica só na memória do computador.
--
-- Só acrescenta: 3 tabelas novas e 4 colunas vazias no Banco de processos.
-- Não altera nem apaga nada que já existe.
-- =============================================================================

-- 1. O que a olhada grátis viu no histórico do processo no Diário.
--    Nulo em olhada_em = ainda não olhado. assuntos vazio = o texto não diz.
ALTER TABLE public.prospeccao_precatorios
  ADD COLUMN assuntos      text[],
  ADD COLUMN olhada_nivel  smallint CHECK (olhada_nivel BETWEEN 1 AND 3),
  ADD COLUMN olhada_motivo text,
  ADD COLUMN olhada_em     timestamptz;

COMMENT ON COLUMN public.prospeccao_precatorios.assuntos IS
  'Sobre o que é o processo, pelo texto do Diário (chaves em lib/djen/assunto.ts).';

CREATE INDEX idx_prospeccao_assuntos ON public.prospeccao_precatorios USING gin (assuntos);

-- 2. As buscas que a pessoa criou.
CREATE TABLE public.buscas_programadas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome        text NOT NULL CHECK (char_length(trim(nome)) BETWEEN 3 AND 80),
  -- Campos da tela (formato e validação em lib/busca-programada/busca.ts).
  campos      jsonb NOT NULL,
  ativa       boolean NOT NULL DEFAULT true,
  -- Nulo = não roda mais (era uma vez só e já rodou).
  proxima_em  timestamptz,
  criado_por  uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX buscas_programadas_proxima_idx ON public.buscas_programadas (proxima_em)
  WHERE ativa;

-- 3. Cada vez que uma busca rodou, com os números do cartão.
CREATE TABLE public.busca_execucoes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  busca_id      uuid NOT NULL REFERENCES public.buscas_programadas(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'rodando'
                CHECK (status IN ('rodando', 'feita', 'erro')),
  -- Por que parou: quantidade, limite de gasto, acabaram os processos.
  parou         text,
  erro          text,
  encontrados   integer NOT NULL DEFAULT 0,
  lidos         integer NOT NULL DEFAULT 0,
  vale_ligar    integer NOT NULL DEFAULT 0,
  gasto_usd     numeric(10,5) NOT NULL DEFAULT 0 CHECK (gasto_usd >= 0),
  iniciada_em   timestamptz NOT NULL DEFAULT now(),
  terminada_em  timestamptz
);

CREATE INDEX busca_execucoes_busca_idx ON public.busca_execucoes (busca_id, iniciada_em DESC);
-- A mesma busca nunca roda duas vezes ao mesmo tempo (gastaria em dobro).
CREATE UNIQUE INDEX busca_execucoes_uma_por_vez ON public.busca_execucoes (busca_id)
  WHERE status = 'rodando';

-- 4. Quais processos cada vez trouxe, para o botão "Ver os bons".
--    Excluir a busca apaga só esta ligação: o processo continua no Banco.
CREATE TABLE public.busca_processos (
  execucao_id    uuid NOT NULL REFERENCES public.busca_execucoes(id) ON DELETE CASCADE,
  prospeccao_id  uuid NOT NULL REFERENCES public.prospeccao_precatorios(id) ON DELETE CASCADE,
  PRIMARY KEY (execucao_id, prospeccao_id)
);

CREATE INDEX busca_processos_processo_idx ON public.busca_processos (prospeccao_id);

-- 5. Só administrador e gestão veem. Ninguém grava direto: só o servidor,
--    depois de conferir o perfil.
ALTER TABLE public.buscas_programadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.busca_execucoes    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.busca_processos    ENABLE ROW LEVEL SECURITY;

CREATE POLICY buscas_programadas_select ON public.buscas_programadas
  FOR SELECT TO authenticated USING (public.get_user_role() IN ('admin', 'gestao'));
CREATE POLICY busca_execucoes_select ON public.busca_execucoes
  FOR SELECT TO authenticated USING (public.get_user_role() IN ('admin', 'gestao'));
CREATE POLICY busca_processos_select ON public.busca_processos
  FOR SELECT TO authenticated USING (public.get_user_role() IN ('admin', 'gestao'));

REVOKE ALL ON public.buscas_programadas, public.busca_execucoes, public.busca_processos FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
  ON public.buscas_programadas, public.busca_execucoes, public.busca_processos FROM authenticated;
