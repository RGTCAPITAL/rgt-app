-- =============================================================================
-- 073 · Certidões do cedente que a plataforma puxa sozinha
--
-- Por quê: na DD fiscal o estagiário tirava as certidões uma a uma nos sites
-- dos órgãos. Agora clica em "Puxar certidões" e os PDFs caem em Documentos.
-- Teste e desenho: RGT-OS/knowledge/automatizar-dd-e-cpf-2026-12-24.md.
--
-- 1. Uma tabela nova: cada consulta feita, o que o órgão respondeu e até quando
--    vale. A linha nasce ANTES do pedido e só pode haver uma em andamento por
--    certidão da operação: dois cliques nunca pagam duas vezes.
-- 2. Um tipo novo de aviso no sino: 'certidoes_prontas'.
--
-- Não altera nem apaga dado nenhum que já existe. Até ser aplicada, o botão não
-- aparece e a tela segue como é hoje.
--
-- Para desfazer: drop table public.certidao_consultas; e recriar o CHECK da 071
-- depois de tirar os avisos 'certidoes_prontas'.
-- =============================================================================

set local lock_timeout = '5s';

create table public.certidao_consultas (
  id               uuid primary key default gen_random_uuid(),
  operacao_id      uuid not null references public.operacoes(id) on delete cascade,
  -- As que saíram do mesmo clique: o aviso do sino é um só por clique.
  lote             uuid not null,
  -- Nomes em app/lib/certidoes/tipos.ts.
  consulta         text not null check (consulta in (
    'federal_civel', 'federal_criminal', 'trabalhista', 'tributos_federais', 'tributos_estaduais')),
  uf               text not null check (uf ~ '^[A-Z]{2}$'),
  fornecedor       text not null default 'directdata',
  -- Número do pedido no fornecedor: com ele, buscar a resposta é de graça.
  uid              text,
  status           text not null check (status in (
    'reservada', 'esperando', 'guardando', 'pronta', 'falhou')),
  resultado        text check (resultado in ('limpa', 'conferir', 'pendencia')),
  -- Frase nossa, sem CPF. O texto do órgão fica só no PDF.
  resumo           text,
  detalhes         jsonb not null default '[]'::jsonb,
  processos_total  integer,
  codigo           text,
  emitida_em       date,
  valida_ate       date,
  -- documentos.id dos PDFs guardados. Sem FK: apagar o PDF não apaga a resposta.
  documento_ids    uuid[] not null default '{}',
  erro             text,
  custo_brl        numeric(8,2) not null default 0 check (custo_brl >= 0),
  criado_por       uuid references public.usuarios(id) on delete set null,
  created_at       timestamptz not null default now(),
  verificada_em    timestamptz,
  -- Demorou demais e o "Tentar de novo" foi procurar a resposta já paga (uma vez só).
  reaberta_em      timestamptz,
  concluida_em     timestamptz,
  avisado_em       timestamptz,
  constraint certidao_pronta_tem_resultado check ((status = 'pronta') = (resultado is not null))
);

create unique index certidao_consultas_uma_por_vez
  on public.certidao_consultas (operacao_id, consulta)
  where status in ('reservada', 'esperando', 'guardando');
create index certidao_consultas_operacao_idx
  on public.certidao_consultas (operacao_id, created_at desc);
create index certidao_consultas_lote_idx on public.certidao_consultas (lote);
create index certidao_consultas_dia_idx on public.certidao_consultas (created_at);

comment on table public.certidao_consultas is
  'Certidões do cedente puxadas pela plataforma: o que o órgão respondeu e até quando vale.';

alter table public.certidao_consultas enable row level security;

-- Vê quem vê a operação. O parceiro externo (broker) fica como hoje: sem isto.
create policy certidao_consultas_select on public.certidao_consultas
  for select to authenticated
  using (
    public.get_user_role() in ('admin', 'gestao', 'juridico', 'comercial')
    and exists (select 1 from public.operacoes o where o.id = certidao_consultas.operacao_id)
  );

-- Sem política de escrita: só o servidor grava, depois de conferir a pessoa.
revoke all on public.certidao_consultas from anon;
revoke insert, update, delete, truncate on public.certidao_consultas from authenticated;

-- Aviso novo no sino -------------------------------------------------------------
alter table public.notificacoes drop constraint notificacoes_tipo_check;
alter table public.notificacoes add constraint notificacoes_tipo_check
  check (tipo in (
    'comentario_novo',
    'etapa_mudou',
    'aceite_registrado',
    'tarefa_nova',
    'ente_regime_especial',
    'whatsapp',
    'processo_andou',
    'pasta_nova',
    'operacao_nova',
    'certidoes_prontas'
  ));
