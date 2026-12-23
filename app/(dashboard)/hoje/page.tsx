import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { carregarHoje } from '@/lib/crm/carregar-hoje';
import { separarCargo } from '@/lib/crm/pastas';
import { planoDesfazer } from '@/lib/crm/registro-hoje';
import { reguaDoCredor } from '@/lib/crm/regua';
import { primeiroNome, type ModeloMensagem, type UsoModelo } from '@/lib/crm/mensagem';
import { TOPO } from '@/components/ui/tons';
import { cn } from '@/lib/utils';
import { TelaHoje, type ItemTela, type FocoTela } from './tela-hoje';
import { SeletorPessoa } from './seletor-pessoa';

/**
 * "Hoje" do estagiário (perfil Comercial): a pasta do dia numa lista só, na
 * ordem certa, com a mensagem pronta e quatro respostas de um clique.
 *
 * Admin e gestão abrem `/hoje?pessoa=<id>` pra ver a pasta de alguém (e
 * conferir a tela sem entrar como estagiário). `?c=<leadId>` escolhe o credor.
 */
type SearchParams = { c?: string | string[]; pessoa?: string | string[] };

const um = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

const FUSO = 'America/Sao_Paulo';
const horaSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  hour: '2-digit',
  minute: '2-digit',
});
const diaSP = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function saudacao(agora: Date): string {
  const h = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: FUSO, hour: 'numeric', hourCycle: 'h23' }).format(
      agora,
    ),
  );
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

function dataExtenso(agora: Date): string {
  const s = new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(agora);
  // "terça-feira, 16 de dezembro" → "Terça, 16 de dezembro"
  const curto = s.replace('-feira', '');
  return curto.charAt(0).toUpperCase() + curto.slice(1);
}

/** Tribunal: o Distribuir grava "Banco de processos TJAL"; senão, pelo CNJ. */
const TRIBUNAL_CNJ: Record<string, string> = {
  '8.02': 'TJAL',
  '8.17': 'TJPE',
  '4.05': 'TRF5',
  '5.19': 'TRT19',
  '5.06': 'TRT6',
};
function tribunalDe(fonte: string | null, cnj: string | null): string | null {
  const m = fonte?.match(/Banco de processos\s+(\S+)/);
  if (m) return m[1]!;
  const seg = cnj?.match(/\d{7}-?\d{2}\.?\d{4}\.?(\d)\.?(\d{2})\./);
  return seg ? (TRIBUNAL_CNJ[`${seg[1]}.${seg[2]}`] ?? null) : null;
}

const primeiro = (nome: string | null) => separarCargo(nome ?? '').nome.split(' ')[0] || null;

export default async function HojePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: eu } = await supabase
    .from('usuarios')
    .select('nome, perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ nome: string | null; perfil: { slug: string } | null }>();
  const slug = eu?.perfil?.slug ?? null;
  const gestor = slug === 'admin' || slug === 'gestao';
  if (!gestor && slug !== 'comercial' && slug !== 'broker') redirect('/');

  // Comercial e broker só veem a própria pasta: o ?pessoa= é ignorado (e a
  // RLS barraria de qualquer jeito).
  const pessoaId = (gestor && um(sp.pessoa)) || user.id;
  const agora = new Date();
  const hoje = hojeEmSaoPaulo(agora);

  const [{ fila, credores }, { data: modelosRaw }, { data: equipeRaw }] = await Promise.all([
    carregarHoje(supabase, pessoaId, hoje),
    supabase
      .from('modelos_mensagem')
      .select('id, nome, texto, requer_valor, requer_ente, uso')
      .eq('ativo', true)
      .order('ordem')
      .returns<
        {
          id: string;
          nome: string;
          texto: string;
          requer_valor: boolean;
          requer_ente: boolean;
          uso: UsoModelo;
        }[]
      >(),
    // Pro seletor de pessoa (gestão) e pro dono no "Editar dados do credor".
    supabase
      .from('usuarios')
      .select('id, nome, perfil:perfis(slug)')
      .eq('ativo', true)
      .order('nome')
      .returns<{ id: string; nome: string | null; perfil: { slug: string } | null }[]>(),
  ]);
  const modelos: ModeloMensagem[] = (modelosRaw ?? []).map((m) => ({
    id: m.id,
    nome: m.nome,
    texto: m.texto,
    requerValor: m.requer_valor,
    requerEnte: m.requer_ente,
    uso: m.uso,
  }));
  const equipe = equipeRaw ?? [];

  const vendoOutro = pessoaId !== user.id;
  const nomePessoa = vendoOutro
    ? (equipe.find((u) => u.id === pessoaId)?.nome ?? null)
    : (eu?.nome ?? null);

  // Credor em foco: o do ?c=, senão o primeiro por fazer, senão a operação que
  // espera, senão o último trabalhado.
  const todos = [...fila.pendentes, ...fila.operacoes, ...fila.feitos];
  const pedido = um(sp.c);
  const selecionado =
    (pedido && todos.find((i) => i.credor.id === pedido)) ||
    fila.pendentes[0] ||
    fila.operacoes[0] ||
    fila.feitos[0] ||
    null;

  let foco: FocoTela | null = null;
  if (selecionado) {
    const c = credores.get(selecionado.credor.id)!;
    // Nome de quem distribuiu: a RLS de usuarios não deixa o comercial ler o
    // nome dos colegas (mesmo motivo do histórico do CRM). Só o nome sai.
    let enviadoPor: string | null = null;
    if (c.distribuido_por) {
      const { data } = await createServiceClient()
        .from('usuarios')
        .select('nome')
        .eq('id', c.distribuido_por)
        .maybeSingle<{ nome: string | null }>();
      enviadoPor = data?.nome ? separarCargo(data.nome).nome : null;
    }
    const { data: conversa } = await supabase
      .from('whatsapp_conversas')
      .select('id')
      .eq('lead_id', c.id)
      .limit(1)
      .maybeSingle<{ id: string }>();

    const recebidoEm = c.distribuido_em ?? c.created_at;
    const diaRecebido = diaSP.format(new Date(recebidoEm));
    const quandoRecebido =
      diaRecebido === hoje
        ? `recebido hoje às ${horaSP.format(new Date(recebidoEm))}`
        : `recebido em ${diaRecebido.slice(8, 10)}/${diaRecebido.slice(5, 7)}`;

    // Só aparece o Desfazer do que está escrito ali: o último registro, quando
    // foi um clique de quem está olhando.
    const feito = selecionado.feito ?? null;
    const plano = feito ? planoDesfazer({ ...c, etapas: c.etapasHoje }, user.id, hoje) : null;

    foco = {
      id: c.id,
      nome: c.nome,
      status: c.status,
      grupo: selecionado.grupo,
      motivo: selecionado.motivo,
      regua: reguaDoCredor(c.status, c.operacao?.etapa),
      feito: feito && {
        tipo: feito.tipo,
        texto: feito.texto,
        hora: horaSP.format(new Date(feito.quando)),
      },
      podeDesfazer: !!feito && !!plano && Date.parse(plano.quando) === Date.parse(feito.quando),
      operacao: c.operacao && { id: c.operacao.id, espera: c.operacao.espera },
      recebido: enviadoPor ? `${quandoRecebido} · enviado por ${enviadoPor}` : quandoRecebido,
      telefone: c.telefone,
      temWhatsApp: Boolean(conversa),
      valorProcesso: c.valor_processo,
      valorProposta: c.valor_proposta_indicativa,
      enteDevedor: c.ente_devedor,
      numeroProcesso: c.numero_processo,
      tribunal: tribunalDe(c.fonte_referencia, c.numero_processo),
      edicao: {
        id: c.id,
        nome: c.nome,
        telefone: c.telefone,
        email: c.email,
        cpf_cnpj: c.cpf_cnpj,
        origem: c.origem,
        dono_id: c.dono_id,
        notas: c.notas,
        status: c.status,
        operacao_id: c.operacao_id,
        motivo_perda: c.motivo_perda,
        ente_devedor: c.ente_devedor,
        numero_processo: c.numero_processo,
        valor_processo: c.valor_processo,
        consentimento_em: c.consentimento_em,
      },
    };
  }

  const paraTela = (i: (typeof todos)[number]): ItemTela => ({
    id: i.credor.id,
    nome: i.credor.nome,
    grupo: i.grupo,
    valor: i.credor.valor_proposta_indicativa ?? i.credor.valor_processo,
    ente: credores.get(i.credor.id)?.ente_devedor ?? null,
    status: i.credor.status,
    selo: i.selo,
    seloAlerta: i.seloAlerta,
    semTelefone: !i.credor.telefone,
    regua: reguaDoCredor(i.credor.status, i.credor.operacao?.etapa),
    feito: i.feito
      ? {
          tipo: i.feito.tipo,
          texto: i.feito.texto,
          hora: horaSP.format(new Date(i.feito.quando)),
        }
      : null,
    espera: i.grupo === 'operacoes' ? (i.credor.operacao?.espera?.titulo ?? null) : null,
  });

  const feitos = fila.feitos.length;
  const nome1 = primeiro(nomePessoa);
  const nOps = fila.operacoes.length;
  const operacoesTxt = `${nOps} ${nOps === 1 ? 'operação' : 'operações'}`;
  // Sem credor no dia, mas com operação esperando: o número é o da operação.
  const quantos =
    fila.total === 0 && nOps > 0
      ? operacoesTxt
      : `${fila.total} ${fila.total === 1 ? 'credor' : 'credores'}`;
  const titulo = vendoOutro
    ? `Pasta de ${nome1 ?? 'funcionário'}: hoje tem ${quantos}.`
    : `${saudacao(agora)}${nome1 ? `, ${nome1}` : ''}. Hoje você tem ${quantos}.`;
  // Uma frase curta, só o que fazer agora (limpeza visual, 22/12/2026). Pasta
  // vazia não tem frase aqui: o aviso fica no cartão embaixo.
  const frase =
    fila.pendentes.length === 0 && nOps > 0
      ? `${fila.total === 0 ? 'Esperando' : `Credores em dia. ${operacoesTxt} esperando`} ${vendoOutro ? (nome1 ?? 'a pessoa') : 'você'}.`
      : fila.total === 0
        ? null
        : fila.pendentes.length === 0
          ? 'Tudo registrado por hoje. Bom trabalho.'
          : fila.agora[0]
            ? `Comece pelo retorno com ${primeiroNome(fila.agora[0].credor.nome)}.`
            : fila.pendentes[0]
              ? `Comece por ${primeiroNome(fila.pendentes[0].credor.nome)}.`
              : null;

  return (
    <div>
      {gestor && (
        <SeletorPessoa
          atual={pessoaId}
          meuId={user.id}
          pessoas={equipe
            .filter((u) => u.perfil?.slug !== 'admin' || u.id === user.id)
            .map((u) => ({ id: u.id, nome: separarCargo(u.nome ?? 'Sem nome').nome }))}
        />
      )}

      {/* Texto em branco cheio: o branco 75% ficava em 3,5:1 sobre o petróleo
          do CRM, abaixo do mínimo de leitura (limpeza visual, 22/12/2026). */}
      <div className={cn('mb-8 rounded-2xl px-6 py-6 text-white sm:px-8 sm:py-7', TOPO.crm)}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <div className="text-sm font-medium text-white">
              {dataExtenso(agora)} · {horaSP.format(agora)}
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{titulo}</h1>
            {frase && <p className="mt-1.5 text-base text-white">{frase}</p>}
          </div>
          {fila.total > 0 && (
            <div className="w-full max-w-xs rounded-xl border border-white/15 bg-black/10 px-5 py-4 sm:w-80">
              <div className="flex items-baseline justify-between text-sm text-white">
                <span>Trabalhados hoje</span>
                <span>
                  <strong className="text-xl font-semibold text-white tabular-nums">
                    {feitos}
                  </strong>{' '}
                  de {fila.total}
                </span>
              </div>
              <div className="mt-2 flex gap-1" aria-hidden>
                {Array.from({ length: fila.total }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-1.5 min-w-0 flex-1 rounded-full',
                      i < feitos ? 'bg-white' : 'bg-white/25',
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <TelaHoje
        agora={fila.agora.map(paraTela)}
        operacoes={fila.operacoes.map(paraTela)}
        novos={fila.novos.map(paraTela)}
        retomar={fila.retomar.map(paraTela)}
        feitos={fila.feitos.map(paraTela)}
        pendentesIds={fila.pendentes.map((i) => i.credor.id)}
        foco={foco}
        modelos={modelos}
        pessoaParam={vendoOutro ? pessoaId : null}
        donos={equipe.map((u) => ({ id: u.id, nome: u.nome }))}
        meuId={user.id}
        isAdmin={slug === 'admin'}
        podeTrocarDono={gestor}
      />
    </div>
  );
}
