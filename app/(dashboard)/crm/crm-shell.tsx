'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, Upload } from 'lucide-react';
import { Kanban, type LeadCard } from './kanban';
import type { ModeloMensagem } from '@/lib/crm/mensagem';
import type { DonoOption } from './lead-form';
import { SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';
import type { Pasta, ResumoDia } from '@/lib/crm/pastas';
import {
  aplicarFiltrosCrm,
  casaFiltros,
  contarVisoes,
  ordenarCrm,
  type Agora,
} from '@/lib/crm/filtros-crm';
import { BarraCrm, VisoesCrm, useFiltrosCrm, type PastaOpcao } from './barra-crm';
import { PastasHero } from './pastas';

type Props = {
  leads: LeadCard[];
  agora: Agora;
  resumo: string;
  kicker?: string;
  pastas: Pasta[];
  resumoHoje: Record<string, ResumoDia>;
  minhaPasta: ReactNode;
  pastasFiltro: PastaOpcao[];
  nomePasta: string;
  donoAtual: string | null;
  erro: string | null;
  modelos: ModeloMensagem[];
  donos: DonoOption[];
  meuId: string;
  isAdmin: boolean;
  podeTrocarDono: boolean;
  podeImportar: boolean;
  podeMudarEtapa: boolean;
  zapDaRgt: boolean;
  leadParaAbrir: string | null;
};

export function CrmShell({
  leads,
  agora,
  resumo,
  kicker,
  pastas,
  resumoHoje,
  minhaPasta,
  pastasFiltro,
  nomePasta,
  donoAtual,
  erro,
  modelos,
  donos,
  meuId,
  isAdmin,
  podeTrocarDono,
  podeImportar,
  podeMudarEtapa,
  zapDaRgt,
  leadParaAbrir,
}: Props) {
  const [novoAberto, setNovoAberto] = useState(false);
  const sp = useSearchParams();
  const filtros = useFiltrosCrm();
  const modo = sp.get('modo') === 'lista' ? 'lista' : 'quadro';

  // Trocar de pasta mantém os filtros (lidos da URL de agora, que o pushState
  // da barra já mudou) e fecha o card aberto.
  const hrefPasta = useCallback(
    (chave: string | null) => {
      const q = new URLSearchParams(sp.toString());
      q.delete('dono');
      q.delete('lead');
      if (chave && chave !== 'todos') q.set('dono', chave);
      const s = q.toString();
      return s ? `/crm?${s}` : '/crm';
    },
    [sp],
  );

  const visiveis = useMemo(
    () => ordenarCrm(aplicarFiltrosCrm(leads, filtros, agora), filtros.ordem, agora),
    [leads, filtros, agora],
  );
  // Ganho/Perdido do mês: os filtros da barra valem, a visão não (as visões
  // são todas de credor em aberto).
  const fechados = useMemo(
    () => leads.filter((l) => casaFiltros(l, filtros, agora)),
    [leads, filtros, agora],
  );
  const contagens = useMemo(() => contarVisoes(leads, filtros, agora), [leads, filtros, agora]);

  return (
    <>
      <SectionHero
        title="CRM"
        subtitle={resumo}
        kicker={kicker}
        tom="crm"
        action={
          <div className="flex gap-2">
            {podeImportar && (
              <Link
                href="/crm/importar"
                className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3.5 py-2.5 text-sm font-medium text-white transition hover:bg-white/20"
              >
                <Upload className="size-4" />
                Importar
              </Link>
            )}
            <button
              type="button"
              onClick={() => setNovoAberto(true)}
              className={classeBotaoTopo('crm')}
            >
              <Plus className="size-4" />
              Novo credor
            </button>
          </div>
        }
      >
        {pastas.length > 0 && (
          <PastasHero
            pastas={pastas}
            resumoHoje={resumoHoje}
            selecionada={donoAtual ?? 'todos'}
            hrefDe={hrefPasta}
          />
        )}
      </SectionHero>

      {minhaPasta}

      <div className="mb-4">
        <VisoesCrm visao={filtros.visao} contagens={contagens} />
      </div>
      <div className="mb-6">
        <BarraCrm
          leads={leads}
          agora={agora}
          pastas={pastasFiltro}
          hrefPasta={hrefPasta}
          nomePasta={nomePasta}
          donoAtual={donoAtual}
          modo={modo}
        />
      </div>

      {erro && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Erro: {erro}
        </div>
      )}

      <Kanban
        leads={visiveis}
        todos={leads}
        fechados={fechados}
        agora={agora}
        modo={modo}
        etapas={filtros.etapa}
        filtrando={visiveis.length !== leads.length}
        modelos={modelos}
        donos={donos}
        meuId={meuId}
        isAdmin={isAdmin}
        podeTrocarDono={podeTrocarDono}
        podeMudarEtapa={podeMudarEtapa}
        zapDaRgt={zapDaRgt}
        abrirNovo={novoAberto}
        onNovoFechado={() => setNovoAberto(false)}
        leadParaAbrir={leadParaAbrir}
      />
    </>
  );
}
