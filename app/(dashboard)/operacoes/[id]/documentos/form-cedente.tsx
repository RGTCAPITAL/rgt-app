'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Building2, ChevronDown, Save, User, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { salvarCedente, type DadosCedente } from './actions';

/**
 * "Informações do cedente" (bloco 2 da tela de documentos).
 *
 * Chega pré-preenchido com o que a plataforma já sabe — nome, CPF, nascimento e
 * estado civil do ofício; telefone e e-mail do lead — pra quem atende só
 * completar o resto (pedido do Mateo em 03/12/2026).
 */
export function FormCedente({
  operacaoId,
  nome,
  cpf,
  inicial,
  podeEditar,
}: {
  operacaoId: string;
  nome: string;
  cpf: string | null;
  inicial: DadosCedente;
  podeEditar: boolean;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(true);
  const [d, setD] = useState<DadosCedente>(inicial);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof DadosCedente>(k: K, v: DadosCedente[K]) =>
    setD((x) => ({ ...x, [k]: v }));
  const alterado = JSON.stringify(d) !== JSON.stringify(inicial);

  function salvar() {
    startTransition(async () => {
      const r = await salvarCedente(operacaoId, d);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success('Informações do cedente salvas');
      router.refresh();
    });
  }

  const campo = (
    k: keyof DadosCedente,
    label: string,
    opts: { placeholder?: string; type?: string; className?: string } = {},
  ) => (
    <Campo label={label} className={opts.className}>
      <input
        type={opts.type ?? 'text'}
        value={String(d[k] ?? '')}
        onChange={(e) => set(k, e.target.value as never)}
        placeholder={opts.placeholder}
        disabled={!podeEditar || pending}
        className="h-9 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900 disabled:bg-neutral-50"
      />
    </Campo>
  );

  const selecao = (
    k: keyof DadosCedente,
    label: string,
    opcoes: [string, string][],
    className?: string,
  ) => (
    <Campo label={label} className={className}>
      <select
        value={String(d[k] ?? '')}
        onChange={(e) => set(k, e.target.value as never)}
        disabled={!podeEditar || pending}
        className="h-9 w-full rounded-md border border-neutral-200 bg-white px-2 text-sm outline-none focus:border-neutral-900 disabled:bg-neutral-50"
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

  return (
    <div className="rounded-xl border border-neutral-200 bg-white">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="flex w-full items-center justify-between px-5 py-4"
      >
        <span className="flex items-center gap-2 font-semibold text-neutral-900">
          <UserRound className="size-5 text-sky-700" />
          Informações do cedente
        </span>
        <ChevronDown
          className={`size-4 text-neutral-500 transition-transform ${aberto ? 'rotate-180' : ''}`}
        />
      </button>

      {aberto && (
        <div className="space-y-6 border-t border-neutral-100 px-5 py-5">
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
                      : 'border-neutral-200 text-neutral-600'
                  }`}
                >
                  <Icone className="size-4" />
                  {l}
                </button>
              ))}
            </div>
          </Secao>

          <Secao titulo="Identificação">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo label="Nome completo do cedente" className="sm:col-span-2">
                <input
                  value={nome}
                  disabled
                  className="h-9 w-full rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm"
                />
              </Campo>
              <Campo label="CPF">
                <input
                  value={cpf ?? ''}
                  disabled
                  className="h-9 w-full rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm"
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

          <Secao titulo="Filiação">
            <div className="grid gap-3 sm:grid-cols-2">
              {campo('nome_pai', 'Nome do pai')}
              {campo('nome_mae', 'Nome da mãe')}
            </div>
          </Secao>

          <Secao titulo="Contato e estado civil">
            <div className="grid gap-3 sm:grid-cols-2">
              {campo('telefone', 'Telefone', { placeholder: '(82) 90000-0000' })}
              {campo('email', 'E-mail', { placeholder: 'email@exemplo.com', type: 'email' })}
              {selecao('estado_civil', 'Estado civil', [
                ['solteiro', 'Solteiro(a)'],
                ['casado', 'Casado(a)'],
                ['divorciado', 'Divorciado(a)'],
                ['viuvo', 'Viúvo(a)'],
                ['uniao_estavel', 'União estável'],
              ])}
              <label className="flex items-end gap-2 pb-2 text-sm text-neutral-700">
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

          <Secao titulo="Endereço residencial">
            <div className="grid gap-3 sm:grid-cols-3">
              {campo('cep', 'CEP', { placeholder: '00000-000' })}
              {campo('numero', 'Número')}
              {campo('complemento', 'Complemento', { placeholder: 'Apto, bloco…' })}
              {campo('logradouro', 'Logradouro', {
                placeholder: 'Rua, avenida…',
                className: 'sm:col-span-3',
              })}
              {campo('bairro', 'Bairro')}
              {campo('cidade', 'Cidade')}
              {campo('uf', 'UF', { placeholder: 'AL' })}
            </div>
          </Secao>

          <Secao titulo="Dados bancários">
            <div className="grid gap-3 sm:grid-cols-2">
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

          <div className="rounded-lg bg-sky-50 p-3 text-xs text-sky-800">
            <strong>Nota:</strong> antes de salvar, confira se os dados estão corretos pra evitar
            retrabalho.
          </div>

          {podeEditar && (
            <div className="flex justify-end">
              <Button
                onClick={salvar}
                disabled={pending || !alterado}
                className="bg-green-600 text-white hover:bg-green-700"
              >
                {pending ? <Spinner /> : <Save className="size-4" />}
                Salvar informações
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-3 border-b border-neutral-100 pb-2 text-sm font-semibold text-neutral-900">
        {titulo}
      </h4>
      {children}
    </section>
  );
}

function Campo({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`flex flex-col gap-1.5 ${className ?? ''}`}>
      <span className="text-xs font-medium text-neutral-600">{label}</span>
      {children}
    </label>
  );
}
