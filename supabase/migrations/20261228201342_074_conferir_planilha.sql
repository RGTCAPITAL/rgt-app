-- =============================================================================
-- 074 · Conferir planilha: quais precatórios da lista já foram vendidos
--
-- Por quê: o Renato manda listas de precatórios e pergunta quem já vendeu
-- (28/12/2026). Em Alagoas a venda sai no Diário, no número do precatório. A
-- pessoa sobe a planilha e a plataforma confere um por um, de graça.
-- Desenho: RGT-OS/knowledge/conferir-planilha-2026-12-28.md.
--
-- 1. Três tabelas novas: a conferência, as linhas dela e a "vez" (o Diário
--    aceita umas 18 consultas por minuto, então só um servidor consulta por vez).
-- 2. precatorio_vendas: o que o Diário disse de cada precatório, pelo número. O
--    Banco olha aqui, então vale também para o processo que entrar nele depois.
-- 3. distribuir_processos passa a recusar o que o credor já vendeu.
-- 4. Um tipo novo de aviso no sino: 'conferencia_pronta'.
-- 5. Um relógio no banco (pg_cron + pg_net): enquanto houver conferência
--    andando, chama a plataforma a cada minuto. Assim uma lista de 3 horas
--    termina com a página fechada. Precisa de dois segredos no Vault:
--    'rgt_app_url' (https://app.rgtcapital.com.br) e 'rgt_cron_secret' (o mesmo
--    CRON_SECRET da Vercel). Sem eles nada quebra: só anda com a página aberta.
--
-- Não altera nem apaga dado que já existe. Broker e parceiro externo não veem
-- nada disto e continuam como estão. Até ser aplicada, o botão "Conferir
-- planilha" não aparece.
--
-- Para desfazer, nesta ordem:
--   1. recriar distribuir_processos como na 060 (ela lê precatorio_vendas);
--   2. select cron.unschedule(jobid) from cron.job where jobname = 'conferencias';
--   3. drop das tabelas conferencia_itens, conferencias, conferencia_vez e
--      precatorio_vendas, e só depois das funções conferencia_*;
--   4. tirar os avisos 'conferencia_pronta' e voltar o CHECK da 073.
-- =============================================================================

set local lock_timeout = '5s';

-- 1. Tabelas ------------------------------------------------------------------

create table public.conferencias (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (char_length(nome) between 1 and 200),
  -- Os títulos das colunas da planilha, na ordem, para devolver o Excel preenchido.
  colunas       text[] not null default '{}',
  -- 'montando': as linhas ainda estão subindo. Só anda depois de 'andando'.
  status        text not null default 'montando' check (status in ('montando', 'andando', 'pronta')),
  criado_por    uuid references public.usuarios(id) on delete set null,
  created_at    timestamptz not null default now(),
  concluida_em  timestamptz
);
comment on table public.conferencias is
  'Listas de precatórios que alguém subiu para saber quais já foram vendidos.';

create table public.conferencia_itens (
  id                 uuid primary key default gen_random_uuid(),
  conferencia_id     uuid not null references public.conferencias(id) on delete cascade,
  ordem              integer not null,
  -- 20 dígitos do precatório. Pode repetir: precatório parcelado tem uma linha por ano.
  numero             text not null check (numero ~ '^[0-9]{20}$'),
  origem             text,
  valor              numeric(16,2),
  orcamento          integer,
  natureza           text,
  original           jsonb not null default '[]'::jsonb,

  status             text not null default 'pendente' check (status in ('pendente', 'feito', 'erro')),
  tentativas         smallint not null default 0,
  consultado_em      timestamptz,

  -- O que o Diário disse. Nomes em app/lib/conferencia/tipos.ts.
  situacao           text check (situacao in (
    'livre', 'so_advogado', 'em_analise', 'credor_vendeu', 'conferir', 'sem_publicacao', 'outro_tribunal')),
  motivo             text,
  credor             text,
  devedor            text,
  esfera             text,
  vendas             jsonb not null default '[]'::jsonb,
  pct_credor         numeric(6,2),
  pct_outros         numeric(6,2),
  avisos             text[] not null default '{}',
  publicacoes        integer,
  ultima_publicacao  date,
  trecho             text,
  trecho_em          date,
  advogado_nome      text,
  advogado_oab       text,
  -- Códigos de lib/djen/red-flags.ts, já sem os de venda (quem decide a venda é a situação).
  alertas            text[] not null default '{}',

  -- Linha do Banco que nasceu daqui, ou que já existia com esse precatório.
  prospeccao_id      uuid references public.prospeccao_precatorios(id) on delete set null,
  constraint conferencia_item_feito_tem_situacao check ((status = 'feito') = (situacao is not null)),
  unique (conferencia_id, ordem)
);
create index conferencia_itens_pendentes_idx
  on public.conferencia_itens (conferencia_id, tentativas, ordem) where status = 'pendente';
create index conferencia_itens_numero_idx on public.conferencia_itens (numero);
create index conferencia_itens_situacao_idx on public.conferencia_itens (conferencia_id, situacao);
create index conferencia_itens_prospeccao_idx
  on public.conferencia_itens (prospeccao_id) where prospeccao_id is not null;
comment on table public.conferencia_itens is
  'Uma linha da planilha conferida: o precatório e o que o Diário diz de venda.';

-- Uma linha só: quem está consultando o Diário agora e até quando a vez vale.
create table public.conferencia_vez (
  id    smallint primary key default 1 check (id = 1),
  dono  uuid,
  ate   timestamptz not null default 'epoch'
);
insert into public.conferencia_vez default values;

alter table public.conferencias enable row level security;
alter table public.conferencia_itens enable row level security;
alter table public.conferencia_vez enable row level security;

create policy conferencias_select on public.conferencias
  for select to authenticated using ((select public.get_user_role()) in ('admin', 'gestao'));
create policy conferencia_itens_select on public.conferencia_itens
  for select to authenticated using ((select public.get_user_role()) in ('admin', 'gestao'));
-- Sem política de escrita: só o servidor grava, depois de conferir a pessoa.
-- conferencia_vez não tem política nenhuma: ninguém logado enxerga.
revoke all on public.conferencias, public.conferencia_itens, public.conferencia_vez from anon;
revoke all on public.conferencia_vez from authenticated;
revoke insert, update, delete, truncate on public.conferencias, public.conferencia_itens from authenticated;
-- Por escrito: desde 30/10/2026 o Supabase não dá mais permissão sozinho a tabela nova.
grant select on public.conferencias, public.conferencia_itens to authenticated;
grant select, insert, update, delete
  on public.conferencias, public.conferencia_itens, public.conferencia_vez to service_role;

-- 2. O que se sabe de venda, por número de precatório ------------------------------
create table public.precatorio_vendas (
  numero        text primary key check (numero ~ '^[0-9]{20}$'),
  situacao      text not null check (situacao in (
    'livre', 'so_advogado', 'em_analise', 'credor_vendeu', 'conferir', 'sem_publicacao')),
  -- Uma frase para o painel do Banco.
  resumo        text,
  conferida_em  timestamptz not null default now()
);
comment on table public.precatorio_vendas is
  'O que o Diário disse de venda na última conferência de cada precatório. credor_vendeu não pode ser distribuído.';
alter table public.precatorio_vendas enable row level security;
create policy precatorio_vendas_select on public.precatorio_vendas
  for select to authenticated using ((select public.get_user_role()) in ('admin', 'gestao'));
revoke all on public.precatorio_vendas from anon;
revoke insert, update, delete, truncate on public.precatorio_vendas from authenticated;
-- distribuir_processos roda com o login da gestão e lê esta tabela.
grant select on public.precatorio_vendas to authenticated;
grant select, insert, update, delete on public.precatorio_vendas to service_role;

-- 3. Funções do servidor ---------------------------------------------------------

-- Os próximos a consultar, da conferência com menos linhas faltando: a lista de
-- 20 não espera 3 horas atrás da de 2.800. Maiores valores primeiro.
create function public.conferencia_proximos(p_quantos integer)
returns table (id uuid, conferencia_id uuid, numero text, tentativas smallint)
language sql stable set search_path = ''
as $$
  with vez as (
    select i.conferencia_id
      from public.conferencia_itens i
      join public.conferencias c on c.id = i.conferencia_id and c.status = 'andando'
     where i.status = 'pendente'
     group by i.conferencia_id
     order by count(*), i.conferencia_id
     limit 1
  )
  select i.id, i.conferencia_id, i.numero, i.tentativas
    from public.conferencia_itens i join vez on vez.conferencia_id = i.conferencia_id
   where i.status = 'pendente'
   order by i.tentativas, i.valor desc nulls last, i.ordem
   limit least(greatest(p_quantos, 1), 50);
$$;

-- Guarda o que o Diário disse de um precatório: em todas as linhas que esperam
-- por ele e em precatorio_vendas, onde o Banco olha.
create function public.conferencia_gravar(p_numero text, p jsonb)
returns integer
language plpgsql set search_path = ''
as $$
declare
  v_linhas integer;
  v_antes  public.precatorio_vendas;
begin
  -- Venda que o Diário já mostrou não some porque hoje ele respondeu vazio: a
  -- lista nova diz o mesmo que o Banco.
  if p->>'situacao' = 'sem_publicacao' then
    select * into v_antes from public.precatorio_vendas v
     where v.numero = p_numero and v.situacao = 'credor_vendeu';
    if found then
      p := p || jsonb_build_object(
        'situacao', 'credor_vendeu',
        'motivo', concat_ws(' ', v_antes.resumo, 'Visto no Diário em '
          || to_char(v_antes.conferida_em at time zone 'America/Maceio', 'DD/MM/YYYY') || '.'));
    end if;
  end if;

  update public.conferencia_itens i
     set status = 'feito',
         consultado_em = now(),
         situacao = p->>'situacao',
         motivo = p->>'motivo',
         credor = p->>'credor',
         devedor = p->>'devedor',
         esfera = p->>'esfera',
         vendas = coalesce(p->'vendas', '[]'::jsonb),
         pct_credor = (p->>'pct_credor')::numeric,
         pct_outros = (p->>'pct_outros')::numeric,
         avisos = array(select jsonb_array_elements_text(coalesce(p->'avisos', '[]'::jsonb))),
         publicacoes = (p->>'publicacoes')::integer,
         ultima_publicacao = (p->>'ultima_publicacao')::date,
         trecho = p->>'trecho',
         trecho_em = (p->>'trecho_em')::date,
         advogado_nome = p->>'advogado_nome',
         advogado_oab = p->>'advogado_oab',
         alertas = array(select jsonb_array_elements_text(coalesce(p->'alertas', '[]'::jsonb)))
   where i.numero = p_numero and i.status <> 'feito';
  get diagnostics v_linhas = row_count;

  if v_antes.numero is null then
    insert into public.precatorio_vendas (numero, situacao, resumo)
    values (p_numero, p->>'situacao', p->>'resumo')
    on conflict (numero) do update
       set situacao = excluded.situacao, resumo = excluded.resumo, conferida_em = now();
  end if;

  return v_linhas;
end;
$$;

-- Fecha as que não têm mais linha esperando e devolve quais fechou agora: cada
-- uma sai daqui uma vez só, então o aviso do sino também é um só.
create function public.conferencia_fechar_prontas()
returns table (id uuid, nome text, criado_por uuid)
language sql set search_path = ''
as $$
  update public.conferencias c
     set status = 'pronta', concluida_em = now()
   where c.status = 'andando'
     and not exists (
       select 1 from public.conferencia_itens i
        where i.conferencia_id = c.id and i.status = 'pendente')
  returning c.id, c.nome, c.criado_por;
$$;

revoke all on function public.conferencia_proximos(integer) from public, anon, authenticated;
revoke all on function public.conferencia_gravar(text, jsonb) from public, anon, authenticated;
revoke all on function public.conferencia_fechar_prontas() from public, anon, authenticated;
grant execute on function public.conferencia_proximos(integer) to service_role;
grant execute on function public.conferencia_gravar(text, jsonb) to service_role;
grant execute on function public.conferencia_fechar_prontas() to service_role;

-- 4. Funções da tela --------------------------------------------------------------

-- Quantas linhas e quanto dinheiro em cada situação. Roda com a permissão de quem
-- pede (RLS). 'pendente' e 'erro' entram com o próprio nome. As duas últimas
-- colunas são o que ainda dá para mandar ao Banco: com nome e fora dele.
create function public.conferencia_resumo(p_ids uuid[])
returns table (
  conferencia_id uuid, situacao text, qtd bigint, soma numeric, qtd_mandar bigint, soma_mandar numeric)
language sql stable set search_path = ''
as $$
  select i.conferencia_id, coalesce(i.situacao, i.status), count(*), coalesce(sum(i.valor), 0),
         count(*) filter (where i.prospeccao_id is null and nullif(trim(i.credor), '') is not null),
         coalesce(sum(i.valor) filter (
           where i.prospeccao_id is null and nullif(trim(i.credor), '') is not null), 0)
    from public.conferencia_itens i
   where i.conferencia_id = any(p_ids)
   group by 1, 2;
$$;
revoke all on function public.conferencia_resumo(uuid[]) from public, anon;
grant execute on function public.conferencia_resumo(uuid[]) to authenticated, service_role;

-- Manda para o Banco os que dá para comprar do credor. Um processo por
-- precatório: o parcelado (uma linha por ano) soma as parcelas. Quem já está no
-- Banco não duplica: só ganha o nome do credor, se estiver sem. Se uma lista mais
-- nova já mostrou venda, a lista velha não manda.
create function public.conferencia_mandar_banco(p_conferencia uuid, p_situacoes text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_lote      text := 'conferida_' || left(p_conferencia::text, 8);
  v_novos     integer;
  v_estavam   integer;
  v_mudaram   integer;
  v_sem_nome  integer;
begin
  if coalesce(public.get_user_role(), '') not in ('admin', 'gestao') then
    raise exception 'Só a gestão manda para o Banco' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(cardinality(p_situacoes), 0) = 0 or not p_situacoes <@ array['livre', 'so_advogado'] then
    raise exception 'Só vai para o Banco o que o credor ainda não vendeu' using errcode = 'check_violation';
  end if;
  -- Dois cliques ao mesmo tempo: o segundo espera e não acha mais nada para mandar.
  perform 1 from public.conferencias c where c.id = p_conferencia for update;
  if not found then
    raise exception 'Conferência não encontrada' using errcode = 'no_data_found';
  end if;

  with mudaram as (
    update public.conferencia_itens i
       set situacao = v.situacao,
           motivo = 'Uma conferência mais nova mudou a resposta. ' || coalesce(v.resumo, '')
      from public.precatorio_vendas v
     where i.conferencia_id = p_conferencia and i.prospeccao_id is null
       and i.situacao = any(p_situacoes) and v.numero = i.numero
       and v.situacao not in ('livre', 'so_advogado', 'sem_publicacao')
    returning i.numero
  )
  select count(distinct numero) into v_mudaram from mudaram;

  select count(distinct i.numero) into v_sem_nome
    from public.conferencia_itens i
   where i.conferencia_id = p_conferencia and i.prospeccao_id is null
     and i.situacao = any(p_situacoes) and nullif(trim(i.credor), '') is null;

  -- Já estão no Banco (por este número, ou pela lista antiga com um precatório só).
  with querem as (
    select distinct on (i.numero) i.numero, i.credor
      from public.conferencia_itens i
     where i.conferencia_id = p_conferencia and i.prospeccao_id is null
       and i.situacao = any(p_situacoes) and nullif(trim(i.credor), '') is not null
     order by i.numero, i.ordem
  ), pares as (
    select q.numero, q.credor, b.id, b.status, b.created_at
      from querem q join public.prospeccao_precatorios b on b.numero_processo = q.numero
    union
    select q.numero, q.credor, b.id, b.status, b.created_at
      from querem q join public.prospeccao_precatorios b
        on left(regexp_replace(b.numero_precatorio, '\D', '', 'g'), 20) = q.numero
       and b.qtd_rps = 1 and b.numero_precatorio is not null
  ), achados as (
    select distinct on (numero) numero, credor, id
      from pares order by numero, (status = 'lead_criado') desc, created_at
  ), nomes as (
    update public.prospeccao_precatorios b
       set cedente_nome_provavel = trim(a.credor),
           -- O nome veio do Diário: sem isto a busca de nomes passaria por cima.
           judit_status = 'ok',
           judit_enriquecido_em = now(),
           status = case when b.status = 'importado' then 'enriquecido' else b.status end
      from achados a
     where b.id = a.id and nullif(trim(b.cedente_nome_provavel), '') is null
    returning b.id
  ), ligados as (
    update public.conferencia_itens i
       set prospeccao_id = a.id
      from achados a
     where i.conferencia_id = p_conferencia and i.numero = a.numero
    returning i.numero
  )
  select count(distinct numero) into v_estavam from ligados;

  with linhas as (
    -- Linha repetida não conta duas vezes no valor. Sem o ano, só é repetida a
    -- que é igual em tudo: parcelas do mesmo valor são linhas diferentes.
    select distinct i.numero, i.valor, i.orcamento,
           case when i.orcamento is null then i.original end
      from public.conferencia_itens i
     where i.conferencia_id = p_conferencia and i.prospeccao_id is null
       and i.situacao = any(p_situacoes) and nullif(trim(i.credor), '') is not null
  ), somas as (
    select l.numero, sum(l.valor) as valor, min(l.orcamento) as orcamento from linhas l group by l.numero
  ), um as (
    select distinct on (i.numero) i.*
      from public.conferencia_itens i
     where i.conferencia_id = p_conferencia and i.situacao = any(p_situacoes)
     order by i.numero, i.ordem
  ), novos as (
    insert into public.prospeccao_precatorios (
      numero_processo, numero_precatorio, tribunal, esfera, ente_devedor_nome, natureza_credito,
      tipo_requisicao, valor_face, vencimento_ano, fonte_lote, criado_por,
      cedente_nome_provavel, advogado_nome, advogado_oab, red_flags,
      judit_status, judit_enriquecido_em, status, observacao)
    select s.numero,
           regexp_replace(s.numero, '^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$', '\1-\2.\3.\4.\5.\6'),
           'TJAL', um.esfera, um.devedor, um.natureza, 'Precatório', s.valor, s.orcamento, v_lote, auth.uid(),
           trim(um.credor), um.advogado_nome, um.advogado_oab, um.alertas,
           'ok', um.consultado_em, 'enriquecido',
           case when nullif(trim(um.origem), '') is not null then 'Processo de origem: ' ||
             regexp_replace(um.origem, '^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$', '\1-\2.\3.\4.\5.\6') end
      from somas s join um on um.numero = s.numero
    on conflict (numero_processo, fonte_lote) do nothing
    returning id, numero_processo
  ), ligados as (
    update public.conferencia_itens i
       set prospeccao_id = n.id
      from novos n
     where i.conferencia_id = p_conferencia and i.numero = n.numero_processo
    returning 1
  )
  select count(*) into v_novos from novos;

  return jsonb_build_object('novos', v_novos, 'ja_estavam', v_estavam, 'sem_nome', v_sem_nome, 'mudaram', v_mudaram,
                            'lote', v_lote);
end;
$$;
revoke all on function public.conferencia_mandar_banco(uuid, text[]) from public, anon;
grant execute on function public.conferencia_mandar_banco(uuid, text[]) to authenticated;

-- 5. O que o credor já vendeu não vai para a pasta de ninguém ---------------------
-- Igual à 060, com uma conferência a mais (v_vendidos).
create or replace function public.distribuir_processos(
  p_ids   uuid[],
  p_donos uuid[],
  p_dia   date default null
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
DECLARE
  v_hoje      date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_dia       date := coalesce(p_dia, v_hoje);
  v_qtd       integer := coalesce(cardinality(p_ids), 0);
  v_achados   integer;
  v_fora      integer;
  v_sem_nome  integer;
  v_vendidos  integer;
  v_par       record;
  v_lead_id   uuid;
BEGIN
  IF coalesce(get_user_role(), '') NOT IN ('admin', 'gestao') THEN
    RAISE EXCEPTION 'Só a gestão distribui processos' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_qtd = 0 THEN
    RAISE EXCEPTION 'Nenhum processo selecionado' USING ERRCODE = 'check_violation';
  END IF;
  IF v_qtd <> coalesce(cardinality(p_donos), 0) THEN
    RAISE EXCEPTION 'Cada processo precisa de um dono' USING ERRCODE = 'check_violation';
  END IF;
  IF v_qtd > 500 THEN
    RAISE EXCEPTION 'No máximo 500 processos por vez' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_ids) x) <> v_qtd THEN
    RAISE EXCEPTION 'Processo repetido na seleção' USING ERRCODE = 'check_violation';
  END IF;
  IF v_dia < v_hoje OR v_dia > v_hoje + 7 THEN
    RAISE EXCEPTION 'Dia inválido: escolha entre hoje e os próximos 7 dias' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_donos) d
    WHERE NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = d AND u.ativo)
  ) THEN
    RAISE EXCEPTION 'Funcionário inexistente ou desativado' USING ERRCODE = 'check_violation';
  END IF;

  -- Trava as linhas: duas pessoas distribuindo ao mesmo tempo serializam, e a
  -- segunda enxerga o status já alterado pela primeira.
  PERFORM 1 FROM prospeccao_precatorios WHERE id = ANY(p_ids) FOR UPDATE;

  SELECT count(*),
         count(*) FILTER (WHERE status IN ('lead_criado', 'descartado')),
         count(*) FILTER (WHERE nullif(trim(cedente_nome_provavel), '') IS NULL),
         -- A lista antiga de Alagoas guarda o processo de origem e, quando ele tem
         -- um precatório só, o número dele ao lado (às vezes com dígitos no fim).
         count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM precatorio_vendas v
            WHERE v.situacao = 'credor_vendeu'
              AND v.numero IN (p.numero_processo, CASE WHEN p.qtd_rps = 1
                    THEN left(regexp_replace(p.numero_precatorio, '\D', '', 'g'), 20) END)))
    INTO v_achados, v_fora, v_sem_nome, v_vendidos
    FROM prospeccao_precatorios p
   WHERE id = ANY(p_ids);

  IF v_achados <> v_qtd THEN
    RAISE EXCEPTION 'Processo não encontrado ou sem permissão' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_fora > 0 THEN
    RAISE EXCEPTION '% processo(s) já foram pro CRM ou foram descartados. Atualize a página.', v_fora
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_sem_nome > 0 THEN
    RAISE EXCEPTION '% processo(s) sem nome do credor: não dá pra criar o credor no CRM.', v_sem_nome
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_vendidos > 0 THEN
    RAISE EXCEPTION '% processo(s) que o credor já vendeu: tire da seleção.', v_vendidos
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_par IN
    SELECT t.id, t.dono FROM unnest(p_ids, p_donos) WITH ORDINALITY AS t(id, dono, ord) ORDER BY t.ord
  LOOP
    INSERT INTO leads (
      nome, cpf_cnpj, origem, status, dono_id,
      numero_processo, valor_processo, ente_devedor, fonte_referencia, data_captura,
      distribuido_em, distribuido_por, distribuido_para
    )
    SELECT trim(p.cedente_nome_provavel), p.cedente_cpf_provavel, 'lista_processual', 'novo', v_par.dono,
           p.numero_processo, p.valor_face, p.ente_devedor_nome, format('Banco de processos %s', p.tribunal), now(),
           now(), auth.uid(), v_dia
      FROM prospeccao_precatorios p
     WHERE p.id = v_par.id
    RETURNING id INTO v_lead_id;

    UPDATE prospeccao_precatorios
       SET status = 'lead_criado',
           lead_id = v_lead_id,
           responsavel_id = v_par.dono
     WHERE id = v_par.id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sem permissão para atualizar o processo' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END LOOP;

  RETURN v_qtd;
END;
$$;

-- 6. Aviso novo no sino -------------------------------------------------------------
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
    'certidoes_prontas',
    'conferencia_pronta'
  ));

-- 7. O relógio ------------------------------------------------------------------------
-- Só existe enquanto há conferência andando: nasce com a primeira e se desliga
-- sozinho depois da última.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

create function public.conferencia_tocar()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_url     text;
  v_segredo text;
begin
  if not exists (select 1 from public.conferencias where status = 'andando') then
    perform cron.unschedule('conferencias');
    -- Uma lista pode ter começado neste instante: sem isto ela ficaria sem relógio.
    if exists (select 1 from public.conferencias where status = 'andando') then
      perform cron.schedule('conferencias', '* * * * *', 'select public.conferencia_tocar()');
    end if;
    return;
  end if;
  -- Já tem um servidor consultando: ele mesmo continua.
  if exists (select 1 from public.conferencia_vez where ate > now()) then
    return;
  end if;
  -- btrim: colado no painel, o segredo costuma trazer um Enter no fim.
  select btrim(decrypted_secret, E' \t\r\n') into v_url from vault.decrypted_secrets where name = 'rgt_app_url';
  select btrim(decrypted_secret, E' \t\r\n') into v_segredo from vault.decrypted_secrets where name = 'rgt_cron_secret';
  if v_url is null or v_segredo is null then
    return;
  end if;
  perform net.http_post(
    url := v_url || '/api/cron/conferencias',
    headers := jsonb_build_object('authorization', 'Bearer ' || v_segredo, 'content-type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

create function public.conferencia_ligar_relogio()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform cron.schedule('conferencias', '* * * * *', 'select public.conferencia_tocar()');
  return null;
end;
$$;
revoke all on function public.conferencia_tocar() from public, anon, authenticated;
revoke all on function public.conferencia_ligar_relogio() from public, anon, authenticated;

create trigger conferencias_ligar_relogio
  after insert or update of status on public.conferencias
  for each row when (new.status = 'andando')
  execute function public.conferencia_ligar_relogio();
