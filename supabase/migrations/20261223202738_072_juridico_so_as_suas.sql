-- =============================================================================
-- 072 · O jurídico só vê as operações em que é o advogado, e não vê o Banco
--
-- Achados 1 e 1b do teste por perfil de 22/12/2026
-- (RGT-OS/knowledge/plano-pacote-4-2026-12-23.md).
--
-- Por quê: a tela já esconde, mas quem tinha o link ainda abria documentos,
-- preço e autos de operação de outro advogado. Aqui o banco também recusa.
-- Só tira acesso do jurídico; admin, gestão, comercial e broker ficam iguais.
--
-- ALTER POLICY de propósito: com nome errado dá erro. DROP IF EXISTS passaria
-- calado e a regra antiga continuaria valendo.
--
-- Documentos, tarefas, comentários, pareceres, etapas e os arquivos do Storage
-- já seguem a operação ("existe operação visível?"), então fecham junto.
--
-- Volta: os mesmos ALTER com 'juridico' de novo na lista, e apagar
-- operacoes_select_juridico_suas.
-- =============================================================================

set local lock_timeout = '5s';

-- Operações
alter policy "operacoes_select_admin_gestao_juridico" on public.operacoes
  using (public.get_user_role() in ('admin', 'gestao'));
alter policy "operacoes_select_admin_gestao_juridico" on public.operacoes
  rename to operacoes_select_admin_gestao;
create policy operacoes_select_juridico_suas on public.operacoes
  for select to authenticated
  using (public.get_user_role() = 'juridico' and juridico_id = auth.uid());

-- Autos: ligados ao número do processo, só dígitos.
alter policy autos_leituras_select on public.autos_leituras
  using (
    public.get_user_role() in ('admin', 'gestao')
    or (public.get_user_role() = 'juridico' and exists (
      select 1 from public.operacoes o
       where o.juridico_id = auth.uid()
         and regexp_replace(o.numero_processo, '\D', '', 'g') = autos_leituras.numero_processo)));

-- Consultas da Judit: sem operação é do Banco; com operação, segue a operação.
alter policy "dd_judit_select" on public.dd_judit_consultas
  using (case when operacao_id is null
    then public.get_user_role() in ('admin', 'gestao', 'broker')
    else exists (select 1 from public.operacoes o where o.id = dd_judit_consultas.operacao_id) end);
alter policy "dd_judit_insert" on public.dd_judit_consultas
  with check (criado_por = auth.uid() and (
    public.get_user_role() in ('admin', 'gestao')
    or (public.get_user_role() = 'juridico' and exists (
      select 1 from public.operacoes o
       where o.id = dd_judit_consultas.operacao_id and o.juridico_id = auth.uid()))));

-- Banco de processos e a análise da IA
alter policy "prospeccao_select_todos_operacionais" on public.prospeccao_precatorios
  using (public.get_user_role() in ('admin', 'gestao', 'broker'));
alter policy processo_triagens_select on public.processo_triagens
  using (public.get_user_role() in ('admin', 'gestao'));

-- Diário: o jurídico não traz processo, então também não grava.
alter policy djen_publicacoes_admin_gestao_juridico_insert on public.djen_publicacoes
  with check (public.get_user_role() in ('admin', 'gestao'));
alter policy djen_publicacoes_admin_gestao_juridico_update on public.djen_publicacoes
  using (public.get_user_role() in ('admin', 'gestao'))
  with check (public.get_user_role() in ('admin', 'gestao'));
alter policy djen_runs_admin_gestao_juridico_insert on public.djen_ingestao_runs
  with check (public.get_user_role() in ('admin', 'gestao'));
alter policy djen_runs_admin_gestao_juridico_update on public.djen_ingestao_runs
  using (public.get_user_role() in ('admin', 'gestao'))
  with check (public.get_user_role() in ('admin', 'gestao'));

-- Falha (e desfaz tudo) se sobrar regra ampla do jurídico nestas tabelas.
do $$
declare sobrou text;
begin
  select string_agg(tablename || '.' || policyname, ', ') into sobrou
    from pg_policies
   where schemaname = 'public'
     and tablename in ('operacoes', 'autos_leituras', 'dd_judit_consultas',
                       'prospeccao_precatorios', 'processo_triagens')
     and coalesce(qual, '') || coalesce(with_check, '') like '%juridico%'
     and coalesce(qual, '') || coalesce(with_check, '') not like '%juridico_id = auth.uid()%';
  if sobrou is not null then
    raise exception 'Jurídico ainda com acesso amplo em: %', sobrou;
  end if;
end $$;
