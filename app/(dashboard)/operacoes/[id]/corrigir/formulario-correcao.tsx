'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check } from 'lucide-react';
import { toast } from 'sonner';
import { mesmoNome } from '@/lib/contato/nomes';
import { labelEtapa } from '@/lib/workflow';
import { maskCPF } from '@/lib/masks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { brl, mudancasDaLinha } from '../../nova/linha';
import { NovaOperacaoForm } from '../../nova/nova-operacao-form';
import { corrigirDados } from './actions';
import type { OperacaoLida } from './ler';
import {
  chavePixMuda,
  efeitosDaCorrecao,
  errosDaCorrecao,
  formularioDaOperacao,
  linhasDaCorrecao,
  type Formulario,
} from './regras';

type Props = {
  operacaoId: string;
  operacao: OperacaoLida;
  entes: React.ComponentProps<typeof NovaOperacaoForm>['entesDevedores'];
  podeMunicipal: boolean;
  /** Já chegou certidão ou Serasa: com o CPF novo, deixam de valer. */
  temCertidoes: boolean;
};

/**
 * Os campos da Nova operação, já preenchidos, e embaixo o que vai mudar. Um
 * aviso do sino recarrega a página por baixo: a operação fica como estava quando
 * a tela abriu, senão o "estava" mudaria sem ninguém mexer.
 */
export function FormularioCorrecao(props: Props) {
  const [op] = useState(props.operacao);
  const [inicial] = useState(() => formularioDaOperacao(op));
  return (
    <NovaOperacaoForm
      entesDevedores={props.entes}
      podeMunicipal={props.podeMunicipal}
      iaConfigurada={false}
      conferirCpf
      correcao={{
        inicial,
        fim: (form, mostrarErros) => (
          <OQueMuda
            {...props}
            operacao={op}
            inicial={inicial}
            form={form}
            mostrarErros={mostrarErros}
          />
        ),
      }}
    />
  );
}

function OQueMuda({
  operacaoId,
  operacao: op,
  entes,
  temCertidoes,
  inicial,
  form,
  mostrarErros,
}: Props & {
  inicial: Formulario;
  form: Formulario;
  mostrarErros: (erros: Record<string, string>) => void;
}) {
  const router = useRouter();
  const [motivo, setMotivo] = useState('');
  const [pending, startTransition] = useTransition();

  const { antes, depois } = linhasDaCorrecao(op, form);
  const mudancas = mudancasDaLinha(
    antes,
    depois,
    (id) => entes.find((e) => e.id === id)?.nome ?? 'não identificado',
  );
  const efeitos = efeitosDaCorrecao(op, antes, depois);
  if (efeitos.cpfMudou && chavePixMuda(op.cedente, antes.cedente_cpf))
    mudancas.push({
      rotulo: 'Chave Pix',
      estava: maskCPF(antes.cedente_cpf),
      fica: maskCPF(depois.cedente_cpf) || '—',
    });

  // Um valor que não dá para entender num campo que estava vazio não aparece
  // como mudança: o botão fica ligado, e o clique leva ao campo.
  const erros = errosDaCorrecao(inicial, form);
  const temErro = Object.keys(erros).length > 0;

  const preco = brl(op.preco_proposto);
  const avisos = [
    efeitos.apagaPreco &&
      `O preço de ${preco} será apagado${
        efeitos.vaiPara ? ` e a operação volta para ${labelEtapa(efeitos.vaiPara)}` : ''
      }.`,
    efeitos.mantemPreco && `O preço de ${preco} continua: o credor já aceitou.`,
    efeitos.vaiPara === 'due_diligence_juridica' && 'O jurídico vai dar o parecer de novo.',
    efeitos.certidoesSaem &&
      temCertidoes &&
      'As certidões e o Serasa do CPF antigo deixam de valer.',
    !efeitos.cpfMudou &&
      antes.cedente_nome !== depois.cedente_nome &&
      !mesmoNome(antes.cedente_nome, depois.cedente_nome) &&
      'O nome mudou. Confira se o CPF é desta pessoa.',
  ].filter((a) => a !== false);

  function salvar() {
    mostrarErros(erros);
    const primeiro = Object.values(erros)[0];
    if (primeiro) {
      toast.error(primeiro);
      // O campo errado costuma estar fora da tela, lá em cima.
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    if (!motivo.trim()) {
      toast.error('Escreva o motivo da correção.');
      document.getElementById('motivo-correcao')?.focus();
      return;
    }
    startTransition(async () => {
      const r = await corrigirDados(operacaoId, { form, motivo, lidaEm: op.updated_at });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.aviso) toast.warning(r.aviso, { duration: 10_000 });
      else toast.success('Dados corrigidos');
      router.push(`/operacoes/${operacaoId}`);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>O que muda</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {mudancas.length === 0 ? (
          <p className="text-sm text-neutral-700">
            {temErro ? 'Tem campo para conferir.' : 'Nada mudou ainda.'}
          </p>
        ) : (
          <dl className="divide-y divide-neutral-100">
            {mudancas.map((m) => (
              <div key={m.rotulo} className="py-3 first:pt-0 last:pb-0">
                <dt className="text-sm text-neutral-600">{m.rotulo}</dt>
                <dd className="mt-1 text-sm break-words text-neutral-700">Estava {m.estava}</dd>
                <dd className="text-base font-semibold break-words text-neutral-900">
                  Fica {m.fica}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {mudancas.length > 0 && avisos.length > 0 && (
          <div className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-950">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" />
            <ul className="space-y-1.5">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="motivo-correcao">
            Motivo<span className="text-red-600"> *</span>
          </Label>
          <Textarea
            id="motivo-correcao"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={2}
            disabled={pending}
            placeholder="Ex.: número trocado no ofício"
          />
        </div>

        <div className="flex justify-end">
          <Button
            size="lg"
            onClick={salvar}
            disabled={pending || (mudancas.length === 0 && !temErro)}
          >
            {pending ? <Spinner /> : <Check className="size-4" />}
            {pending ? 'Salvando…' : 'Salvar correção'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
