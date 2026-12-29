-- =============================================================================
-- 075 · O que a IA leu de cada documento do credor
--
-- Por quê: na etapa 2 de Documentos o estagiário digita o cadastro do credor. O
-- botão "Preencher com IA" lê o RG, a certidão, a conta de luz e o comprovante
-- do banco e propõe os campos; quem confere e salva é a pessoa.
-- Desenho: RGT-OS/knowledge/plano-ia-cadastro-credor-2026-12-29.md.
--
-- Uma tabela nova, uma linha por arquivo. Ela serve para:
--   1. não pagar duas vezes pelo mesmo arquivo;
--   2. dois cliques juntos lerem uma vez só (a chave é o documento);
--   3. a leitura continuar quando a pessoa sai da tela;
--   4. ter um limite de gasto por dia, somando todo mundo.
--
-- Fechada para todos os logins, de propósito: a leitura crua pode trazer nome,
-- CPF e conta de outra pessoa (o dono da conta de luz, quem recebeu um Pix). Só
-- o servidor lê, e manda para a tela o que é do credor.
--
-- O dado some junto com o arquivo (on delete cascade). O custo dele também sai
-- da soma do dia: o limite é um freio, não uma conta exata.
--
-- Não altera nem apaga nada que existe, e não muda o que o parceiro externo
-- acessa. Até ser aplicada, ou com CADASTRO_LIMITE_USD_DIA em 0, o botão não
-- aparece e a tela segue como é hoje.
--
-- Para desfazer: drop table public.documento_leituras;
-- =============================================================================

set local lock_timeout = '5s';

create table public.documento_leituras (
  documento_id  uuid primary key references public.documentos(id) on delete cascade,
  status        text not null check (status in ('lendo', 'pronto', 'erro')),
  -- O que a IA transcreveu, no formato de app/lib/cadastro/schema.ts.
  resultado     jsonb,
  -- PDF que é figura: a IA enxerga pior, e os números levam "Confira".
  escaneado     boolean not null default false,
  -- Frase nossa, para a tela. Nunca o texto lido nem a mensagem crua do erro.
  erro          text,
  modelo        text,
  -- Soma de todas as tentativas. Durante a leitura, guarda o pior custo dela.
  custo_usd     numeric(10,5) not null default 0 check (custo_usd >= 0),
  -- Com duas falhas, para: a pessoa envia outro arquivo.
  tentativas    smallint not null default 0 check (tentativas >= 0),
  lido_por      uuid references public.usuarios(id) on delete set null,
  lido_em       timestamptz not null default now(),
  constraint documento_leitura_pronta_tem_resultado
    check ((status = 'pronto') = (resultado is not null))
);

-- A soma do gasto do dia.
create index documento_leituras_dia_idx on public.documento_leituras (lido_em);

comment on table public.documento_leituras is
  'O que a IA leu de cada documento do credor. Só o servidor acessa: pode ter dado de outra pessoa.';

-- Sem política nenhuma e sem permissão: nenhum login lê nem grava.
alter table public.documento_leituras enable row level security;
revoke all on public.documento_leituras from public, anon, authenticated;
-- Por escrito: desde 30/10/2026 o Supabase não dá mais permissão sozinho a tabela nova.
grant select, insert, update, delete on public.documento_leituras to service_role;
