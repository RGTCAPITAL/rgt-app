import { cn } from '@/lib/utils';
import { ROTULO_DADO, valorDado, type DadosColetados } from '@/lib/whatsapp/robo/schema';
import { BotaoRetorno } from './atalhos-credor';
import type { CredorContexto } from './tipos';

/** Peças dos dois painéis da direita: o da equipe (fases) e o de sempre. */

export const TITULO_SECAO = 'text-sm font-semibold text-neutral-900';

export const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

/** Rótulo à esquerda, dado à direita. Sem cortar: o texto quebra a linha. */
export function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-neutral-500">{rotulo}</dt>
      <dd className="min-w-0 text-right break-words text-neutral-900">{children}</dd>
    </div>
  );
}

export function SecaoRetorno({
  lead,
  retornos,
  hoje,
  demo,
}: {
  lead: { id: string; nome: string };
  retornos: CredorContexto['retornos'];
  /** aaaa-mm-dd. */
  hoje: string;
  demo: boolean;
}) {
  const retorno = retornos[0] ?? null;
  return (
    <div className="space-y-3 border-b border-neutral-100 p-5">
      <p className={TITULO_SECAO}>Retorno</p>
      {retorno ? (
        <div className="space-y-0.5">
          <p className="text-neutral-900">{retorno.titulo}</p>
          {retorno.prazo && (
            <p
              className={cn(
                'font-medium tabular-nums',
                retorno.prazo < hoje
                  ? 'text-red-700'
                  : retorno.prazo === hoje
                    ? 'text-amber-700'
                    : 'text-neutral-500',
              )}
            >
              {retorno.prazo < hoje ? 'atrasado · ' : retorno.prazo === hoje ? 'hoje · ' : ''}
              {new Date(retorno.prazo + 'T12:00:00').toLocaleDateString('pt-BR')}
            </p>
          )}
          {retornos.length > 1 && (
            <p className="text-neutral-500">e mais {retornos.length - 1} em aberto</p>
          )}
        </div>
      ) : (
        <p className="text-neutral-500">Sem retorno marcado.</p>
      )}
      <BotaoRetorno lead={lead} desligado={demo} />
    </div>
  );
}

export const dadosPreenchidos = (
  dados: DadosColetados,
  menos: readonly (keyof DadosColetados)[] = [],
) =>
  (Object.keys(ROTULO_DADO) as (keyof DadosColetados)[]).filter(
    (k) => dados[k] !== null && dados[k] !== undefined && !menos.includes(k),
  );

export function SecaoDados({
  titulo,
  dados,
  menos,
}: {
  titulo: string;
  dados: DadosColetados;
  menos?: readonly (keyof DadosColetados)[];
}) {
  const campos = dadosPreenchidos(dados, menos);
  if (!campos.length) return null;
  return (
    <div className="border-b border-neutral-100 p-5">
      <p className={TITULO_SECAO}>{titulo}</p>
      <dl className="mt-3 space-y-2.5">
        {campos.map((k) => (
          <Linha key={k} rotulo={ROTULO_DADO[k]}>
            <span className="font-medium">{valorDado(dados[k])}</span>
          </Linha>
        ))}
      </dl>
    </div>
  );
}
