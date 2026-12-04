-- =============================================================================
-- 058 · Resumo do Banco de processos calculado no banco
--
-- Por quê: a tela buscava linhas e somava/listava no app, mas o Supabase
-- devolve no máximo 1.000 linhas por consulta. Com ~10 mil processos (teste do
-- robô do Diário em 04/12/2026) o filtro de tribunal mostrava 9 de 55, o de
-- devedor 44 de 246, e a soma em R$ só fechava por sorte.
--
-- SECURITY INVOKER: roda com a permissão de quem chama, a RLS continua valendo.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.resumo_banco_processos()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total',       (SELECT count(*) FROM prospeccao_precatorios),
    'novos_7d',    (SELECT count(*) FROM prospeccao_precatorios WHERE created_at >= now() - interval '7 days'),
    'com_valor',   (SELECT count(*) FROM prospeccao_precatorios WHERE valor_face IS NOT NULL),
    'soma_valor',  (SELECT coalesce(sum(valor_face), 0) FROM prospeccao_precatorios),
    'com_oficio',  (SELECT count(*) FROM prospeccao_precatorios WHERE red_flags && ARRAY['X1','X4']),
    'prontos',     (SELECT count(*) FROM prospeccao_precatorios
                     WHERE status IN ('importado','enriquecido','em_prospeccao')
                       AND cedente_nome_provavel IS NOT NULL
                       AND NOT red_flags && ARRAY['1','1a','1b','1c','2','3a','4','8']),
    'tribunais',   (SELECT coalesce(jsonb_agg(jsonb_build_object('nome', tribunal, 'qtd', n) ORDER BY tribunal), '[]'::jsonb)
                     FROM (SELECT tribunal, count(*) n FROM prospeccao_precatorios GROUP BY tribunal) t),
    'devedores',   (SELECT coalesce(jsonb_agg(jsonb_build_object('nome', d, 'qtd', n) ORDER BY n DESC, d), '[]'::jsonb)
                     FROM (SELECT ente_devedor_nome d, count(*) n FROM prospeccao_precatorios
                           WHERE ente_devedor_nome IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 500) x)
  );
$$;

COMMENT ON FUNCTION public.resumo_banco_processos() IS
  'Números, soma de valor e listas (tribunais, devedores) da tela Banco de processos, calculados no banco.';

GRANT EXECUTE ON FUNCTION public.resumo_banco_processos() TO authenticated;
