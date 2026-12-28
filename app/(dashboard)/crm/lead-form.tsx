'use client';

import { useEffect, useState, useTransition } from 'react';
import { ArrowRight, History } from 'lucide-react';
import { toast } from 'sonner';
import { criarLead, atualizarLead, mudarStatusLead } from './actions';
import { CamposPerda, temProcessoNoDiario } from './campos-perda';
import { abrirCredor } from './historico-actions';
import { ORIGEM_LEAD, STATUS_LEAD, labelOrigem, labelStatus, type StatusLead } from '@/lib/leads';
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
  /** Trocar a etapa aqui dentro. Só o CRM liga, e não para o parceiro externo. */
  podeMudarEtapa?: boolean;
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
  podeMudarEtapa = false,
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
  // A etapa muda pelo botão dela, fora do "Salvar alterações": um credor antigo
  // com telefone curto não passa na validação do cadastro e ficaria preso.
  // Aqui fica só a troca feita nesta janela, que continua aberta depois dela.
  const [trocada, setTrocada] = useState<{ status: string; motivo: string | null } | null>(null);
  const atual = trocada ?? {
    status: editando?.status ?? '',
    motivo: editando?.motivo_perda ?? null,
  };
  const [novaEtapa, setNovaEtapa] = useState<StatusLead | ''>('');
  const [motivoPerda, setMotivoPerda] = useState('');
  const [semOficio, setSemOficio] = useState(false);
  const faltaMotivoPerda = novaEtapa === 'perdido' && !motivoPerda.trim();
  const digitado = JSON.stringify([
    nome,
    telefone,
    email,
    cpfCnpj,
    origem,
    donoId,
    notas,
    enteDevedor,
    numeroProcesso,
    valorProcesso,
  ]);
  const [aoAbrir] = useState(digitado);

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

  // O Diário é acompanhado pelo número que ficar salvo, e não pelo de antes.
  const marcouSemOficio = semOficio && temProcessoNoDiario(numeroProcesso);

  /** Grava a etapa escolhida. Devolve o erro, ou null se deu certo. */
  async function gravarEtapa(): Promise<string | null> {
    if (!editando || !novaEtapa) return null;
    const perdeu = novaEtapa === 'perdido';
    const res = await mudarStatusLead(
      editando.id,
      novaEtapa,
      perdeu ? motivoPerda : undefined,
      perdeu && marcouSemOficio ? 'sem_oficio' : null,
    );
    if (!res.ok) return res.error;
    toast.success(`${editando.nome} → ${labelStatus(novaEtapa)}`);
    setTrocada({ status: novaEtapa, motivo: perdeu ? motivoPerda.trim() : null });
    setNovaEtapa('');
    setMotivoPerda('');
    setSemOficio(false);
    return null;
  }

  function mudarEtapa() {
    // Marcou o ofício num número que ainda não foi salvo: salva os dois juntos.
    const numeroMudou = numeroProcesso.trim() !== (editando?.numero_processo ?? '').trim();
    if (novaEtapa === 'perdido' && marcouSemOficio && numeroMudou) {
      salvar();
      return;
    }
    setErro(null);
    startTransition(async () => {
      const e = await gravarEtapa();
      if (e) {
        setErro(e);
        toast.error(e);
      }
    });
  }

  /** O aviso vermelho fica no fim da janela; quem clicou lá em cima vê o balão. */
  function falhou(msg: string) {
    setErro(msg);
    if (podeMudarEtapa) toast.error(msg);
  }

  function salvar() {
    setErro(null);
    if (faltaMotivoPerda) {
      falhou('Diga o motivo da perda.');
      return;
    }
    if (!nome.trim() || !origem) {
      falhou('Nome e origem são obrigatórios.');
      return;
    }
    if (tirandoDeAlguem && !motivoDono.trim()) {
      falhou('Diga o motivo da troca de dono (a comissão depende dele).');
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
        falhou(res.error);
        return;
      }
      // Escolheu a etapa e foi direto no Salvar: vale também.
      const e = await gravarEtapa();
      if (e) {
        falhou(`Os dados foram salvos, mas a etapa não mudou. ${e}`);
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
          <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
            Autorizou o contato no formulário do site em{' '}
            {dataHoraSP.format(new Date(editando.consentimento_em))}.
          </p>
        )}

        {editando && (
          <StatusVinculo
            lead={{ ...editando, status: atual.status, motivo_perda: atual.motivo }}
            faltaSalvar={podeMudarEtapa && digitado !== aoAbrir}
          >
            {podeMudarEtapa && atual.status !== 'ganho' && (
              <div className="mt-4 flex flex-col gap-3 border-t border-neutral-200 pt-4">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex min-w-40 flex-1 flex-col gap-1.5">
                    <Label htmlFor="nova-etapa">
                      {atual.status === 'perdido' ? 'Trazer de volta para' : 'Mudar para'}
                    </Label>
                    <select
                      id="nova-etapa"
                      value={novaEtapa}
                      onChange={(e) => setNovaEtapa(e.target.value as StatusLead | '')}
                      disabled={pending}
                      className="h-9 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
                    >
                      <option value="">Escolha a etapa…</option>
                      {etapasPara(atual.status).map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {novaEtapa !== 'perdido' && (
                    <Button
                      type="button"
                      className="h-9"
                      onClick={mudarEtapa}
                      disabled={pending || !novaEtapa}
                    >
                      {atual.status === 'perdido' ? 'Trazer de volta' : 'Mudar etapa'}
                    </Button>
                  )}
                </div>
                {novaEtapa === 'perdido' && (
                  <>
                    <CamposPerda
                      id="motivo-perda-ficha"
                      motivo={motivoPerda}
                      onMotivo={setMotivoPerda}
                      semOficio={semOficio}
                      onSemOficio={setSemOficio}
                      temProcesso={temProcessoNoDiario(numeroProcesso)}
                      desligado={pending}
                    />
                    <Button
                      type="button"
                      variant="destructive"
                      className="h-9 self-start"
                      onClick={mudarEtapa}
                      disabled={pending || faltaMotivoPerda}
                    >
                      Marcar como perdido
                    </Button>
                  </>
                )}
              </div>
            )}
          </StatusVinculo>
        )}
        {paraLigar && (
          <ParaLigarSecao dados={paraLigar} onUsarTelefone={(n) => setTelefone(fmtTelefone(n))} />
        )}
        {/* A chave leva a etapa: trocou, o histórico recarrega com a linha nova. */}
        {editando && <Historico key={`${editando.id}-${atual.status}`} leadId={editando.id} />}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
              <span className="text-sm text-neutral-700">
                A comissão segue o dono. O motivo fica no histórico.
              </span>
            </Field>
          )}
          <div className="border-t border-neutral-200 pt-4 sm:col-span-2">
            <div className="text-sm font-semibold text-neutral-900">Dados do precatório</div>
            <p className="mt-1 text-sm text-neutral-700">
              Opcional. Sem devedor e valor, a mensagem de WhatsApp sai curta.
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
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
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
    <section className="rounded-lg border border-neutral-200 p-4">
      <div className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-neutral-900">
        <History className="size-4 text-neutral-500" />
        Histórico
      </div>
      {erro ? (
        <p className="text-sm text-red-700">Não deu pra carregar o histórico: {erro}</p>
      ) : !itens ? (
        <p className="flex items-center gap-2 text-sm text-neutral-500">
          <Spinner /> Carregando…
        </p>
      ) : itens.length === 0 ? (
        <p className="text-sm text-neutral-500">Nada registrado ainda.</p>
      ) : (
        <>
          <ol className={cn('flex flex-col gap-2.5', tudo && 'max-h-64 overflow-y-auto pr-1')}>
            {mostrados.map((i, n) => (
              <li key={`${i.quando}-${n}`} className="flex gap-3 text-sm">
                <time dateTime={i.quando} className="w-24 shrink-0 text-neutral-500 tabular-nums">
                  {horaCurta.format(new Date(i.quando)).replace(',', '')}
                </time>
                <div className="min-w-0">
                  <div className="text-neutral-900">{i.texto}</div>
                  {i.detalhe && <div className="truncate text-neutral-600">{i.detalhe}</div>}
                </div>
              </li>
            ))}
          </ol>
          {itens.length > VISIVEIS && (
            <button
              type="button"
              onClick={() => setTudo((v) => !v)}
              className="mt-3 text-sm font-medium text-sky-700 hover:underline"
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

/**
 * Ganho fica de fora: é pelo "Virar operação". Quem volta de Perdido retoma a
 * conversa; "Proposta enviada" contaria de novo a mesma proposta no Dashboard.
 */
const etapasPara = (status: string) =>
  STATUS_LEAD.filter(
    (s) =>
      s.value !== 'ganho' &&
      s.value !== status &&
      !(status === 'perdido' && s.value === 'proposta_enviada'),
  );

function StatusVinculo({
  lead,
  faltaSalvar,
  children,
}: {
  lead: LeadEdit;
  /** A nova operação lê o credor do banco: o que não foi salvo não iria junto. */
  faltaSalvar: boolean;
  children?: React.ReactNode;
}) {
  const stat = STATUS_LEAD.find((s) => s.value === lead.status);
  const podeConverter = lead.status === 'qualificado' || lead.status === 'proposta_enviada';
  const jaGanho = lead.status === 'ganho' && lead.operacao_id;
  const perdido = lead.status === 'perdido' && lead.motivo_perda;

  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-neutral-500">Etapa</span>
          <Badge
            className={cn('border-transparent', stat?.cor ?? 'bg-neutral-100 text-neutral-700')}
          >
            {stat?.label ?? lead.status}
          </Badge>
        </div>
        {podeConverter && faltaSalvar && (
          <span className="text-sm text-neutral-700">Salve as alterações para virar operação.</span>
        )}
        {podeConverter && !faltaSalvar && (
          <AlertDialog>
            <AlertDialogTrigger
              render={<button type="button" className={buttonVariants({ size: 'sm' })} />}
            >
              Virar operação
              <ArrowRight className="size-3.5" />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Converter em operação?</AlertDialogTitle>
                <AlertDialogDescription className="text-neutral-700">
                  Abre o formulário de nova operação já com os dados que temos de
                  <strong className="text-neutral-900"> {lead.nome}</strong> (processo, devedor e
                  valor). Ao salvar, o credor vira <strong>ganho</strong>.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  render={<a href={`/operacoes/nova?lead_id=${lead.id}`}>Ir para o formulário</a>}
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
              'border-green-300 text-green-700 hover:bg-green-50 hover:text-green-800',
            )}
          >
            Ver operação vinculada
            <ArrowRight className="size-3.5" />
          </a>
        )}
      </div>
      {perdido && (
        <p className="mt-3 border-l-2 border-red-300 pl-3 text-sm text-neutral-700">
          Motivo: {lead.motivo_perda}
        </p>
      )}
      {children}
    </div>
  );
}
