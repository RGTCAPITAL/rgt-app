'use client';

import { Fragment, useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeftRight, Building2, Check, ChevronDown, Save, User, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { TEXTO } from '@/components/ui/tons';
import { faixaDe } from '@/lib/cadastro/faixa';
import {
  acompanhar,
  aplicar,
  avisosNaTela,
  contaEmUso,
  contasNaTela,
  digitar,
  enderecoEmUso,
  haMudanca,
  responder,
  salvo,
  semArquivos,
  sugestoesDe,
  telaInicial,
  textoConfira,
  trocarPais,
  usarConta,
  usarEndereco,
  usarEnderecoDoBanco,
  usarSugestao,
} from '@/lib/cadastro/formulario';
import type { Campo as CampoIA, Origem, Sugestao } from '@/lib/cadastro/juntar';
import type { SituacaoIA } from '@/lib/cadastro/situacao';
import { UFS } from '@/lib/certidoes/tipos';
import type { EnderecoDoBanco } from '@/lib/contato/dados-para-cadastro';
import { cn } from '@/lib/utils';
import { salvarCedente, type DadosCedente } from './actions';
import { ABAIXO_DA_FAIXA, FaixaIA, SeloConfira } from './faixa-ia';
import type { ArquivoDoc } from './painel-documentos';
import { useAvisarAoSair } from './sair-sem-salvar';
import { useLeitura } from './use-leitura';
import { BotaoVer, VerArquivo } from './ver-arquivo';

/** O botão clicado sai da tela: o foco vai para onde o resultado apareceu. */
const focar = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }));

/**
 * "Informações do cedente" (bloco 2 da tela de documentos).
 *
 * Chega pré-preenchido com o que a plataforma já sabe — nome, CPF, nascimento e
 * estado civil do ofício; telefone e e-mail do lead — pra quem atende só
 * completar o resto (pedido do Mateo em 03/12/2026).
 *
 * Com `ia`, a pessoa pode pedir à IA que leia os documentos (plano de
 * 29/12/2026). A IA só escreve nesta tela: quem grava é o "Salvar informações".
 */
export function FormCedente({
  operacaoId,
  nome,
  cpf,
  inicial,
  gravado,
  doCrm,
  mostraOrigem,
  enderecos,
  ia,
  arquivos,
  podeEditar,
}: {
  operacaoId: string;
  nome: string;
  cpf: string | null;
  inicial: DadosCedente;
  /** Só o que está no banco. O `inicial` traz também o que veio do CRM. */
  gravado: DadosCedente;
  doCrm: { telefone: string; email: string };
  /** false = parceiro externo e jurídico: a tela é a de sempre. */
  mostraOrigem: boolean;
  /** Da busca de contato, enquanto não há endereço gravado. A pessoa escolhe. */
  enderecos: EnderecoDoBanco[];
  /** null = sem IA para esta pessoa: a tela é a de sempre. */
  ia: SituacaoIA | null;
  /** Os que a IA lê. */
  arquivos: ArquivoDoc[];
  podeEditar: boolean;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(true);
  const [tela, setTela] = useState(() => telaInicial(inicial));
  const [cpfAoAbrir] = useState(cpf);
  const [pending, startTransition] = useTransition();
  const { d } = tela;

  const comIa = ia !== null;
  /** O que o banco tinha da última vez que a página veio do servidor. */
  const [base, setBase] = useState({ veio: inicial, gravado, inicial, arquivos });
  const [cobrarResposta, setCobrarResposta] = useState(false);
  /** Clicou em salvar com parte da proposta ainda esperando: ela entra antes. */
  const [segurou, setSegurou] = useState(false);
  const [foco, setFoco] = useState<CampoIA | null>(null);
  const [vendo, setVendo] = useState<ArquivoDoc | null>(null);
  const caixaDaFaixa = useRef<HTMLElement>(null);

  // A página veio de novo do servidor: salvou, enviou arquivo ou chegou um aviso.
  if (comIa && base.veio !== inicial) {
    setBase({ veio: inicial, gravado, inicial, arquivos });
    const apagados = base.arquivos.filter((a) => !arquivos.some((n) => n.id === a.id));
    setTela((t) =>
      semArquivos(
        { ...t, d: acompanhar(t.d, base.inicial, inicial, gravado) },
        apagados.map((a) => a.id),
      ),
    );
  }

  /** Pessoa jurídica preenche à mão: a IA não oferece nada. */
  const daIa = comIa && podeEditar && d.tipo_pessoa === 'fisica';
  const daBusca = mostraOrigem && podeEditar && d.tipo_pessoa === 'fisica';
  // O que veio do CRM ainda não está gravado: conta para o botão, não para o aviso de sair.
  const alterado = comIa
    ? haMudanca(d, base.gravado)
    : JSON.stringify(d) !== JSON.stringify(inicial);
  // Quem só apagou o telefone do CRM não tem o que salvar, nem o que perder.
  const naoSalvo = comIa && alterado && haMudanca(d, base.inicial);
  useAvisarAoSair(naoSalvo);

  const set = <K extends keyof DadosCedente>(k: K, v: DadosCedente[K]) => {
    setCobrarResposta(false);
    setTela((t) => digitar(t, k, v));
  };

  const leitura = useLeitura({
    operacaoId,
    ia,
    parada: !daIa || pending,
    d,
    gravado: base.gravado,
    foco,
    resto: tela.resto,
    arquivos,
    aoChegar: (c) => {
      setTela((t) => aplicar(t, c.leitura, c.mandado, c.foco, c.soResto));
      setCobrarResposta(false);
      setAberto(true);
      setSegurou(false);
      if (trazendo) toast.info('Ainda não salvou. Chegou mais uma parte da IA: confira e salve.');
    },
    aoDesistir: () => {
      setTela((t) => ({ ...t, resto: [] }));
      setSegurou(false);
    },
  });
  // Com um arquivo novo sendo lido, o resto demora: aí salvar não espera.
  const lendo = leitura.esperando || (leitura.situacao?.lendo ?? 0) > 0;
  const trazendo = segurou && daIa && tela.resto.length > 0 && !lendo;

  // O botão clicado na faixa sai da tela. E no celular o campo em uso não perde o foco sozinho.
  const focarFaixa = () => caixaDaFaixa.current?.focus({ preventScroll: true });

  function ler(quais: 'novos' | 'lidos') {
    focarFaixa();
    setTela((t) => ({ ...t, resto: [], resultado: null }));
    void leitura.ler(quais);
  }

  function salvar() {
    // Campo desligado durante o salvar perde o foco sem avisar, e no celular o toque no
    // botão não tira o foco do campo: o que esperava a pessoa sair dele entra agora.
    setFoco(null);
    if (faixa && tela.pergunta) {
      setCobrarResposta(true);
      requestAnimationFrame(() => {
        const pergunta = document.getElementById('pergunta-ia');
        pergunta?.scrollIntoView({ block: 'center' });
        pergunta?.focus({ preventScroll: true });
      });
      return;
    }
    // Sem isto a pessoa leria "salvas" e só depois o endereço apareceria na tela.
    if (daIa && tela.resto.length > 0 && !lendo) {
      setSegurou(true);
      return;
    }
    startTransition(async () => {
      const r = await salvarCedente(operacaoId, d, cpfAoAbrir, base.gravado).catch(() => null);
      if (!r?.ok) {
        toast.error(r?.error ?? 'Não deu para salvar. Confira a internet e tente de novo.');
        return;
      }
      toast.success('Informações do cedente salvas');
      setTela(salvo);
      setSegurou(false);
      // Se a página nova já chegou, vale o que ela trouxe.
      setBase((b) => (b.veio === base.veio ? { ...b, gravado: d, inicial: d } : b));
      router.refresh();
    });
  }

  const botaoVer = (documentoId: string | null) => {
    const arquivo = arquivos.find((a) => a.id === documentoId);
    return arquivo && <BotaoVer arquivo={arquivo} onVer={() => setVendo(arquivo)} />;
  };
  /** "· a IA leu na conta de luz · Ver", ao lado do título da parte. */
  const notas = (origens: Origem[] | undefined) =>
    daIa &&
    origens?.map((o) => (
      <span key={o.documentoId} className="inline-flex items-center gap-x-1 text-neutral-700">
        <span>
          <span aria-hidden>· </span>
          {o.texto}
        </span>
        {botaoVer(o.documentoId)}
      </span>
    ));
  /** Só enquanto não está gravado: depois é do cadastro, como o resto. */
  const doBanco = (k: 'telefone' | 'email') =>
    doCrm[k] && d[k] === doCrm[k] && !base.gravado[k] ? 'Veio do Banco de processos' : null;

  // Mesmo se a pessoa trocar para jurídica: o valor da IA continua no campo.
  const emDuvida = (k: keyof DadosCedente) => tela.confira.some((c) => c === k);
  const sugestoes = (onde: Sugestao['onde'], rotulo: string, alvo: string) =>
    daIa &&
    sugestoesDe(tela, onde).map((s) => (
      <Oferta
        key={`${s.origem.documentoId} ${s.texto}`}
        texto={s.texto}
        confira={textoConfira(s.campos, s.confira)}
      >
        <Button
          variant="outline"
          className="h-11 px-4 font-semibold"
          disabled={pending}
          onClick={() => {
            setTela((t) => usarSugestao(t, s));
            focar(alvo);
          }}
        >
          {rotulo}
        </Button>
        {botaoVer(s.origem.documentoId)}
      </Oferta>
    ));

  /** O que vai embaixo do campo, fora do <label>. */
  const embaixo = (k: keyof DadosCedente, nota?: ReactNode) =>
    daBusca && (
      <>
        {nota && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-1 text-sm text-neutral-700">
            {nota}
          </div>
        )}
        {sugestoes(k as CampoIA, 'Usar este', `campo-${k}`)}
      </>
    );
  const classeCampo = (k: keyof DadosCedente) =>
    `h-10 w-full rounded-md border text-sm outline-none focus:border-neutral-900 disabled:bg-neutral-50 ${
      emDuvida(k) ? 'border-amber-500 bg-amber-50' : 'border-neutral-200 bg-white'
    }`;

  const campo = (
    k: keyof DadosCedente,
    label: string,
    opts: { placeholder?: string; type?: string; className?: string; nota?: ReactNode } = {},
  ) => (
    <Campo
      id={comIa ? `campo-${k}` : undefined}
      label={label}
      confira={emDuvida(k)}
      className={opts.className}
      embaixo={embaixo(k, opts.nota)}
    >
      <input
        data-campo={k}
        type={opts.type ?? 'text'}
        value={String(d[k] ?? '')}
        onChange={(e) => set(k, e.target.value as never)}
        placeholder={opts.placeholder}
        disabled={!podeEditar || pending}
        className={`${classeCampo(k)} px-3`}
      />
    </Campo>
  );

  const selecao = (
    k: keyof DadosCedente,
    label: string,
    opcoes: [string, string][],
    opts: { className?: string; nota?: ReactNode } = {},
  ) => (
    <Campo
      id={comIa ? `campo-${k}` : undefined}
      label={label}
      confira={emDuvida(k)}
      className={opts.className}
      embaixo={embaixo(k, opts.nota)}
    >
      <select
        data-campo={k}
        value={String(d[k] ?? '')}
        onChange={(e) => set(k, e.target.value as never)}
        disabled={!podeEditar || pending}
        className={`${classeCampo(k)} px-2`}
      >
        <option value="">Selecione…</option>
        {opcoes.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Campo>
  );

  const faixa = faixaDe({
    ...leitura,
    situacao: comIa ? leitura.situacao : null,
    pessoaFisica: daIa,
    aSalvar: tela.trouxe && naoSalvo,
    resultado: tela.resultado,
  });
  const contas = daIa ? contasNaTela(tela) : [];
  // A conta de luz que a IA leu vale mais que a busca: não pergunta.
  const ofertas = daBusca && !tela.origens.endereco ? enderecos : [];
  const temConta = Boolean(d.conta.trim() || d.pix_chave.trim());

  return (
    <>
      {faixa && (
        <FaixaIA
          faixa={faixa}
          caixa={caixaDaFaixa}
          salvando={pending || trazendo}
          onLer={ler}
          onSalvar={() => {
            focarFaixa();
            salvar();
          }}
          pergunta={tela.pergunta}
          cobrarResposta={cobrarResposta}
          onResponder={(valor) => {
            setCobrarResposta(false);
            setTela((t) => responder(t, valor));
            focarFaixa();
          }}
          avisos={avisosNaTela(tela)}
          falhas={tela.falhas}
          onUsarEndereco={(a) => {
            setTela((t) => usarEndereco(t, a));
            focarFaixa();
          }}
          botaoVer={botaoVer}
        />
      )}
      {comIa && <VerArquivo arquivo={vendo} onFechar={() => setVendo(null)} />}

      <div className="mb-5 rounded-xl border border-neutral-200 bg-white">
        <button
          type="button"
          onClick={() => setAberto((a) => !a)}
          className="flex w-full items-center justify-between px-5 py-4"
        >
          <span className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <UserRound className={`size-5 ${TEXTO.operacoes}`} />
            Informações do cedente
          </span>
          <ChevronDown
            className={`size-4 text-neutral-500 transition-transform ${aberto ? 'rotate-180' : ''}`}
          />
        </button>

        {aberto && (
          <div
            className={cn(
              'space-y-6 border-t border-neutral-100 px-5 py-5',
              comIa && ABAIXO_DA_FAIXA,
            )}
            onFocus={(e) => comIa && setFoco(campoDe(e.target))}
            onBlur={(e) => comIa && setFoco(campoDe(e.relatedTarget))}
          >
            <Secao titulo="Tipo de cedente">
              <div className="flex gap-2">
                {(
                  [
                    ['fisica', 'Pessoa física', User],
                    ['juridica', 'Pessoa jurídica', Building2],
                  ] as const
                ).map(([v, l, Icone]) => (
                  <button
                    key={v}
                    type="button"
                    disabled={!podeEditar || pending}
                    onClick={() => set('tipo_pessoa', v)}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                      d.tipo_pessoa === v
                        ? 'border-sky-400 bg-sky-50 text-sky-700'
                        : 'border-neutral-200 text-neutral-700'
                    }`}
                  >
                    <Icone className="size-4" />
                    {l}
                  </button>
                ))}
              </div>
            </Secao>

            <Secao titulo="Identificação" notas={notas(tela.origens.identificacao)}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo label="Nome completo do cedente" className="sm:col-span-2">
                  <input
                    value={nome}
                    disabled
                    className="h-10 w-full rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm"
                  />
                </Campo>
                <Campo label="CPF">
                  <input
                    value={cpf ?? ''}
                    disabled
                    className="h-10 w-full rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm"
                  />
                </Campo>
                {campo('rg', 'RG', { placeholder: '00.000-000' })}
                {campo('rg_orgao', 'Órgão expedidor', { placeholder: 'SSP/AL' })}
                {campo('data_nascimento', 'Data de nascimento', { type: 'date' })}
                {campo('naturalidade', 'Naturalidade', { placeholder: 'Cidade de nascimento' })}
                {campo('naturalidade_uf', 'UF de nascimento', { placeholder: 'AL' })}
                {campo('profissao', 'Profissão', {
                  placeholder: 'Ex.: servidor público, aposentado',
                  className: 'sm:col-span-2',
                })}
              </div>
            </Secao>

            <Secao titulo="Filiação" notas={notas(tela.origens.filiacao)}>
              <div className="grid gap-4 sm:grid-cols-2">
                {campo('nome_pai', 'Nome do pai')}
                {campo('nome_mae', 'Nome da mãe')}
              </div>
              {daIa && tela.paisSemRotulo && (
                <Button
                  variant="outline"
                  className="mt-3 h-11 px-4 font-semibold"
                  disabled={pending}
                  onClick={() => setTela(trocarPais)}
                >
                  <ArrowLeftRight />
                  Trocar pai e mãe
                </Button>
              )}
            </Secao>

            <Secao titulo="Contato e estado civil">
              <div className="grid gap-4 sm:grid-cols-2">
                {campo('telefone', 'Telefone', {
                  placeholder: '(82) 90000-0000',
                  nota: doBanco('telefone'),
                })}
                {campo('email', 'E-mail', {
                  placeholder: 'email@exemplo.com',
                  type: 'email',
                  nota: doBanco('email'),
                })}
                {selecao(
                  'estado_civil',
                  'Estado civil',
                  [
                    ['solteiro', 'Solteiro(a)'],
                    ['casado', 'Casado(a)'],
                    ['divorciado', 'Divorciado(a)'],
                    ['viuvo', 'Viúvo(a)'],
                    ['uniao_estavel', 'União estável'],
                  ],
                  {
                    nota: tela.origens.estado_civil?.map((o) => (
                      <Fragment key={o.documentoId}>
                        {o.texto.replace(/^a/, 'A')}
                        {botaoVer(o.documentoId)}
                      </Fragment>
                    )),
                  },
                )}
                <label
                  className={`flex gap-2 text-sm text-neutral-700 ${
                    // Com a nota embaixo do estado civil, a linha cresce: não acompanha.
                    daIa && tela.origens.estado_civil ? 'items-start sm:pt-9' : 'items-end pb-2'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={d.e_notariado}
                    disabled={!podeEditar || pending}
                    onChange={(e) => set('e_notariado', e.target.checked)}
                  />
                  Cedente tem e-Notariado
                </label>
              </div>
            </Secao>

            <Secao
              id={comIa || ofertas.length > 0 ? 'parte-endereco' : undefined}
              titulo="Endereço residencial"
              notas={
                ofertas.some((e) => enderecoEmUso(d, e)) ? (
                  <span className="text-neutral-700">
                    <span aria-hidden>· </span>Veio do Banco de processos
                  </span>
                ) : (
                  notas(tela.origens.endereco)
                )
              }
            >
              {ofertas.length > 0 && (
                <div className="mb-4 rounded-lg border border-sky-300 bg-sky-50 text-sm text-neutral-900">
                  <p className="px-3 pt-3 pb-2 text-base font-semibold">
                    {ofertas.length === 1
                      ? 'O Banco de processos tem um endereço. O credor mora nele?'
                      : `O Banco de processos tem ${ofertas.length} endereços. Em qual o credor mora?`}
                  </p>
                  <ul className="divide-y divide-sky-200">
                    {ofertas.map((e) => (
                      <li
                        key={e.texto}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2"
                      >
                        <span className="min-w-0 flex-1 basis-56 break-words">
                          <span className="block font-semibold">
                            {juntar(e.campos.logradouro, e.campos.numero, e.campos.complemento)}
                          </span>
                          {juntar(e.campos.bairro, `${e.campos.cidade}/${e.campos.uf}`)}
                          {e.campos.cep && (
                            <span className="whitespace-nowrap"> · CEP {e.campos.cep}</span>
                          )}
                        </span>
                        {enderecoEmUso(d, e) ? (
                          <EmUso />
                        ) : (
                          <Button
                            variant="outline"
                            className="h-11 px-4 font-semibold"
                            aria-label={`Usar este endereço: ${e.texto}`}
                            disabled={pending}
                            onClick={() => {
                              setTela((t) => usarEnderecoDoBanco(t, e));
                              focar('parte-endereco');
                            }}
                          >
                            Usar este endereço
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-3">
                {campo('cep', 'CEP', { placeholder: '00000-000' })}
                {campo('numero', 'Número')}
                {campo('complemento', 'Complemento', { placeholder: 'Apto, bloco…' })}
                {campo('logradouro', 'Logradouro', {
                  placeholder: 'Rua, avenida…',
                  className: 'sm:col-span-3',
                })}
                {campo('bairro', 'Bairro')}
                {campo('cidade', 'Cidade')}
                {selecao(
                  'uf',
                  'UF',
                  UFS.map((u) => [u, u]),
                )}
              </div>
              {sugestoes('endereco', 'Usar este endereço', 'parte-endereco')}
            </Secao>

            <Secao
              id={comIa ? 'parte-banco' : undefined}
              titulo="Dados bancários"
              notas={notas(tela.origens.conta)}
            >
              {contas.length > 0 && (
                <div className="mb-4">
                  {contas.length > 1 && (
                    <p className="text-base font-semibold text-neutral-900">
                      Há {contas.length === 2 ? 'duas' : contas.length} contas. Qual é a certa?
                    </p>
                  )}
                  {contas.map((c) => (
                    <Oferta
                      key={`${c.origem.documentoId} ${c.texto}`}
                      texto={c.texto}
                      confira={textoConfira(c.campos, c.confira)}
                    >
                      {contaEmUso(d, c) ? (
                        <EmUso />
                      ) : (
                        <Button
                          variant={contas.length > 1 || temConta ? 'outline' : 'default'}
                          className="h-11 px-4 font-semibold"
                          disabled={pending}
                          onClick={() => {
                            setTela((t) => usarConta(t, c));
                            focar('parte-banco');
                          }}
                        >
                          {contas.length > 1 || temConta ? 'Usar esta' : 'Está certo, usar'}
                        </Button>
                      )}
                      {botaoVer(c.origem.documentoId)}
                    </Oferta>
                  ))}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {campo('banco', 'Banco', { placeholder: 'Nome ou código do banco' })}
                {campo('agencia', 'Agência', { placeholder: '0000' })}
                {campo('conta', 'Conta', { placeholder: '00000-0' })}
                {selecao('tipo_conta', 'Tipo de conta', [
                  ['corrente', 'Corrente'],
                  ['poupanca', 'Poupança'],
                  ['pagamento', 'Pagamento'],
                ])}
                {selecao('pix_tipo', 'Tipo de chave PIX', [
                  ['cpf', 'CPF'],
                  ['cnpj', 'CNPJ'],
                  ['email', 'E-mail'],
                  ['telefone', 'Telefone'],
                  ['aleatoria', 'Aleatória'],
                ])}
                {campo('pix_chave', 'Chave PIX')}
              </div>
            </Secao>

            {podeEditar && (
              <div className="flex justify-end">
                <Button
                  onClick={salvar}
                  disabled={pending || trazendo || !alterado}
                  className={comIa ? 'h-11 px-4' : undefined}
                >
                  {pending || trazendo ? <Spinner /> : <Save className="size-4" />}
                  Salvar informações
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** O campo em que o foco está, ou para onde ele vai. */
const campoDe = (alvo: EventTarget | null) =>
  alvo instanceof HTMLElement ? ((alvo.dataset.campo as CampoIA | undefined) ?? null) : null;

function Secao({
  id,
  titulo,
  notas,
  children,
}: {
  id?: string;
  titulo: string;
  /** De onde a IA tirou os dados desta parte. */
  notas?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div
        id={id}
        tabIndex={id ? -1 : undefined}
        className="mb-3 flex flex-wrap items-center gap-x-1.5 border-b border-neutral-100 pb-2 text-sm outline-none"
      >
        <h4 className="font-semibold text-neutral-900">{titulo}</h4>
        {notas}
      </div>
      {children}
    </section>
  );
}

function Campo({
  id,
  label,
  confira,
  className,
  embaixo,
  children,
}: {
  id?: string;
  label: string;
  /** A IA teve dúvida: a palavra vai junto do nome, para não ser só a cor. */
  confira?: boolean;
  className?: string;
  /** Botões do campo. Dentro do <label>, clicar no nome apertaria o botão. */
  embaixo?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div id={id} tabIndex={id ? -1 : undefined} className={`outline-none ${className ?? ''}`}>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-neutral-700">
          {label} {confira && <SeloConfira />}
        </span>
        {children}
      </label>
      {embaixo}
    </div>
  );
}

const juntar = (...partes: string[]) => partes.filter(Boolean).join(', ');

const EmUso = () => (
  <span className="inline-flex h-11 items-center gap-1.5 px-1 font-semibold text-green-700">
    <Check className="size-4" aria-hidden />
    Em uso
  </span>
);

/** O que a IA achou e a pessoa decide se usa. */
function Oferta({
  texto,
  confira,
  children,
}: {
  texto: string;
  confira: string | null;
  children: ReactNode;
}) {
  return (
    <div className="mt-2 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-neutral-900">
      <p className="font-medium break-words">{texto}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {confira && <SeloConfira texto={confira} />}
        {children}
      </div>
    </div>
  );
}
