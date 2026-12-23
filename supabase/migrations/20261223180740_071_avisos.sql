-- =============================================================================
-- 071 · Avisos do sino com o nome do credor + dois tipos novos
--
-- Achados do teste por perfil de 22/12/2026, itens 7 e 17
-- (RGT-OS/knowledge/achados-teste-perfis-2026-12-22.md).
--
-- Por quê:
--  1. O título dos avisos trazia o número do processo ("<processo> → Aceite",
--     "Credor aceitou o preço em <processo>"). A equipe reconhece a operação
--     pelo nome do credor. Agora:
--       "Joana Lima · foi para Aceite"
--       "Joana Lima aceitou o preço" / "Joana Lima recusou o preço"
--       "Bruno comentou em Joana Lima"
--     As descrições continuam as mesmas.
--  2. Os avisos de tarefa repetiam o título da tarefa ("Nova tarefa:
--     Estagiário respondeu: Joana Lima (<processo>)"). Os quatro do vaivém com
--     o jurídico passam a dizer o que aconteceu, e o pedido ou a resposta
--     aparecem embaixo:
--       Parecer jurídico     -> "Joana Lima chegou para sua análise"
--                               "Enviada por Bruno · prazo 23/12/2026"
--       Pedido do jurídico   -> "Joana Lima: o jurídico devolveu com um pedido"
--                               "<advogado>: <o pedido, até 100 letras>"
--       Estagiário respondeu -> "Joana Lima: o estagiário respondeu seu pedido"
--                               "<estagiário>: <a resposta, até 100 letras>"
--       Certidões e Serasa   -> "Joana Lima: o jurídico aprovou"
--                               "Próximo passo: anexar as certidões e o Serasa"
--     (O pedido nem sempre é documento: "Devolver ao estagiário" serve para
--     qualquer coisa que falte. A tarefa "Certidões e Serasa" só nasce do
--     "Aprovo" do jurídico, em fluxo-actions.ts.)
--     As outras seguem "Nova tarefa: <título>", sem o número do processo. O
--     nome do credor só entra entre parênteses quando o título ainda não o
--     tem (tarefa manual, tarefa de credor do CRM).
--  3. Dois avisos novos são gravados pelo app (servidor), não por gatilho
--     (app/lib/avisos/gravar.ts):
--       'pasta_nova'    : a gestão distribuiu credores para a pessoa
--                         ("Chegaram 3 credores na sua pasta de hoje");
--       'operacao_nova' : alguém criou uma operação, avisa admin e gestão
--                         ("Operação nova: Joana Lima · R$ 427.000,00").
--     O banco só precisa aceitar os dois tipos. Até esta migration ser
--     aplicada, o app registra a recusa no log e a ação segue normal.
--     Não dá para pôr o 'pasta_nova' dentro de distribuir_processos: ela roda
--     com o login da gestão (sem permissão de gravar aviso) e é tudo ou nada.
--
-- Quem recebe cada aviso não muda. As funções são recriadas com CREATE OR
-- REPLACE: dono, permissões, SECURITY DEFINER, search_path e gatilhos
-- continuam os mesmos. Nenhuma função nova, então nada de GRANT/REVOKE.
-- O nome notificacoes_tipo_check fica igual (inventario_garantias, da
-- migration 028, procura por ele). O CHECK novo tem todos os tipos antigos,
-- então as linhas que já existem continuam valendo.
--
-- Os começos de título das tarefas são os de TAREFA em
-- app/lib/fluxo/passagens.ts. Se mudarem lá, mudar aqui
-- (app/lib/avisos/textos.test.ts trava os quatro). Se o achado 16 mudar o
-- título "Pedido do jurídico", mudar aqui junto.
--
-- Para desfazer: recriar notif_etapa_mudou e notif_aceite_registrado da 069,
-- notif_comentario_novo da 009 e notif_tarefa_nova da 048. O CHECK só volta
-- ao antigo depois de apagar os avisos 'pasta_nova' e 'operacao_nova'.
--
-- Aplicada em produção em 23/12/2026 18:07:40 UTC, com o ok do Mateo.
-- =============================================================================

-- 1. Tipos aceitos -------------------------------------------------------------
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
    'operacao_nova'
  ));

-- 2. Mudança de etapa: "<credor> · foi para <etapa>" ---------------------------
create or replace function public.notif_etapa_mudou()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  ator_nome text;
  ator_id   uuid;
  credor    text;
begin
  if old.etapa_atual is not distinct from new.etapa_atual then
    return new;
  end if;

  ator_id := public.ator_atual();
  select coalesce(u.nome, u.email) into ator_nome
    from public.usuarios u where u.id = ator_id;

  credor := coalesce(nullif(trim(new.cedente_nome), ''), new.numero_processo, 'Operação');

  perform public.notificar_dono_e_gestao(
    new.id,
    'etapa_mudou',
    format('%s · foi para %s', credor, public.rotulo_etapa(new.etapa_atual::text)),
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

-- 3. Aceite: "<credor> aceitou o preço" / "<credor> recusou o preço" -----------
create or replace function public.notif_aceite_registrado()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  ator_id   uuid;
  ator_nome text;
  credor    text;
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

  credor := coalesce(nullif(trim(new.cedente_nome), ''), new.numero_processo, 'O credor');

  perform public.notificar_dono_e_gestao(
    new.id,
    'aceite_registrado',
    format('%s %s', credor,
      case when new.preco_aceito then 'aceitou o preço' else 'recusou o preço' end),
    format('Registrado por %s', coalesce(ator_nome, 'alguém')),
    '/operacoes/' || new.id,
    ator_id
  );
  return new;
end;
$$;

-- 4. Comentário: "<pessoa> comentou em <credor>" -------------------------------
create or replace function public.notif_comentario_novo()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  autor_nome text;
  credor     text;
  trecho     text;
begin
  select coalesce(u.nome, u.email) into autor_nome
    from public.usuarios u where u.id = new.autor_id;
  select coalesce(nullif(trim(o.cedente_nome), ''), o.numero_processo) into credor
    from public.operacoes o where o.id = new.operacao_id;

  trecho := substring(new.texto from 1 for 100);
  if char_length(new.texto) > 100 then trecho := trecho || '…'; end if;

  perform public.notificar_dono_e_gestao(
    new.operacao_id,
    'comentario_novo',
    format('%s comentou em %s', coalesce(autor_nome, 'Alguém'), coalesce(credor, 'uma operação')),
    trecho,
    '/operacoes/' || new.operacao_id,
    new.autor_id
  );
  return new;
end;
$$;

-- 5. Tarefa nova ---------------------------------------------------------------
create or replace function public.notif_tarefa_nova()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  criador_nome      text;
  contexto          text;
  destino_link      text;
  destinatarios_ids uuid[];
  prazo_txt         text;
  trecho            text;
  v_titulo          text;
  v_descricao       text;
begin
  select coalesce(u.nome, u.email) into criador_nome
    from public.usuarios u where u.id = new.criado_por_id;

  if new.operacao_id is not null then
    select coalesce(nullif(trim(o.cedente_nome), ''), o.numero_processo) into contexto
      from public.operacoes o where o.id = new.operacao_id;
    destino_link := '/operacoes/' || new.operacao_id;
  else
    select l.nome into contexto
      from public.leads l where l.id = new.lead_id;
    destino_link := '/crm?lead=' || new.lead_id;
  end if;

  if new.destinatario_id is not null then
    destinatarios_ids := array[new.destinatario_id];
  elsif new.destinatario_perfil is not null then
    select array_agg(u.id) into destinatarios_ids
      from public.usuarios u
      join public.perfis p on p.id = u.perfil_id
     where p.slug = new.destinatario_perfil
       and u.ativo = true
       and u.id is distinct from new.criado_por_id;
  end if;

  if destinatarios_ids is null then return new; end if;

  prazo_txt := case when new.prazo is not null
                    then ' · prazo ' || to_char(new.prazo, 'DD/MM/YYYY') else '' end;
  trecho := substring(coalesce(new.descricao, '') from 1 for 100);
  if char_length(coalesce(new.descricao, '')) > 100 then trecho := trecho || '…'; end if;

  if new.operacao_id is not null and new.titulo like 'Parecer jurídico:%' then
    v_titulo    := format('%s chegou para sua análise', coalesce(contexto, 'Uma operação'));
    v_descricao := format('Enviada por %s', coalesce(criador_nome, 'alguém')) || prazo_txt;
  elsif new.operacao_id is not null and new.titulo like 'Pedido do jurídico:%' then
    v_titulo    := format('%s: o jurídico devolveu com um pedido', coalesce(contexto, 'Operação'));
    v_descricao := coalesce(nullif(trecho, ''), format('Pedido de %s', coalesce(criador_nome, 'alguém')));
  elsif new.operacao_id is not null and new.titulo like 'Estagiário respondeu:%' then
    v_titulo    := format('%s: o estagiário respondeu seu pedido', coalesce(contexto, 'Operação'));
    v_descricao := coalesce(nullif(trecho, ''), format('Resposta de %s', coalesce(criador_nome, 'alguém')));
  elsif new.operacao_id is not null and new.titulo like 'Certidões e Serasa:%' then
    v_titulo    := format('%s: o jurídico aprovou', coalesce(contexto, 'Operação'));
    v_descricao := 'Próximo passo: anexar as certidões e o Serasa' || prazo_txt;
  else
    v_titulo := case
      when contexto is null or strpos(new.titulo, contexto) > 0
        then format('Nova tarefa: %s', new.titulo)
      else format('Nova tarefa: %s (%s)', new.titulo, contexto)
    end;
    v_descricao := case when new.criado_por_id is null then 'Criada pela regra automática'
                        else format('Atribuída por %s', coalesce(criador_nome, 'alguém'))
                   end || prazo_txt;
  end if;

  insert into public.notificacoes (destinatario, tipo, titulo, descricao, link)
  select id, 'tarefa_nova', v_titulo, v_descricao, destino_link
    from unnest(destinatarios_ids) as id
   where id is distinct from new.criado_por_id;

  return new;
end;
$$;

comment on function public.notif_tarefa_nova() is
  'Avisa quem recebe a tarefa. Parecer jurídico, Pedido do jurídico, Estagiário respondeu e Certidões e Serasa têm texto próprio (migration 071); as demais: "Nova tarefa: <título>". Link para a operação ou para o credor no CRM.';
