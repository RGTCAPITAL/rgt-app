import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { juditConfigurada } from '@/lib/judit/client';
import type { RedFlag } from '@/lib/judit/types';
import { dadosParaPuxar, ufValida } from '@/lib/certidoes/carregar';
import { documentosSemPapel } from '@/lib/certidoes/situacao';
import { carregarContextoFluxo } from '@/lib/fluxo/carregar';
import { podeFazer } from '@/lib/fluxo/passagens';
import { BLOCOS, itensDoBloco, situacaoBloco, type BlocoDocumentos } from '@/lib/documentos/blocos';
import { JuditCard } from '../judit-card';
import { FormCedente } from './form-cedente';
import { PainelDocumentos, type ArquivoDoc, type BlocoView } from './painel-documentos';
import type { DadosCedente } from './actions';

/**
 * "Ver documentos": os três blocos (processo, cedente, certidões) num lugar só,
 * no desenho da tela de documentos da Lajedo (pedido do Mateo em 03/12/2026).
 */

type Op = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  cedente_cpf: string | null;
  cedente_data_nascimento: string | null;
  cedente_estado_civil: string | null;
  tipo: string;
  etapa_atual: string;
  dd_judit_atualizado_em: string | null;
  dd_judit_red_flags: RedFlag[] | null;
};

type Cedente = Omit<DadosCedente, 'data_nascimento' | 'estado_civil'>;

/** As certidões continuam chegando depois da resposta, dentro deste prazo. */
export const maxDuration = 300;

/** Bloco que abre primeiro, conforme a etapa da operação. */
function blocoDaEtapa(etapa: string): BlocoDocumentos {
  if (etapa === 'precificacao') return 'processo';
  if (etapa === 'aceite' || etapa === 'due_diligence_juridica') return 'cedente';
  return 'certidoes';
}

function fmtCpf(cpf: string | null): string | null {
  const d = cpf?.replace(/\D/g, '') ?? '';
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : cpf;
}

export default async function DocumentosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ bloco?: string; aviso?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: op } = await supabase
    .from('operacoes')
    .select(
      `id, numero_processo, cedente_nome, cedente_cpf, cedente_data_nascimento, cedente_estado_civil,
       tipo, etapa_atual, dd_judit_atualizado_em, dd_judit_red_flags`,
    )
    .eq('id', id)
    .single<Op>();
  if (!op) notFound();

  const [{ data: docs }, { data: cedente }, { data: lead }, { data: usuario }, dados, fluxo] =
    await Promise.all([
      supabase
        .from('documentos')
        .select('id, tipo, nome_original, storage_path, uploaded_at, uploaded_by')
        .eq('operacao_id', id)
        .order('uploaded_at')
        .returns<ArquivoDoc[]>(),
      supabase.from('operacao_cedente').select('*').eq('operacao_id', id).maybeSingle<Cedente>(),
      supabase
        .from('leads')
        .select('telefone, email')
        .eq('operacao_id', id)
        .limit(1)
        .maybeSingle<{ telefone: string | null; email: string | null }>(),
      supabase
        .from('usuarios')
        .select('perfil:perfis(slug)')
        .eq('id', user.id)
        .single<{ perfil: { slug: string } | null }>(),
      dadosParaPuxar(supabase, id),
      carregarContextoFluxo(supabase, id),
    ]);

  const role = usuario?.perfil?.slug ?? '';
  const certidoes = fluxo.ok ? fluxo.certidoes : null;
  const documentos = docs ?? [];
  // O que o órgão recusou não tem papel para anexar: conta como respondido, igual
  // à página da operação.
  const semPapel = certidoes?.ok ? documentosSemPapel(certidoes.certidoes) : [];
  const tipos = new Set([...documentos.map((d) => d.tipo), ...semPapel]);
  const ctx = {
    tipoAtivo: op.tipo,
    estadoCivil: op.cedente_estado_civil,
    dataNascimento: op.cedente_data_nascimento,
    hojeIso: hojeEmSaoPaulo(),
  };
  const blocos: BlocoView[] = BLOCOS.map((b) => {
    const itens = itensDoBloco(b.key, ctx);
    return { ...b, itens, situacao: situacaoBloco(itens, tipos) };
  });
  const blocoInicial = (['processo', 'cedente', 'certidoes'] as const).includes(
    sp.bloco as BlocoDocumentos,
  )
    ? (sp.bloco as BlocoDocumentos)
    : blocoDaEtapa(op.etapa_atual);

  // O formulário já chega com o que a plataforma sabe: do ofício (nascimento,
  // estado civil) e do lead (telefone, e-mail).
  const inicial: DadosCedente = {
    tipo_pessoa: cedente?.tipo_pessoa ?? 'fisica',
    rg: cedente?.rg ?? '',
    rg_orgao: cedente?.rg_orgao ?? '',
    data_nascimento: op.cedente_data_nascimento ?? '',
    naturalidade: cedente?.naturalidade ?? '',
    naturalidade_uf: cedente?.naturalidade_uf ?? '',
    profissao: cedente?.profissao ?? '',
    nome_pai: cedente?.nome_pai ?? '',
    nome_mae: cedente?.nome_mae ?? '',
    telefone: cedente?.telefone ?? lead?.telefone ?? '',
    email: cedente?.email ?? lead?.email ?? '',
    estado_civil: op.cedente_estado_civil ?? '',
    e_notariado: cedente?.e_notariado ?? false,
    cep: cedente?.cep ?? '',
    logradouro: cedente?.logradouro ?? '',
    numero: cedente?.numero ?? '',
    complemento: cedente?.complemento ?? '',
    bairro: cedente?.bairro ?? '',
    cidade: cedente?.cidade ?? '',
    uf: ufValida(cedente?.uf) ?? '',
    banco: cedente?.banco ?? '',
    agencia: cedente?.agencia ?? '',
    conta: cedente?.conta ?? '',
    tipo_conta: cedente?.tipo_conta ?? '',
    pix_tipo: cedente?.pix_tipo ?? '',
    pix_chave: cedente?.pix_chave ?? '',
  };

  return (
    <div className="mx-auto max-w-6xl">
      <Link
        href={`/operacoes/${op.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-neutral-900"
      >
        <ArrowLeft className="size-4" />
        Voltar à operação
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight text-neutral-900">Documentos</h1>
      <p className="mt-1 mb-8 text-base text-neutral-600">
        {op.cedente_nome} · <span className="font-mono text-sm">{op.numero_processo}</span>
      </p>

      <PainelDocumentos
        // O "Abrir" do aviso leva à etapa certa mesmo com esta tela já aberta.
        key={`${sp.bloco ?? ''}:${sp.aviso ?? ''}`}
        operacaoId={op.id}
        blocos={blocos}
        blocoInicial={blocoInicial}
        documentos={documentos}
        naDdFiscal={op.etapa_atual === 'due_diligence_fiscal'}
        certidoesSemLer={certidoes?.ok === false && !certidoes.semTabela}
        certidoes={
          fluxo.ok && certidoes?.ok
            ? {
                lista: certidoes.certidoes,
                podePuxar: podeFazer(fluxo.ctx, 'puxar_certidoes').ok,
                uf: dados.uf,
                impede: dados.impede,
                euPedi: certidoes.certidoes.some((c) => c.pedidaPor === user.id),
              }
            : null
        }
        usuarioAtualId={user.id}
        isAdmin={role === 'admin'}
        formularioCedente={
          <FormCedente
            operacaoId={op.id}
            nome={op.cedente_nome}
            cpf={fmtCpf(op.cedente_cpf)}
            inicial={inicial}
            podeEditar={['admin', 'gestao', 'juridico', 'broker', 'comercial'].includes(role)}
          />
        }
        rodapeCertidoes={
          <JuditCard
            operacaoId={op.id}
            numeroProcesso={op.numero_processo}
            atualizadoEm={op.dd_judit_atualizado_em}
            redFlags={op.dd_judit_red_flags ?? []}
            juditConfigurada={juditConfigurada()}
          />
        }
      />
    </div>
  );
}
