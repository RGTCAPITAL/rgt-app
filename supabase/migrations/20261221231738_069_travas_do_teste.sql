-- 069: travas achadas no teste da plataforma inteira (21/12/2026).
-- Relatório: RGT-OS/knowledge/teste-plataforma-2026-12-21.md
--
-- A tela já barrava tudo isto; o banco não. Quem entrasse pela API com o
-- próprio login (o que um usuário curioso faz pelo navegador) conseguia:
--   * comercial/broker: mudar etapa, preço, aceite e dono da própria operação;
--   * jurídico: mudar qualquer operação e dar parecer em operação de outro advogado;
--   * comercial e jurídico: ler CPF, telefones e parentes de todos os credores buscados;
--   * qualquer um, até sem login: mandar aviso para o sino de todos os admins;
--   * qualquer usuário: trocar o próprio nome e e-mail (o nome aparece no histórico);
--   * quem se cadastrasse sozinho: escolher o próprio perfil (o cadastro público
--     foi desligado no painel em 21/12; esta é a segunda trava).
-- E o estagiário não via o nome dos colegas, então não conseguia escolher o
-- advogado nem quem decide a compra.

-- ---------------------------------------------------------------------------
-- 1. Quem fez a mudança
-- As passagens da operação passam a gravar pelo servidor (service role), depois
-- de o código conferir a regra. Sem login no pedido, auth.uid() é nulo; o
-- servidor informa quem clicou em rgt.ator, que vale só naquela transação.
create or replace function public.ator_atual()
returns uuid
language sql
stable
as $$
  select coalesce(auth.uid(), nullif(current_setting('rgt.ator', true), '')::uuid)
$$;

-- Nome da etapa como a tela mostra (os avisos do sino traziam "due_diligence_juridica").
create or replace function public.rotulo_etapa(p text)
returns text
language sql
immutable
as $$
  select case p
    when 'precificacao' then 'Precificação'
    when 'aceite' then 'Aceite'
    when 'due_diligence_juridica' then 'DD Jurídica'
    when 'due_diligence_fiscal' then 'DD Fiscal'
    when 'analise_investimento' then 'Análise de investimento'
    when 'cartorio' then 'Cartório'
    when 'pagamento' then 'Pagamento'
    when 'finalizada' then 'Finalizada'
    when 'cancelada' then 'Cancelada'
    else p
  end
$$;

create or replace function public.log_etapa_operacao()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    insert into etapas_operacao (operacao_id, etapa, entrou_em, autorizado_por_id)
    values (new.id, new.etapa_atual, now(), public.ator_atual());
    return new;
  end if;

  if tg_op = 'UPDATE' and old.etapa_atual is distinct from new.etapa_atual then
    update etapas_operacao
       set saiu_em = now()
     where operacao_id = new.id and saiu_em is null;

    insert into etapas_operacao (operacao_id, etapa, entrou_em, autorizado_por_id)
    values (new.id, new.etapa_atual, now(), public.ator_atual());
  end if;

  return new;
end;
$$;

create or replace function public.notif_etapa_mudou()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  ator_nome text;
  ator_id uuid;
begin
  if old.etapa_atual is not distinct from new.etapa_atual then
    return new;
  end if;

  ator_id := public.ator_atual();
  select coalesce(u.nome, u.email) into ator_nome
    from public.usuarios u where u.id = ator_id;

  perform public.notificar_dono_e_gestao(
    new.id,
    'etapa_mudou',
    format('%s → %s',
      coalesce(new.numero_processo, 'Operação'),
      public.rotulo_etapa(new.etapa_atual::text)
    ),
    format('%s moveu a operação de %s para %s',
      coalesce(ator_nome, 'Alguém'),
      public.rotulo_etapa(old.etapa_atual::text),
      public.rotulo_etapa(new.etapa_atual::text)
    ),
    '/operacoes/' || new.id,
    ator_id
  );
  return new;
end;
$$;

create or replace function public.notif_aceite_registrado()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  ator_id uuid;
  ator_nome text;
  status_texto text;
begin
  if old.preco_aceito is not distinct from new.preco_aceito then
    return new;
  end if;

  if new.preco_aceito is null then
    return new;
  end if;

  ator_id := public.ator_atual();
  select coalesce(u.nome, u.email) into ator_nome
    from public.usuarios u where u.id = ator_id;

  status_texto := case
    when new.preco_aceito then 'aceitou o preço'
    else 'recusou o preço'
  end;

  perform public.notificar_dono_e_gestao(
    new.id,
    'aceite_registrado',
    format('Credor %s em %s',
      status_texto,
      coalesce(new.numero_processo, 'operação')
    ),
    format('Registrado por %s', coalesce(ator_nome, 'alguém')),
    '/operacoes/' || new.id,
    ator_id
  );
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Operação: fora admin e gestão, ninguém muda etapa, preço, aceite, dono ou
-- valores direto. Isso passa pelos botões (server actions), que conferem a
-- regra e gravam por atualizar_operacao_como.
create or replace function public.operacoes_trava_fluxo()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  -- O que a própria pessoa ainda grava com o login dela.
  livres constant text[] := array[
    'updated_at',
    'dd_judit_ultima_id', 'dd_judit_atualizado_em', 'dd_judit_red_flags',
    'cedente_data_nascimento', 'cedente_estado_civil'
  ];
begin
  if auth.uid() is null or public.get_user_role() in ('admin', 'gestao') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Operação nova começa do começo, e é de quem criou.
    new.etapa_atual := 'precificacao';
    new.dono_id := auth.uid();
    if new.broker_id is not null then new.broker_id := auth.uid(); end if;
    new.preco_proposto := null;
    new.preco_proposto_em := null;
    new.preco_proposto_por := null;
    new.preco_justificativa := null;
    new.fator_loa_id := null;
    new.preco_aceito := null;
    new.juridico_id := null;
    new.responsavel_atual_id := null;
    new.cartorio_em := null;
    new.cartorio_nome := null;
    new.cartorio_endereco := null;
    return new;
  end if;

  if (to_jsonb(new) - livres) is distinct from (to_jsonb(old) - livres) then
    raise exception 'Essa mudança só pelos botões da operação.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists operacoes_trava_fluxo on public.operacoes;
create trigger operacoes_trava_fluxo
  before insert or update on public.operacoes
  for each row execute function public.operacoes_trava_fluxo();

-- Só o servidor chama (service role), depois de conferir a regra no código.
create or replace function public.atualizar_operacao_como(p_id uuid, p_ator uuid, p_campos jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  invalidas text;
  sets text;
  n int;
begin
  select string_agg(k, ', ') into invalidas
    from jsonb_object_keys(p_campos) k
   where k in ('id', 'created_at')
      or not exists (
        select 1 from information_schema.columns c
         where c.table_schema = 'public' and c.table_name = 'operacoes' and c.column_name = k
      );
  if invalidas is not null then
    raise exception 'Campos inválidos: %', invalidas;
  end if;

  select string_agg(format('%I = r.%I', k, k), ', ') into sets
    from jsonb_object_keys(p_campos) k;
  if sets is null then
    return;
  end if;

  perform set_config('rgt.ator', coalesce(p_ator::text, ''), true);
  execute format(
    'update public.operacoes o set %s from jsonb_populate_record(null::public.operacoes, $1) r where o.id = $2',
    sets
  ) using p_campos, p_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Operação não encontrada.';
  end if;
end;
$$;

revoke all on function public.atualizar_operacao_como(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.atualizar_operacao_como(uuid, uuid, jsonb) to service_role;

-- Jurídico só grava na operação em que é o advogado.
drop policy if exists operacoes_update_admin_gestao_juridico on public.operacoes;
drop policy if exists operacoes_update_admin_gestao on public.operacoes;
drop policy if exists operacoes_update_juridico_suas on public.operacoes;
create policy operacoes_update_admin_gestao on public.operacoes
  for update to authenticated
  using (public.get_user_role() in ('admin', 'gestao'))
  with check (public.get_user_role() in ('admin', 'gestao'));
create policy operacoes_update_juridico_suas on public.operacoes
  for update to authenticated
  using (public.get_user_role() = 'juridico' and juridico_id = auth.uid())
  with check (public.get_user_role() = 'juridico' and juridico_id = auth.uid());

-- Parecer jurídico só do advogado da operação (ou admin). Fiscal: quem toca a operação.
drop policy if exists pareceres_insert on public.pareceres;
create policy pareceres_insert on public.pareceres
  for insert to authenticated
  with check (
    autor_id = auth.uid()
    and exists (
      select 1 from public.operacoes o
       where o.id = pareceres.operacao_id
         and (
           (pareceres.tipo = 'juridico'
             and (public.get_user_role() = 'admin'
                  or (public.get_user_role() = 'juridico' and o.juridico_id = auth.uid())))
           or (pareceres.tipo = 'fiscal'
             and public.get_user_role() in ('admin', 'gestao', 'broker', 'comercial'))
           or (pareceres.tipo = 'investimento' and public.get_user_role() = 'admin')
         )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Contatos achados (CPF, telefones, parentes): gestão e admin veem todos; o
-- comercial só os dos credores da pasta dele. Jurídico não usa.
create or replace function public.contato_e_da_minha_pasta(p_lead uuid, p_prospeccao uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.leads l
     where l.dono_id = auth.uid()
       and (
         l.id = p_lead
         or l.id = (select p.lead_id from public.prospeccao_precatorios p where p.id = p_prospeccao)
       )
  )
$$;
revoke all on function public.contato_e_da_minha_pasta(uuid, uuid) from public, anon;
grant execute on function public.contato_e_da_minha_pasta(uuid, uuid) to authenticated;

drop policy if exists contato_buscas_select on public.contato_buscas;
create policy contato_buscas_select on public.contato_buscas
  for select to authenticated
  using (
    public.get_user_role() in ('admin', 'gestao')
    or (public.get_user_role() = 'comercial' and public.contato_e_da_minha_pasta(lead_id, prospeccao_id))
  );

-- ---------------------------------------------------------------------------
-- 4. Equipe: jurídico e comercial veem o nome dos colegas (pra escolher o
-- advogado, quem decide a compra, e saber com quem está a operação).
drop policy if exists usuarios_select_equipe on public.usuarios;
create policy usuarios_select_equipe on public.usuarios
  for select to authenticated
  using (public.get_user_role() in ('juridico', 'comercial'));

-- Ninguém além do admin troca o próprio nome ou e-mail (o nome aparece no
-- histórico, nas tarefas e na Equipe).
create or replace function public.bloquear_escalacao_privilegio()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Sem login no pedido = o servidor (service role); a RLS já barra anônimo.
  if auth.uid() is null or public.get_user_role() = 'admin' then
    return new;
  end if;

  if new.perfil_id is distinct from old.perfil_id then
    raise exception 'Somente admin pode mudar perfil de usuário.';
  end if;

  if new.ativo is distinct from old.ativo then
    raise exception 'Somente admin pode ativar/desativar usuários.';
  end if;

  if new.id is distinct from old.id then
    raise exception 'Não é possível mudar o id do usuário.';
  end if;

  if new.nome is distinct from old.nome or new.email is distinct from old.email then
    raise exception 'Somente admin pode mudar nome e e-mail.';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Conta nova: o perfil vem do convite, nunca de quem se cadastra.
-- O Auth cria a linha antes de gravar invited_at e app_metadata, então o
-- gatilho não tem como saber se é convite. Toda conta nasce desativada; o
-- convite do admin (e o setup dos testes) ativa com o perfil escolhido por
-- ativar_convidado, que só o servidor chama.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.usuarios (id, email, nome, perfil_id, ativo)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    (select id from public.perfis where slug = 'broker'),
    false
  );
  return new;
end;
$$;

create or replace function public.ativar_convidado(p_user uuid, p_perfil text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  perfil_escolhido uuid;
  n int;
begin
  select id into perfil_escolhido from public.perfis where slug = p_perfil;
  if perfil_escolhido is null then
    raise exception 'Perfil inválido: %', p_perfil;
  end if;
  update public.usuarios set perfil_id = perfil_escolhido, ativo = true where id = p_user;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Usuário não encontrado.';
  end if;
end;
$$;
revoke all on function public.ativar_convidado(uuid, text) from public, anon, authenticated;
grant execute on function public.ativar_convidado(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Funções internas fora do alcance de quem não é o servidor.
-- notificar_dono_e_gestao: chamada só pelos gatilhos (security definer).
revoke all on function public.notificar_dono_e_gestao(uuid, text, text, text, text, uuid) from public, anon, authenticated;
-- Mostram a estrutura do banco; migrations_aplicadas só o teste (service role) usa.
revoke all on function public.migrations_aplicadas() from public, anon, authenticated;
grant execute on function public.migrations_aplicadas() to service_role;
-- inventario_garantias: o teste de RLS chama logado como admin; só sai do anônimo.
revoke all on function public.inventario_garantias() from public, anon;
grant execute on function public.inventario_garantias() to authenticated, service_role;
