'use client';

import { useEffect, useState, useTransition } from 'react';
import { ArrowRight, History } from 'lucide-react';
import { criarLead, atualizarLead } from './actions';
import { abrirCredor } from './historico-actions';
import { ORIGEM_LEAD, STATUS_LEAD, labelOrigem } from '@/lib/leads';
import type { ItemHistorico } from '@/lib/crm/historico';
import type { ParaLigar } from '@/lib/crm/para-ligar';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { BuscarContato } from './buscar-contato';
import { ParaLigarSecao } from './para-ligar';
import { paraLigarDoCredor } from './para-ligar-action';

export type DonoOption = { id: string; nome: string | null };

export type LeadEdit = {
  id: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  cpf_cnpj: string | null;
  origem: string;
  dono_id: string | null;
  notas: string | null;
  status: string;
  operacao_id: string | null;
  motivo_perda: string | null;
  ente_devedor: string | null;
  numero_processo: string | null;
  valor_processo: number | null;
  /** Só leitura: quando autorizou o contato no site. Ninguém edita (050). */
  consentimento_em?: string | null;
};

/** Hora de São Paulo, como o broker lê: o aceite é prova, não pode depender do fuso de quem abre. */
const dataHoraSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

type Props = {
  aberto: boolean;
  onClose: () => void;
  donos: DonoOption[];
  meuId: string;
  isAdmin: boolean;
  /** Admin e gestão: veem e trocam o dono (a comissão depende dele). */
  podeTrocarDono: boolean;
  editando?: LeadEdit;
};

function fmtTelefone(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 13);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
}

function fmtCpfCnpj(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  if (d.length <= 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function LeadForm({
  aberto,
  onClose,
  donos,
  meuId,
  isAdmin,
  podeTrocarDono,
  editando,
}: Props) {
  const [nome, setNome] = useState(editando?.nome ?? '');
  const [telefone, setTelefone] = useState(fmtTelefone(editando?.telefone ?? ''));
  const [email, setEmail] = useState(editando?.email ?? '');
  const [cpfCnpj, setCpfCnpj] = useState(fmtCpfCnpj(editando?.cpf_cnpj ?? ''));
  const [origem, setOrigem] = useState<string>(editando?.origem ?? '');
  // Na edição o dono de partida é o do lead, mesmo vazio. Com `??` um lead sem
  // dono editado pela gestão (que não vê o seletor) virava dela sem ninguém
  // escolher, e a troca de dono ainda levava junto as tarefas de regra.
  const [donoId, setDonoId] = useState(editando ? (editando.dono_id ?? '') : isAdmin ? '' : meuId);
  const [motivoDono, setMotivoDono] = useState('');
  const [notas, setNotas] = useState(editando?.notas ?? '');
  const [enteDevedor, setEnteDevedor] = useState(editando?.ente_devedor ?? '');
  const [numeroProcesso, setNumeroProcesso] = useState(editando?.numero_processo ?? '');
  const [valorProcesso, setValorProcesso] = useState(
    editando?.valor_processo !== null && editando?.valor_processo !== undefined
      ? editando.valor_processo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })
      : '',
  );
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [paraLigar, setParaLigar] = useState<ParaLigar | null>(null);
  const editandoId = editando?.id;

  useEffect(() => {
    if (!editandoId) return;
    let vivo = true;
    paraLigarDoCredor(editandoId)
      .then((r) => vivo && setParaLigar(r))
      .catch(() => {}); // extra do cartão: sem ele, o cadastro segue igual
    return () => {
      vivo = false;
    };
  }, [editandoId]);

  // Tirar o credor de quem já era dono pede motivo (o banco também cobra).
  const tirandoDeAlguem = Boolean(editando?.dono_id) && donoId !== editando?.dono_id;
  // Origem que o sistema grava (planilha, Distribuir) não está no seletor de
  // quem cria, mas o credor que chegou assim continua mostrando a dele.
  const origemAutomatica = origem && !ORIGEM_LEAD.some((o) => o.value === origem) ? origem : null;

  function salvar() {
    setErro(null);
    if (!nome.trim() || !origem) {
      setErro('Nome e origem são obrigatórios.');
      return;
    }
    if (tirandoDeAlguem && !motivoDono.trim()) {
      setErro('Diga o motivo da troca de dono (a comissão depende dele).');
      return;
    }
    const payload = {
      nome: nome.trim(),
      telefone,
      email: email.trim(),
      cpf_cnpj: cpfCnpj,
      origem,
      dono_id: donoId,
      motivo_dono: tirandoDeAlguem ? motivoDono.trim() : '',
      notas: notas.trim(),
      ente_devedor: enteDevedor.trim(),
      numero_processo: numeroProcesso.trim(),
      valor_processo: valorProcesso.trim(),
    };

    startTransition(async () => {
      const res = editando ? await atualizarLead(editando.id, payload) : await criarLead(payload);
      if (!res.ok) {
        setErro(res.error);
        return;
      }
      onClose();
    });
  }

  return (
    <Dialog open={aberto} onOpenChange={(open) => !open && !pending && onClose()}>
      {/* Coluna única travada na largura da janela: uma linha longa do histórico
          (texto cortado com "…") alargava o cartão inteiro no celular. */}
      <DialogContent className="max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar credor' : 'Novo credor'}</DialogTitle>
        </DialogHeader>

        {editando?.consentimento_em && (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            Autorizou o contato no formulário do site em{' '}
            {dataHoraSP.format(new Date(editando.consentimento_em))}.
          </p>
        )}

        {editando && <StatusVinculo lead={editando} />}
        {paraLigar && (
          <ParaLigarSecao dados={paraLigar} onUsarTelefone={(n) => setTelefone(fmtTelefone(n))} />
        )}
        {editando && <Historico key={editando.id} leadId={editando.id} />}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nome *" full>
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              disabled={pending}
              autoFocus
            />
          </Field>
          <Field label="Telefone">
            <Input
              value={telefone}
              onChange={(e) => setTelefone(fmtTelefone(e.target.value))}
              disabled={pending}
              placeholder="(82) 99123-4567"
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
            />
          </Field>
          <Field label="CPF / CNPJ">
            <Input
              value={cpfCnpj}
              onChange={(e) => setCpfCnpj(fmtCpfCnpj(e.target.value))}
              disabled={pending}
              placeholder="000.000.000-00"
            />
          </Field>
          {editando && podeTrocarDono && (
            <div className="sm:col-span-2">
              <BuscarContato
                leadId={editando.id}
                jaAchou={paraLigar?.jaAchou ?? false}
                onUsarTelefone={(n) => setTelefone(fmtTelefone(n))}
                onUsarCpf={(c) => setCpfCnpj(fmtCpfCnpj(c))}
              />
            </div>
          )}
          <Field label="Origem *">
            <select
              value={origem}
              onChange={(e) => setOrigem(e.target.value)}
              disabled={pending}
              className="h-9 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Selecione…</option>
              {origemAutomatica && (
                <option value={origemAutomatica}>{labelOrigem(origemAutomatica)}</option>
              )}
              {ORIGEM_LEAD.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          {podeTrocarDono && (
            <Field label="Dono">
              <select
                value={donoId}
                onChange={(e) => setDonoId(e.target.value)}
                disabled={pending}
                className="h-9 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
              >
                <option value="">— sem dono —</option>
                {donos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nome ?? '—'}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {podeTrocarDono && tirandoDeAlguem && (
            <Field label="Motivo da troca de dono *" full>
              <Input
                value={motivoDono}
                onChange={(e) => setMotivoDono(e.target.value)}
                disabled={pending}
                maxLength={300}
                placeholder="Ex.: saiu da empresa, pediu pra passar"
              />
              <span className="text-[11px] text-neutral-500">
                A comissão segue o dono. O motivo fica no histórico do credor.
              </span>
            </Field>
          )}
          <div className="border-t border-neutral-200 pt-3 sm:col-span-2">
            <div className="text-xs font-medium text-neutral-900">Dados do precatório</div>
            <p className="mt-0.5 text-[11px] text-neutral-500">
              Opcional, e é o que a mensagem de WhatsApp usa. Sem o devedor e o valor, o texto que
              abre pronto no botão do card fica na versão curta.
            </p>
          </div>
          <Field label="Quem deve">
            <Input
              value={enteDevedor}
              onChange={(e) => setEnteDevedor(e.target.value)}
              disabled={pending}
              placeholder="Estado de Alagoas, INSS…"
            />
          </Field>
          <Field label="Valor do processo (R$)">
            <Input
              value={valorProcesso}
              onChange={(e) => setValorProcesso(e.target.value)}
              disabled={pending}
              inputMode="decimal"
              placeholder="187.430,50"
            />
          </Field>
          <Field label="Número do processo" full>
            <Input
              value={numeroProcesso}
              onChange={(e) => setNumeroProcesso(e.target.value)}
              disabled={pending}
              placeholder="0001107-33.2017.5.19.0001"
            />
          </Field>

          <Field label="Notas" full>
            <Textarea
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={3}
              disabled={pending}
              placeholder="Contexto: como surgiu, o que tem, próximos passos"
            />
          </Field>
        </div>

        {erro && (
          <div className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
            {erro}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button
            onClick={salvar}
            disabled={pending || !nome.trim() || !origem || (tirandoDeAlguem && !motivoDono.trim())}
          >
            {pending && <Spinner />}
            {pending ? 'Salvando…' : editando ? 'Salvar alterações' : 'Criar credor'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const horaCurta = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const VISIVEIS = 4;

/**
 * Linha do tempo do credor (pedido do Renato, 03/12): quem recebeu, abriu,
 * mudou de etapa, mandou mensagem, agendou retorno, trocou de dono. Abrir o
 * credor já conta como "abriu" (uma vez por pessoa por dia).
 */
function Historico({ leadId }: { leadId: string }) {
  const [itens, setItens] = useState<ItemHistorico[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tudo, setTudo] = useState(false);

  useEffect(() => {
    let vivo = true;
    abrirCredor(leadId).then((r) => {
      if (!vivo) return;
      if (r.ok) setItens(r.itens);
      else setErro(r.error);
    });
    return () => {
      vivo = false;
    };
  }, [leadId]);

  const mostrados = itens ? (tudo ? itens : itens.slice(0, VISIVEIS)) : [];

  return (
    <section className="rounded-lg border border-neutral-200 p-3">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-neutral-900">
        <History className="size-3.5 text-neutral-500" />
        Histórico
      </div>
      {erro ? (
        <p className="text-xs text-neutral-500">Não deu pra carregar o histórico: {erro}</p>
      ) : !itens ? (
        <p className="flex items-center gap-2 text-xs text-neutral-500">
          <Spinner /> Carregando…
        </p>
      ) : itens.length === 0 ? (
        <p className="text-xs text-neutral-500">Nada registrado ainda.</p>
      ) : (
        <>
          <ol className={cn('flex flex-col gap-2', tudo && 'max-h-64 overflow-y-auto pr-1')}>
            {mostrados.map((i, n) => (
              <li key={`${i.quando}-${n}`} className="flex gap-3 text-xs">
                <time
                  dateTime={i.quando}
                  className="w-[5.5rem] shrink-0 text-neutral-500 tabular-nums"
                >
                  {horaCurta.format(new Date(i.quando)).replace(',', '')}
                </time>
                <div className="min-w-0">
                  <div className="text-neutral-900">{i.texto}</div>
                  {i.detalhe && <div className="truncate text-neutral-500">{i.detalhe}</div>}
                </div>
              </li>
            ))}
          </ol>
          {itens.length > VISIVEIS && (
            <button
              type="button"
              onClick={() => setTudo((v) => !v)}
              className="mt-2 text-xs font-medium text-sky-700 hover:underline"
            >
              {tudo ? 'Mostrar menos' : `Ver tudo (${itens.length})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Field({
  label,
  children,
  full,
}: {
  label: string;
  children: React.ReactNode;
  full?: boolean;
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', full && 'sm:col-span-2')}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function StatusVinculo({ lead }: { lead: LeadEdit }) {
  const stat = STATUS_LEAD.find((s) => s.value === lead.status);
  const podeConverter = lead.status === 'qualificado' || lead.status === 'proposta_enviada';
  const jaGanho = lead.status === 'ganho' && lead.operacao_id;
  const perdido = lead.status === 'perdido' && lead.motivo_perda;

  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-neutral-500">Status:</span>
          <Badge
            className={cn('border-transparent', stat?.cor ?? 'bg-neutral-100 text-neutral-700')}
          >
            {stat?.label ?? lead.status}
          </Badge>
        </div>
        {podeConverter && (
          <AlertDialog>
            <AlertDialogTrigger
              render={
                <button
                  type="button"
                  className={cn(
                    buttonVariants({ size: 'sm' }),
                    'bg-emerald-600 text-white hover:bg-emerald-700',
                  )}
                />
              }
            >
              Virar operação
              <ArrowRight className="size-3.5" />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Converter em operação?</AlertDialogTitle>
                <AlertDialogDescription>
                  Você será levado ao formulário de nova operação com nome e CPF do credor
                  <strong className="text-neutral-900"> {lead.nome} </strong>
                  pré-preenchidos. Se salvar, o credor vira <strong>ganho</strong> e fica vinculado
                  à operação.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  render={
                    <a
                      href={`/operacoes/nova?lead_id=${lead.id}`}
                      className="bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      Ir para o formulário
                    </a>
                  }
                />
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        {jaGanho && (
          <a
            href={`/operacoes/${lead.operacao_id}`}
            className={cn(
              buttonVariants({ variant: 'outline', size: 'sm' }),
              'border-emerald-300 text-emerald-700 hover:bg-emerald-50',
            )}
          >
            Ver operação vinculada
            <ArrowRight className="size-3.5" />
          </a>
        )}
      </div>
      {perdido && (
        <p className="mt-2 border-l-2 border-red-300 pl-2 text-xs text-neutral-600 italic">
          Motivo: {lead.motivo_perda}
        </p>
      )}
    </div>
  );
}
