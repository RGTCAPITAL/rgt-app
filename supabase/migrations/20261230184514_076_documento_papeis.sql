-- =============================================================================
-- 076 · O que a plataforma viu no papel de cada certidão anexada à mão
--
-- Por quê: a certidão do Tribunal de Justiça e o Serasa são tirados no site e
-- anexados pelo estagiário, e ninguém conferia se o papel era do credor nem se
-- estava valendo. Agora a plataforma abre o PDF e confere com regras, sem IA e
-- sem custo (app/lib/certidoes/papel.ts).
--
-- Uma tabela nova, uma linha por arquivo. Não guarda o texto do papel nem CPF: só
-- as nossas frases e a data. Some junto com o arquivo (on delete cascade).
--
-- Vê quem vê a operação. O parceiro externo (broker) fica como hoje: sem isto.
-- Não altera nem apaga nada que existe. Até ser aplicada, a tela segue como é.
--
-- Para desfazer: drop table public.documento_papeis;
-- =============================================================================

set local lock_timeout = '5s';

create table public.documento_papeis (
  documento_id  uuid primary key references public.documentos(id) on delete cascade,
  operacao_id   uuid not null references public.operacoes(id) on delete cascade,
  -- false = é foto ou não abriu: ninguém conferiu nada.
  lido          boolean not null,
  -- Frases nossas, sem CPF. Vazio = nada a apontar.
  avisos        text[] not null default '{}',
  valida_ate    date,
  lido_em       timestamptz not null default now()
);

create index documento_papeis_operacao_idx on public.documento_papeis (operacao_id);

comment on table public.documento_papeis is
  'O que a plataforma conferiu no papel de cada certidão anexada à mão: de quem é e até quando vale.';

alter table public.documento_papeis enable row level security;

create policy documento_papeis_select on public.documento_papeis
  for select to authenticated
  using (
    (select public.get_user_role()) in ('admin', 'gestao', 'juridico', 'comercial')
    and exists (select 1 from public.operacoes o where o.id = documento_papeis.operacao_id)
  );

-- Sem política de escrita: só o servidor grava, depois de conferir a pessoa.
revoke all on public.documento_papeis from public, anon, authenticated;
grant select on public.documento_papeis to authenticated;
grant select, insert, update, delete on public.documento_papeis to service_role;
