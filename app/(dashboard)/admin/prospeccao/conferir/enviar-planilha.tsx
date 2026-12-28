'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, RotateCcw, SearchCheck, Upload } from 'lucide-react';
import { AvisoPdf } from '@/components/ui/aviso-pdf';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { traduzirAcentos } from '@/lib/conferencia/acentos';
import {
  lerAba,
  MAX_COLUNAS,
  melhorAba,
  montarLinhas,
  proximoPedaco,
  tempoEstimado,
  type AbaLida,
  type Campo,
  type Colunas,
  type Montagem,
} from '@/lib/conferencia/planilha';
import { MAX_LINHAS } from '@/lib/conferencia/tipos';
import { mascararCnj } from '@/lib/djen/mappers';
import { apagarConferencia, criarConferencia, enviarLinhas, iniciarConferencia } from './actions';
import { BOTAO_BANCO, CAMINHO, fmtBRL, fmtNum } from './textos';

/** A lib `xlsx` é pesada: só baixa depois que a pessoa escolhe um arquivo. */
type Xlsx = typeof import('xlsx');

/** Planilha formatada até o fim do Excel tem 1 milhão de linhas vazias. */
const LINHAS_LIDAS = 20_000;

function matrizDa(XLSX: Xlsx, aba: import('xlsx').WorkSheet | undefined): unknown[][] {
  if (!aba?.['!ref']) return [];
  const { e } = XLSX.utils.decode_range(aba['!ref']);
  return XLSX.utils.sheet_to_json<unknown[]>(aba, {
    header: 1,
    defval: null,
    raw: true,
    // Desde a linha 1: o aviso "linha 12" tem que bater com o que ela vê no Excel.
    range: {
      s: { r: 0, c: 0 },
      e: { r: Math.min(e.r, LINHAS_LIDAS), c: Math.min(e.c, MAX_COLUNAS - 1) },
    },
  });
}

/** CSV do Excel brasileiro costuma vir no alfabeto antigo do Windows. */
function textoDo(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/** A lib conta os separadores do começo e erra quando os nomes têm muita vírgula. */
function separador(texto: string): { FS?: string } {
  const linhas = texto
    .replace(/"[^"]*"/g, '')
    .split(/\r?\n/)
    // Título ou rodapé solto não diz nada sobre o separador.
    .filter((l) => /[;,]/.test(l))
    .slice(0, 20);
  return linhas.length > 0 && linhas.every((l) => l.includes(';')) ? { FS: ';' } : {};
}

async function abrir(f: File): Promise<AbaLida[]> {
  const XLSX = await import('xlsx');
  const buf = await f.arrayBuffer();
  // Pelo conteúdo, não pelo nome: muito sistema exporta texto ou HTML com nome .xls.
  // Zero no começo é arquivo do Excel (ou UTF-16, que a lib lê); PK é xlsx.
  const comeco = new Uint8Array(buf, 0, Math.min(1024, buf.byteLength));
  const doExcel = comeco.includes(0) || (comeco[0] === 0x50 && comeco[1] === 0x4b);
  // raw: sem isto a lib lê "87.430,50" como 87,43 e corta o número do precatório.
  const opcoes = { cellDates: true, raw: true };
  let livro: import('xlsx').WorkBook;
  if (doExcel) livro = XLSX.read(buf, { type: 'array', ...opcoes });
  else {
    const lido = textoDo(buf);
    // A lib não traduz os acentos escritos como código ("Or&ccedil;amento").
    const texto = /<(?:table|html)\b/i.test(lido) ? traduzirAcentos(lido) : lido;
    livro = XLSX.read(texto, { type: 'string', ...opcoes, ...separador(texto) });
  }
  const abas = livro.SheetNames.map((nome) => lerAba(nome, matrizDa(XLSX, livro.Sheets[nome])));
  // Aba escondida a pessoa não acha no Excel dela: só entra se nenhuma visível servir.
  const visiveis = abas.filter((_, i) => !livro.Workbook?.Sheets?.[i]?.Hidden);
  return visiveis.some((a) => a.proposta.numero !== null) ? visiveis : abas;
}

type Lida = { abas: AbaLida[]; aba: number; colunas: Colunas };
type Envio = { id: string | null; enviadas: number; estado: 'parado' | 'enviando' | 'caiu' };
const SEM_ENVIO: Envio = { id: null, enviadas: 0, estado: 'parado' };

/** Internet caindo vira a mesma resposta de erro que o servidor daria. */
async function pedir<T>(acao: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await acao();
  } catch {
    return { ok: false, error: 'A internet caiu no meio do envio.' };
  }
}

export function EnviarPlanilha() {
  const router = useRouter();
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [lida, setLida] = useState<Lida | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [envio, setEnvio] = useState<Envio>(SEM_ENVIO);
  // O envio continua se a pessoa mudar de página: não pode puxá-la de volta.
  const naTela = useRef(true);
  useEffect(() => {
    naTela.current = true;
    return () => {
      naTela.current = false;
    };
  }, []);

  const aba = lida?.abas[lida.aba];
  const montagem = useMemo(
    () => (aba && lida ? montarLinhas(aba, lida.colunas) : null),
    [aba, lida],
  );
  // Depois que a primeira parte subiu, trocar coluna misturaria duas leituras.
  const travado = envio.estado !== 'parado';

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    // Sem limpar, escolher o mesmo arquivo de novo não faz nada.
    e.target.value = '';
    if (!f) return;
    setArquivo(f.name);
    setLida(null);
    setErro(null);
    setPdf(null);
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      setPdf(f.name);
      return;
    }
    setLendo(true);
    try {
      const abas = await abrir(f);
      const melhor = melhorAba(abas);
      if (!abas[melhor]?.titulos.length) {
        setErro('Esta planilha está vazia.');
        return;
      }
      setNome(f.name.replace(/\.[^.]+$/, '').slice(0, 200));
      setLida({ abas, aba: melhor, colunas: abas[melhor].proposta });
    } catch (err) {
      console.error('[conferencia] abrir planilha:', err);
      setErro('Não consegui abrir este arquivo. Salve como Excel (.xlsx), sem senha, e tente.');
    } finally {
      setLendo(false);
    }
  }

  function trocarColuna(campo: Campo, coluna: number | null) {
    if (!lida) return;
    // Uma coluna serve a um campo só: quem estava com ela fica sem.
    const colunas = Object.fromEntries(
      Object.entries(lida.colunas).map(([c, v]) => [c, coluna !== null && v === coluna ? null : v]),
    ) as Colunas;
    setLida({ ...lida, colunas: { ...colunas, [campo]: coluna } });
  }

  async function enviar() {
    if (!aba || !montagem) return;
    const { linhas } = montagem;
    let { id, enviadas } = envio;
    const parar = (motivo: string) => {
      setErro(motivo);
      setEnvio({ id, enviadas, estado: 'caiu' });
      if (!naTela.current)
        toast.error('A planilha não terminou de subir. Suba de novo em Conferir planilha.');
    };
    setErro(null);
    setEnvio({ id, enviadas, estado: 'enviando' });

    if (id === null) {
      const r = await pedir(() => criarConferencia({ nome: nome.trim(), colunas: aba.titulos }));
      if (!r.ok) {
        // Nada subiu ainda: dá para arrumar o nome ou as colunas e clicar de novo.
        setErro(r.error);
        setEnvio(SEM_ENVIO);
        return;
      }
      id = r.id;
    }
    const conferencia = id;
    while (enviadas < linhas.length) {
      const pedaco = proximoPedaco(linhas, enviadas);
      const inicio = enviadas;
      const r = await pedir(() => enviarLinhas({ id: conferencia, inicio, linhas: pedaco }));
      if (!r.ok) return parar(r.error);
      enviadas += pedaco.length;
      setEnvio({ id, enviadas, estado: 'enviando' });
    }
    const r = await pedir(() => iniciarConferencia(conferencia));
    if (!r.ok) return parar(r.error);
    const destino = `${CAMINHO}/${conferencia}`;
    if (naTela.current) router.push(destino);
    else
      toast.success('Planilha enviada. O sino avisa quando terminar.', {
        action: { label: 'Abrir', onClick: () => router.push(destino) },
      });
  }

  function comecarDeNovo() {
    // O que subiu pela metade não serve para nada. Se falhar, o servidor limpa depois.
    if (envio.id) void pedir(() => apagarConferencia(envio.id!));
    setEnvio(SEM_ENVIO);
    setErro(null);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Escolha a planilha</CardTitle>
        </CardHeader>
        <CardContent>
          <label
            htmlFor="planilha"
            aria-disabled={travado || lendo}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-6 py-8 text-center transition-colors focus-within:border-neutral-500 hover:border-neutral-400 hover:bg-neutral-100 aria-disabled:pointer-events-none aria-disabled:opacity-60"
          >
            {lendo ? (
              <Spinner size={8} className="text-neutral-400" />
            ) : (
              <Upload className="size-8 text-neutral-400" aria-hidden />
            )}
            <span className="max-w-full text-base font-medium break-words text-neutral-900">
              {lendo ? 'Lendo a planilha…' : (arquivo ?? 'Clique para escolher a planilha')}
            </span>
            <span className="text-sm text-neutral-700">
              {arquivo && !lendo
                ? 'Clique para trocar de arquivo.'
                : 'Excel ou CSV, com o número de cada precatório.'}
            </span>
            <input
              id="planilha"
              type="file"
              accept=".xlsx,.xls,.csv,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/pdf"
              onChange={escolher}
              disabled={travado || lendo}
              className="sr-only"
            />
          </label>
          {pdf && <AvisoPdf nomeArquivo={pdf} />}
          {!lida && erro && <Erro>{erro}</Erro>}
        </CardContent>
      </Card>

      {lida && aba && montagem && (
        <Card>
          <CardHeader>
            <CardTitle>2. Veja se está certo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <Achado m={montagem} colunas={lida.colunas} />

            <section>
              <h3 className="mb-3 text-sm font-semibold text-neutral-900">
                O que é cada coluna da planilha
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {lida.abas.length > 1 && (
                  <Escolha
                    rotulo="Aba"
                    valor={lida.aba}
                    opcoes={lida.abas.map((a) => a.nome)}
                    disabled={travado}
                    onChange={(i) =>
                      i !== null && setLida({ ...lida, aba: i, colunas: lida.abas[i]!.proposta })
                    }
                  />
                )}
                {CAMPOS.map(({ campo, rotulo }) => (
                  <Escolha
                    key={campo}
                    rotulo={rotulo}
                    valor={lida.colunas[campo]}
                    opcoes={aba.titulos}
                    vazio={campo === 'numero' ? 'Escolha a coluna…' : 'Não tem'}
                    disabled={travado}
                    onChange={(i) => trocarColuna(campo, i)}
                  />
                ))}
              </div>
            </section>

            {montagem.linhas.length > 0 && <Previa m={montagem} />}

            <div className="max-w-xl">
              <Label htmlFor="nome-planilha" className="mb-2">
                Nome da lista
              </Label>
              <Input
                id="nome-planilha"
                value={nome}
                maxLength={200}
                onChange={(e) => setNome(e.target.value)}
                disabled={travado}
              />
            </div>

            {erro && (
              <Erro>
                {erro}
                {envio.enviadas > 0 &&
                  ` ${linhas(envio.enviadas)} já ${envio.enviadas === 1 ? 'subiu' : 'subiram'}.`}
              </Erro>
            )}

            {envio.estado === 'enviando' ? (
              <Enviando enviadas={envio.enviadas} total={montagem.linhas.length} />
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  onClick={enviar}
                  disabled={
                    montagem.precatorios === 0 ||
                    montagem.linhas.length > MAX_LINHAS ||
                    !nome.trim()
                  }
                  className={BOTAO_BANCO}
                >
                  <SearchCheck className="size-4" />
                  {envio.estado === 'caiu'
                    ? 'Continuar de onde parou'
                    : montagem.precatorios === 0
                      ? 'Conferir'
                      : `Conferir ${precatorios(montagem.precatorios)}`}
                </Button>
                {envio.estado === 'caiu' && (
                  <Button variant="ghost" onClick={comecarDeNovo} className="h-11">
                    <RotateCcw className="size-4" />
                    Começar de novo
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const precatorios = (n: number) => `${fmtNum(n)} ${n === 1 ? 'precatório' : 'precatórios'}`;
const linhas = (n: number) => `${fmtNum(n)} ${n === 1 ? 'linha' : 'linhas'}`;

const CAMPOS: { campo: Campo; rotulo: string }[] = [
  { campo: 'numero', rotulo: 'Número do precatório' },
  { campo: 'valor', rotulo: 'Valor' },
  { campo: 'orcamento', rotulo: 'Orçamento (ano)' },
  { campo: 'natureza', rotulo: 'Natureza' },
  { campo: 'origem', rotulo: 'Processo de origem' },
];

/** O que deu para entender da planilha e o que ficou de fora. */
function Achado({ m, colunas }: { m: Montagem; colunas: Colunas }) {
  if (colunas.numero === null)
    return (
      <Atencao>
        Não achei a coluna com o número do precatório. Escolha a coluna aqui embaixo. O processo de
        origem é outro número e não serve.
      </Atencao>
    );
  const semValor = m.linhas.filter((l) => l.valor === null).length;
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xl font-semibold text-neutral-900">
          {m.precatorios === 0
            ? 'Não achei nenhum precatório de Alagoas'
            : `Achei ${precatorios(m.precatorios)} de Alagoas`}
        </p>
        {m.precatorios > 0 && (
          <>
            <p className="mt-1 text-sm text-neutral-700 tabular-nums">
              {colunas.valor !== null && (
                <b className="font-semibold text-neutral-900">{fmtBRL(m.soma)}</b>
              )}
              {m.linhasDeAlagoas > m.precatorios &&
                `${colunas.valor !== null ? ', em' : 'Em'} ${linhas(m.linhasDeAlagoas)}: o mesmo precatório pode ter uma por ano`}
              {(colunas.valor !== null || m.linhasDeAlagoas > m.precatorios) && '.'}
            </p>
            <p className="mt-1 text-sm text-neutral-700">
              Leva {tempoEstimado(m.precatorios)}. Depois do envio, pode fechar a página: o sino
              avisa quando terminar.
            </p>
          </>
        )}
      </div>

      {m.linhasDeAlagoas > 0 && m.pareceOrigem && (
        <Atencao>
          Estes números parecem ser do processo de origem, e a venda sai no número do precatório.
          Veja se a coluna escolhida aqui embaixo está certa.
        </Atencao>
      )}
      {m.linhas.length > MAX_LINHAS && (
        <Atencao>
          São {linhas(m.linhas.length)}, e o máximo é {fmtNum(MAX_LINHAS)} por vez. Divida em
          planilhas de até {fmtNum(MAX_LINHAS)} linhas.
        </Atencao>
      )}
      {m.fora.qtd > 0 && (
        <Atencao>
          {linhas(m.fora.qtd)} {m.fora.qtd === 1 ? 'fica' : 'ficam'} de fora:{' '}
          {m.fora.exemplos.map((x) => `linha ${fmtNum(x.linha)}, ${x.motivo}`).join('; ')}
          {m.fora.qtd > m.fora.exemplos.length && '; e outras'}.
          {m.fora.cortados > 0 &&
            ' O Excel corta número comprido: peça a lista com o número escrito como texto.'}
        </Atencao>
      )}
      {m.outroTribunal > 0 && (
        <Atencao>
          {linhas(m.outroTribunal)} de outro tribunal. Por enquanto a conferência só lê Alagoas:{' '}
          {m.outroTribunal === 1 ? 'ela volta' : 'elas voltam'} sem resposta.
        </Atencao>
      )}
      {colunas.valor !== null && semValor > 0 && (
        <Atencao>{linhas(semValor)} sem valor que dê para ler. Não entram na soma.</Atencao>
      )}
    </div>
  );
}

function Previa({ m }: { m: Montagem }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold text-neutral-900">
        {m.linhas.length > 5 ? 'As 5 primeiras linhas' : 'As linhas'}
      </h3>
      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-sm whitespace-nowrap">
          <thead className="bg-neutral-50 text-xs text-neutral-600">
            <tr>
              <th className="px-3 py-2.5 text-left font-medium">Precatório</th>
              <th className="px-3 py-2.5 text-right font-medium">Valor</th>
              <th className="px-3 py-2.5 text-left font-medium">Orçamento</th>
              <th className="px-3 py-2.5 text-left font-medium">Natureza</th>
              <th className="px-3 py-2.5 text-left font-medium">Processo de origem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {m.linhas.slice(0, 5).map((l, i) => (
              <tr key={i}>
                <td className="px-3 py-3 font-mono text-xs">{mascararCnj(l.numero)}</td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {l.valor === null ? '-' : fmtBRL(l.valor)}
                </td>
                <td className="px-3 py-3 tabular-nums">{l.orcamento ?? '-'}</td>
                <td className="max-w-48 truncate px-3 py-3">{l.natureza ?? '-'}</td>
                <td className="px-3 py-3 font-mono text-xs">
                  {l.origem ? mascararCnj(l.origem) : '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Enviando({ enviadas, total }: { enviadas: number; total: number }) {
  return (
    <div role="status" className="max-w-xl space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium text-neutral-900 tabular-nums">
        <Spinner className="text-[#2f5fe3]" />
        {enviadas < total
          ? `Enviando ${fmtNum(enviadas)} de ${linhas(total)}`
          : 'Tudo enviado. Abrindo o resultado…'}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-neutral-200">
        <div
          className="h-full rounded-full bg-[#2f5fe3] transition-[width]"
          style={{ width: `${(enviadas / total) * 100}%` }}
        />
      </div>
      <p className="text-sm text-neutral-700">Não feche a página até terminar de enviar.</p>
    </div>
  );
}

/** Select do navegador: no celular abre a lista grande do próprio aparelho. */
function Escolha({
  rotulo,
  valor,
  opcoes,
  vazio,
  disabled,
  onChange,
}: {
  rotulo: string;
  valor: number | null;
  opcoes: string[];
  /** Texto da opção "nenhuma". Sem ele, alguma tem que estar escolhida. */
  vazio?: string;
  disabled: boolean;
  onChange: (i: number | null) => void;
}) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="mb-1.5 block font-medium text-neutral-800">{rotulo}</span>
      <select
        value={valor ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        disabled={disabled}
        className="h-10 w-full rounded-lg border border-neutral-200 bg-white px-2 text-neutral-900 disabled:opacity-60"
      >
        {vazio && <option value="">{vazio}</option>}
        {opcoes.map((o, i) => (
          <option key={i} value={i}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function Atencao({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Erro({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="mt-4 flex gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
