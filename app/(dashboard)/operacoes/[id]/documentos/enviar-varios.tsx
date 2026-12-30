'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertCircle, CheckCircle2, Eye, FileText, Files, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { MimeAceito } from '@/lib/documentos/arquivo';
import { doItem } from '@/lib/documentos/blocos';
import { sugerirTipo } from '@/lib/documentos/sugerir-tipo';
import { labelTipoDoc } from '@/lib/documentos-checklist';
import { conferirArquivo, enviarDocumento } from '../enviar-documento';
import type { BlocoView } from './painel-documentos';

/**
 * "Enviar vários" (achado 18 do teste de 22/12): na DD Fiscal o estagiário fez
 * 14 envios, um de cada vez. Aqui escolhe todos os arquivos juntos, confere o
 * tipo de cada um (sugerido pelo nome, quando o nome deixa claro) e manda.
 *
 * Sobe um por vez. Se um falha, os outros continuam e só ele fica na lista
 * para tentar de novo.
 */

type Linha = {
  id: number;
  file: File;
  mime: MimeAceito | null;
  /** Valor do enum `tipo_documento`; vazio enquanto a pessoa não escolheu. */
  tipo: string;
  /** recusado = tamanho ou formato errado: não adianta tentar de novo. */
  estado: 'pronto' | 'recusado' | 'enviando' | 'enviado' | 'falhou';
  erro: string | null;
};

const arquivos = (n: number) => `${n} ${n === 1 ? 'arquivo' : 'arquivos'}`;

/** O que pede atenção vem primeiro: numa lista de 14, o resto fica na rolagem. */
function ordenar(ls: Linha[]): Linha[] {
  const peso = (l: Linha) => {
    if (l.estado === 'enviado') return 3;
    if (l.erro) return 0;
    return l.tipo ? 2 : 1;
  };
  return [...ls].sort((a, b) => peso(a) - peso(b));
}

const naoEntraram = (n: number) => `${arquivos(n)} não ${n === 1 ? 'entrou' : 'entraram'}`;

const chave = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

export function EnviarVarios({
  operacaoId,
  blocos,
  blocoAtual,
  tiposComArquivo,
  casamentoNaDeNascimento,
}: {
  operacaoId: string;
  blocos: BlocoView[];
  /** O bloco aberto na tela vem primeiro na lista de tipos. */
  blocoAtual: BlocoView;
  /** Tipos que já têm arquivo na operação. */
  tiposComArquivo: ReadonlySet<string>;
  /** Sem estado civil só há a linha de nascimento, e é nela que a IA lê a de casamento. */
  casamentoNaDeNascimento: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const proximoId = useRef(1);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [aberto, setAberto] = useState(false);
  /** Lendo o começo dos arquivos: numa pasta de nuvem pode demorar. */
  const [conferindo, setConferindo] = useState(false);
  /** Qual da fila está subindo; null = nada subindo. */
  const [progresso, setProgresso] = useState<{ n: number; total: number } | null>(null);
  const enviando = progresso !== null;

  // Fechar a aba no meio do envio perderia o que falta sem avisar.
  useEffect(() => {
    if (!enviando) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [enviando]);

  const grupos = [blocoAtual, ...blocos.filter((b) => b.key !== blocoAtual.key)];
  const aEnviar = linhas.filter((l) => l.estado === 'pronto' || l.estado === 'falhou');
  const semTipo = aEnviar.filter((l) => !l.tipo).length;
  const enviados = linhas.filter((l) => l.estado === 'enviado').length;
  const falhas = linhas.filter((l) => l.estado === 'falhou').length;
  const recusados = linhas.filter((l) => l.estado === 'recusado').length;

  const fora = falhas + recusados;

  function situacao(): string {
    if (progresso) return `Enviando ${progresso.n} de ${progresso.total}. Não feche esta janela.`;
    if (conferindo) return 'Abrindo os arquivos…';
    if (semTipo > 0) return `Falta escolher o tipo de ${arquivos(semTipo)}.`;
    if (fora === 0) return 'PDF, JPG ou PNG, até 20 MB cada.';
    const motivo = 'O motivo está no começo da lista.';
    if (enviados > 0)
      return `${enviados} ${enviados === 1 ? 'entrou' : 'entraram'}, ${fora} não. ${motivo}`;
    return `${naoEntraram(fora)}. ${motivo}`;
  }

  const rotulo = (tipo: string) =>
    blocos.flatMap((b) => b.itens).find((i) => i.tipo === tipo)?.label ?? tipo;

  /** A linha onde este tipo entra, ou '' se não há (a de divorciado aceita duas certidões). */
  const linhaDe = (tipo: string | null) =>
    (tipo && blocos.flatMap((b) => b.itens).find((i) => doItem(i, tipo))?.tipo) || '';

  const mudar = (id: number, novo: Partial<Linha>) =>
    setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...novo } : l)));

  async function escolher(files: FileList | null) {
    // Cópia: o FileList esvazia quando o campo é limpo.
    const novos = Array.from(files ?? []);
    if (novos.length === 0) return;
    setConferindo(true);
    const conferidos = await Promise.all(novos.map(conferirArquivo));
    const novas = novos.map((file, i): Linha => {
      const c = conferidos[i]!;
      const sugerido = sugerirTipo(file.name);
      return {
        id: proximoId.current++,
        file,
        mime: c.ok ? c.mime : null,
        tipo: linhaDe(sugerido),
        estado: c.ok ? 'pronto' : 'recusado',
        erro: c.ok ? null : c.error,
      };
    });
    const escolhidos = new Set(novos.map(chave));
    // Escolheu de novo um que deu problema: o novo toma o lugar do velho.
    const continua = (l: Linha) => !(l.erro && escolhidos.has(chave(l.file)));
    setLinhas((ls) => ordenar([...ls.filter(continua), ...novas]));
    setConferindo(false);
    setAberto(true);
  }

  function fechar() {
    setAberto(false);
    setLinhas([]);
  }

  function tirar(id: number) {
    const resto = linhas.filter((l) => l.id !== id);
    // Só sobrou o que já entrou (ou nada): não há mais o que fazer aqui.
    if (resto.every((l) => l.estado === 'enviado')) fechar();
    else setLinhas(resto);
  }

  /** Abre o arquivo do computador numa aba, para saber o que é "scan0003.pdf". */
  function ver(l: Linha) {
    if (!l.mime) return;
    // Com o tipo conferido pelos bytes, e não o que o navegador disse.
    const url = URL.createObjectURL(new Blob([l.file], { type: l.mime }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function enviar() {
    if (enviando || conferindo || aEnviar.length === 0 || semTipo > 0) return;
    const naoForam: string[] = [];
    for (const [i, l] of aEnviar.entries()) {
      setProgresso({ n: i + 1, total: aEnviar.length });
      mudar(l.id, { estado: 'enviando', erro: null });
      const r = await enviarDocumento(l.file, operacaoId, l.tipo);
      if (!r.ok) naoForam.push(l.file.name);
      mudar(l.id, r.ok ? { estado: 'enviado' } : { estado: 'falhou', erro: r.error });
    }
    setProgresso(null);
    setLinhas(ordenar);
    router.refresh();
    const foram = aEnviar.length - naoForam.length;
    if (foram > 0) toast.success(`${arquivos(foram)} ${foram === 1 ? 'enviado' : 'enviados'}`);
    // Com os nomes: se a pessoa saiu da tela no meio, só este aviso conta.
    if (naoForam.length > 0) toast.error(`${naoEntraram(naoForam.length)}: ${naoForam.join(', ')}`);
    else if (recusados === 0) fechar();
  }

  function aviso(l: Linha): string | null {
    if (l.estado === 'enviado' || l.estado === 'recusado') return null;
    const outras = linhas.filter((o) => o.id !== l.id && o.estado !== 'recusado');
    // Pode ser de propósito (um PDF com duas certidões), mas a pessoa precisa saber.
    if (outras.some((o) => chave(o.file) === chave(l.file)))
      return 'Este mesmo arquivo está duas vezes na lista.';
    if (!l.tipo) {
      const sugerido = sugerirTipo(l.file.name);
      if (casamentoNaDeNascimento && sugerido === 'certidao_casamento')
        return 'Envie em Certidão de nascimento. A IA confere o estado civil.';
      // Casado só tem a linha de casamento; solteiro, só a de nascimento.
      return sugerido && !linhaDe(sugerido)
        ? `Parece ${labelTipoDoc(sugerido).toLowerCase()}, que não está na lista por causa do estado civil do cedente. Confira o estado civil na Etapa 2 ou escolha "Documentos diversos (pessoais)".`
        : null;
    }
    if (l.tipo.startsWith('diversos_')) return null;
    // Pode ser frente e verso, ou engano.
    if (outras.some((o) => o.tipo === l.tipo))
      return 'Outro arquivo desta lista está com o mesmo tipo.';
    if (tiposComArquivo.has(l.tipo)) return 'Este tipo já tem arquivo. O novo entra junto.';
    return null;
  }

  const titulo = enviando
    ? 'Enviando os arquivos'
    : enviados > 0 && fora > 0
      ? naoEntraram(fora)
      : 'Que documento é cada um?';

  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept=".pdf,.jpg,.jpeg,.png"
        className="hidden"
        onChange={(e) => {
          void escolher(e.target.files);
          e.target.value = '';
        }}
      />
      <Button size="sm" disabled={conferindo} onClick={() => input.current?.click()}>
        {conferindo ? <Spinner /> : <Files className="size-4" />}
        {conferindo ? 'Abrindo os arquivos…' : 'Enviar vários'}
      </Button>

      <Dialog
        open={aberto}
        // Clique fora e Esc não fecham com arquivo por enviar: perderia os tipos
        // já escolhidos. Para desistir, Cancelar.
        disablePointerDismissal
        onOpenChange={(abrir) => {
          if (!abrir && !enviando && aEnviar.length === 0) fechar();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex max-h-[88dvh] flex-col gap-0 p-0 sm:max-w-2xl"
        >
          <DialogHeader className="border-b border-neutral-200 p-5">
            <DialogTitle className="text-lg font-semibold">{titulo}</DialogTitle>
            <DialogDescription>
              {enviando || enviados > 0
                ? 'Os que já entraram estão marcados como "Enviado".'
                : 'O tipo já escolhido veio do nome do arquivo. Confira antes de enviar.'}
            </DialogDescription>
          </DialogHeader>

          <ul className="min-h-0 flex-1 divide-y divide-neutral-100 overflow-y-auto px-5">
            {linhas.map((l) => {
              const nota = aviso(l);
              return (
                <li key={l.id} className="py-4">
                  <div className="flex items-center gap-2">
                    {l.estado === 'enviando' ? (
                      <Spinner />
                    ) : l.estado === 'enviado' ? (
                      <CheckCircle2 className="size-4 shrink-0 text-green-600" />
                    ) : l.erro ? (
                      <AlertCircle className="size-4 shrink-0 text-red-600" />
                    ) : (
                      <FileText className="size-4 shrink-0 text-neutral-400" />
                    )}
                    <span className="min-w-0 flex-1 text-sm font-medium break-words text-neutral-900">
                      {l.file.name}
                    </span>
                    {l.mime && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-sky-700"
                        aria-label={`Ver ${l.file.name}`}
                        onClick={() => ver(l)}
                      >
                        <Eye className="size-4" />
                        Ver
                      </Button>
                    )}
                    {!enviando && l.estado !== 'enviado' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Tirar ${l.file.name}`}
                        onClick={() => tirar(l.id)}
                      >
                        <X className="size-4" />
                        Tirar
                      </Button>
                    )}
                  </div>

                  {l.estado === 'enviado' && (
                    <p className="mt-0.5 ml-6 text-sm text-green-700">Enviado: {rotulo(l.tipo)}</p>
                  )}

                  {l.estado !== 'recusado' && l.estado !== 'enviado' && (
                    <select
                      value={l.tipo}
                      onChange={(e) => mudar(l.id, { tipo: e.target.value })}
                      disabled={enviando}
                      aria-label={`Tipo do documento ${l.file.name}`}
                      className={`mt-2 h-10 w-full rounded-md border px-3 text-sm outline-none focus:border-neutral-900 disabled:bg-neutral-50 disabled:text-neutral-600 ${
                        l.tipo ? 'border-neutral-200 bg-white' : 'border-amber-400 bg-amber-50'
                      }`}
                    >
                      <option value="">Escolha o tipo</option>
                      {grupos.map((b) => (
                        <optgroup key={b.key} label={b.titulo}>
                          {b.itens.map((i) => (
                            <option key={i.tipo} value={i.tipo}>
                              {i.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  )}

                  {l.estado === 'enviando' && (
                    <p className="mt-1.5 text-sm text-neutral-700">Enviando…</p>
                  )}
                  {l.erro && <p className="mt-1.5 text-sm text-red-700">{l.erro}</p>}
                  {nota && !enviando && <p className="mt-1.5 text-sm text-amber-800">{nota}</p>}
                </li>
              );
            })}
          </ul>

          <div className="space-y-3 border-t border-neutral-200 p-5">
            <p aria-live="polite" className="text-sm text-neutral-700">
              {situacao()}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={enviando || conferindo}
                onClick={() => input.current?.click()}
              >
                <Plus className="size-4" />
                Mais arquivos
              </Button>
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" disabled={enviando} onClick={fechar}>
                  {enviados > 0 ? 'Fechar' : 'Cancelar'}
                </Button>
                {(enviando || aEnviar.length > 0) && (
                  <Button disabled={enviando || conferindo || semTipo > 0} onClick={enviar}>
                    {enviando && <Spinner />}
                    {enviando
                      ? 'Enviando…'
                      : falhas > 0 && falhas === aEnviar.length
                        ? 'Tentar de novo'
                        : `Enviar ${arquivos(aEnviar.length)}`}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
