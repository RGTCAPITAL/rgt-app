-- =============================================================================
-- 055_documentos_e_cedente.sql
--
-- Segunda parte do fluxo depois do aceite (RGT-OS, processes/fluxo-pos-aceite.md).
--
-- 1. operacoes.responsavel_atual_id: com quem a operação está agora. A etapa
--    sozinha não diz isso: na DD Jurídica a operação vai do estagiário pro
--    advogado e pode voltar ("falta a decisão da folha 183") sem mudar de
--    etapa. Cada passagem troca este campo e cria tarefa pro novo responsável.
--
-- 2. Tipos de documento das três listas da tela de documentos (desenho da
--    Lajedo, aprovado pelo Mateo em 03/12/2026): processo, cedente, certidões.
--
-- 3. operacao_cedente: o formulário "Informações do cedente" (identificação,
--    filiação, contato, endereço, dados bancários). Tabela à parte, uma linha
--    por operação, porque é dado pessoal e só existe depois do aceite. Nome,
--    CPF, nascimento e estado civil continuam em operacoes (já vêm do ofício).
--
-- O número 055 estava reservado à visibilidade entre brokers (pendente);
-- aquela passa a ser a 056.
-- =============================================================================

-- 1. Com quem está --------------------------------------------------------------
ALTER TABLE public.operacoes
  ADD COLUMN responsavel_atual_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.operacoes.responsavel_atual_id IS
  'Quem está com a operação agora (estagiário, advogado, admin). Muda a cada passagem; null = o dono.';

-- 2. Tipos de documento -----------------------------------------------------------
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'cumprimento_sentenca';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'decisao_judicial';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'diversos_processo';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'contrato_honorarios';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'nota_fiscal_comissao';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'pacto_antenupcial';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'diversos_cedente';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'certidao_criminal_federal';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'cnd_tributos_estaduais';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'cnd_tributos_federais';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'diversos_certidoes';

-- 3. Informações do cedente -------------------------------------------------------
CREATE TABLE public.operacao_cedente (
  operacao_id      uuid        PRIMARY KEY REFERENCES public.operacoes(id) ON DELETE CASCADE,
  tipo_pessoa      text        NOT NULL DEFAULT 'fisica' CHECK (tipo_pessoa IN ('fisica', 'juridica')),
  rg               text,
  rg_orgao         text,
  naturalidade     text,
  naturalidade_uf  text,
  profissao        text,
  nome_pai         text,
  nome_mae         text,
  telefone         text,
  email            text,
  e_notariado      boolean     NOT NULL DEFAULT false,
  cep              text,
  logradouro       text,
  numero           text,
  complemento      text,
  bairro           text,
  cidade           text,
  uf               text,
  banco            text,
  agencia          text,
  conta            text,
  tipo_conta       text        CHECK (tipo_conta IS NULL OR tipo_conta IN ('corrente', 'poupanca', 'pagamento')),
  pix_tipo         text        CHECK (pix_tipo IS NULL OR pix_tipo IN ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria')),
  pix_chave        text,
  atualizado_por   uuid        DEFAULT auth.uid() REFERENCES public.usuarios(id) ON DELETE SET NULL,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.operacao_cedente IS
  'Formulário "Informações do cedente" da tela de documentos. Dado pessoal: vê e edita quem vê e edita a operação.';

ALTER TABLE public.operacao_cedente ENABLE ROW LEVEL SECURITY;

-- Mesma visibilidade da operação (a RLS de operacoes filtra o broker).
CREATE POLICY operacao_cedente_select ON public.operacao_cedente FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.operacoes o WHERE o.id = operacao_cedente.operacao_id));

CREATE POLICY operacao_cedente_insert ON public.operacao_cedente FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.operacoes o WHERE o.id = operacao_cedente.operacao_id)
    AND get_user_role() IN ('admin', 'gestao', 'juridico', 'broker')
  );

CREATE POLICY operacao_cedente_update ON public.operacao_cedente FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.operacoes o WHERE o.id = operacao_cedente.operacao_id)
    AND get_user_role() IN ('admin', 'gestao', 'juridico', 'broker')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.operacoes o WHERE o.id = operacao_cedente.operacao_id)
  );
-- Sem DELETE: apagar a operação apaga junto (cascade).
