-- =============================================================================
-- 068 · Autos do processo: o PDF que o advogado coloca e o rascunho do parecer
--
-- Por quê: o advogado baixa os autos com o acesso dele e envia o PDF; a IA lê e
-- escreve o rascunho do parecer; ele corrige e aprova (Renato e Mateo, 18/12).
--
-- Só cria coisa nova: uma tabela e um lugar privado para os PDFs. Não altera
-- nem apaga nada que já existe.
-- =============================================================================

-- 1. Uma linha por envio. Ligada ao número do processo, e não à operação: o que
--    foi lido no Banco aparece na operação quando ela existir.
CREATE TABLE public.autos_leituras (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_processo  text NOT NULL CHECK (numero_processo ~ '^[0-9]{20}$'),
  -- [{ nome, caminho, bytes }]
  arquivos         jsonb NOT NULL,
  paginas          integer,
  status           text NOT NULL CHECK (status IN ('enviando', 'lendo', 'pronto', 'erro')),
  erro             text,
  -- Pontos, provas, avisos e rascunho (formato em lib/autos/schema.ts).
  resultado        jsonb,
  modelo           text,
  custo_usd        numeric(10,5) NOT NULL DEFAULT 0 CHECK (custo_usd >= 0),
  enviado_por      uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  lida_em          timestamptz,
  -- O que o advogado decidiu, com o texto dele.
  parecer_decisao  text CHECK (parecer_decisao IN ('aprovado', 'reprovado')),
  parecer_texto    text,
  revisado_por     uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  revisado_em      timestamptz,
  CONSTRAINT autos_pronto_tem_resultado CHECK (status <> 'pronto' OR resultado IS NOT NULL),
  CONSTRAINT autos_parecer_completo CHECK (
    (parecer_decisao IS NULL) = (parecer_texto IS NULL)
    AND (parecer_decisao IS NULL) = (revisado_em IS NULL)
  )
);

CREATE INDEX autos_leituras_processo_idx
  ON public.autos_leituras (numero_processo, created_at DESC);
CREATE INDEX autos_leituras_dia_idx ON public.autos_leituras (lida_em);

COMMENT ON TABLE public.autos_leituras IS
  'Autos que o advogado enviou, o rascunho de parecer da IA e a decisão do advogado.';

ALTER TABLE public.autos_leituras ENABLE ROW LEVEL SECURITY;

-- Só admin, gestão e jurídico veem. Broker, comercial e parceiro não.
CREATE POLICY autos_leituras_select ON public.autos_leituras
  FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'gestao', 'juridico'));

-- Sem policy de escrita: só o servidor grava, depois de conferir o perfil.
REVOKE ALL ON public.autos_leituras FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.autos_leituras FROM authenticated;

-- 2. Lugar privado dos PDFs, até 50 MB cada. Sem policy: ninguém acessa direto,
--    o servidor assina cada envio e cada abertura.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('autos', 'autos', false, 52428800, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;
