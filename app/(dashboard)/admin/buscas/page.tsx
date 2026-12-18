import { redirect } from 'next/navigation';
import { exigirPerfil } from '@/lib/auth/roles';
import { dolarEmReais } from '@/lib/busca-programada/rodar';
import { lerBuscas, type BuscaDaTela } from '@/lib/busca-programada/resumo';
import { limiteUsdDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { createClient } from '@/lib/supabase/server';
import { SectionHero } from '@/components/ui/section-hero';
import { CartaoBusca } from './cartao-busca';
import { FormBusca } from './form-busca';

/**
 * Busca programada (pedido do Renato, 18/12/2026; página decidida pelo Mateo):
 * cria a busca, ela fica salva, mostra o resultado por cima e pode ser
 * pausada ou excluída. Quem roda é /api/cron/buscas.
 */
export default async function BuscasPage() {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) redirect('/');

  let buscas: BuscaDaTela[] | null = null;
  try {
    buscas = await lerBuscas(await createClient());
  } catch (e) {
    console.error('[buscas] não carregou:', e);
  }
  const dolar = dolarEmReais();
  const limiteDia = Math.min(numeroDoAmbiente('LEITURA_LIMITE_USD_DIA', 4), limiteUsdDia()) * dolar;

  return (
    <div className="space-y-6">
      <SectionHero
        title="Busca programada"
        subtitle="Escolha o que procurar e quando. A busca separa no Banco, a Rita lê os melhores e os aprovados esperam por você."
        tom="banco"
      />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
        <FormBusca limiteDia={limiteDia} />
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-neutral-900">Buscas salvas</h2>
          {buscas === null ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Não foi possível carregar as buscas. Recarregue a página.
            </p>
          ) : buscas.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-8 text-center text-sm text-neutral-600">
              Nenhuma busca criada ainda. Preencha os campos e clique em Criar busca.
            </div>
          ) : (
            buscas.map((b) => <CartaoBusca key={b.id} busca={b} dolar={dolar} />)
          )}
        </section>
      </div>
    </div>
  );
}
