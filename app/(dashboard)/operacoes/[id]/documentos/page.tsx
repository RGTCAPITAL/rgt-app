import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { usaIaCadastro } from '@/lib/auth/perfis';
import { cadastroGravado, type LinhaCedente } from '@/lib/cadastro/gravado';
import { situacaoNaTela } from '@/lib/cadastro/guardar';
import { documentosQueALe } from '@/lib/cadastro/situacao';
import { createClient } from '@/lib/supabase/server';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { juditConfigurada } from '@/lib/judit/client';
import type { RedFlag } from '@/lib/judit/types';
import { dadosParaPuxar } from '@/lib/certidoes/carregar';
import { dadosDaBuscaDoCredor } from '@/lib/contato/dados-do-credor';
import { documentosSemPapel } from '@/lib/certidoes/situacao';
import { carregarContextoFluxo } from '@/lib/fluxo/carregar';
import { podeFazer } from '@/lib/fluxo/passagens';
import { BLOCOS, itensDoBloco, situacaoBloco, type BlocoDocumentos } from '@/lib/documentos/blocos';
import { JuditCard } from '../judit-card';
import { FormCedente } from './form-cedente';
import { PainelDocumentos, type ArquivoDoc, type BlocoView } from './painel-documentos';
import { LinkQuePergunta, SairSemSalvar } from './sair-sem-salvar';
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

/** As certidões e a leitura da IA continuam depois da resposta, dentro deste prazo. */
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
        .select('id, tipo, nome_original, storage_path, mime_type, uploaded_at, uploaded_by')
        .eq('operacao_id', id)
        .order('uploaded_at')
        .returns<ArquivoDoc[]>(),
      supabase
        .from('operacao_cedente')
        .select('*')
        .eq('operacao_id', id)
        .maybeSingle<LinhaCedente>(),
      supabase
        .from('leads')
        .select('id, telefone, email')
        .eq('operacao_id', id)
        .limit(1)
        .maybeSingle<{ id: string; telefone: string | null; email: string | null }>(),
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
  // estado civil) e do lead (telefone, e-mail). O do lead vai separado porque
  // ainda não está no cadastro: salvar tem que gravá-lo.
  const gravado = cadastroGravado(op, cedente);
  const doCrm = { telefone: lead?.telefone ?? '', email: lead?.email ?? '' };
  const inicial: DadosCedente = {
    ...gravado,
    telefone: cedente?.telefone ?? doCrm.telefone,
    email: cedente?.email ?? doCrm.email,
  };
  // A busca de contato traz vários endereços: oferece enquanto não há um gravado.
  // Só a UF não conta: o "Puxar certidões" pode ter posto. O parceiro externo e o
  // jurídico seguem com a tela de sempre.
  const daEquipe = usaIaCadastro(role);
  const semEndereco = !(gravado.logradouro || gravado.bairro || gravado.cidade || gravado.cep);
  const enderecos =
    daEquipe && semEndereco && lead
      ? (await dadosDaBuscaDoCredor(lead.id, { nome: op.cedente_nome, cpf: op.cedente_cpf ?? '' }))
          .enderecos
      : [];
  // null = a IA está desligada, ou não é para esta pessoa: a tela é a de sempre.
  const usaIa = daEquipe && gravado.tipo_pessoa === 'fisica';
  const paraLer = usaIa ? documentosQueALe(op.id, documentos) : [];
  const ia = usaIa ? await situacaoNaTela(paraLer) : null;

  const pedido = `${sp.bloco ?? ''}:${sp.aviso ?? ''}`;

  return (
    <SairSemSalvar>
      <div className="mx-auto max-w-6xl">
        <LinkQuePergunta
          href={`/operacoes/${op.id}`}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-neutral-900"
        >
          <ArrowLeft className="size-4" />
          Voltar à operação
        </LinkQuePergunta>
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-900">Documentos</h1>
        <p className="mt-1 mb-8 text-base text-neutral-600">
          {op.cedente_nome} · <span className="font-mono text-sm">{op.numero_processo}</span>
        </p>

        <PainelDocumentos
          // O "Abrir" do aviso leva à etapa certa mesmo com esta tela já aberta. Para quem
          // usa a IA o painel não é refeito: o que está escrito no formulário continua.
          key={daEquipe ? 'ia' : pedido}
          pedido={pedido}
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
                  semArquivo: fluxo.certidoesSemArquivo,
                  anexadas: certidoes.conferir,
                }
              : null
          }
          papeis={certidoes?.ok ? certidoes.papeis : {}}
          usuarioAtualId={user.id}
          isAdmin={role === 'admin'}
          usaIa={ia !== null}
          semEstadoCivil={!op.cedente_estado_civil}
          formularioCedente={
            <FormCedente
              operacaoId={op.id}
              nome={op.cedente_nome}
              cpf={fmtCpf(op.cedente_cpf)}
              inicial={inicial}
              podeEditar={['admin', 'gestao', 'juridico', 'broker', 'comercial'].includes(role)}
              gravado={gravado}
              doCrm={doCrm}
              mostraOrigem={daEquipe}
              enderecos={enderecos}
              ia={ia}
              arquivos={ia ? paraLer : []}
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
    </SairSemSalvar>
  );
}
