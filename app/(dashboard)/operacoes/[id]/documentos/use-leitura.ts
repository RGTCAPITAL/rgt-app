import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { arquivosDa } from '@/lib/cadastro/formulario';
import type { Campo, Proposta } from '@/lib/cadastro/juntar';
import type { Falha, SituacaoIA } from '@/lib/cadastro/situacao';
import type { DadosCedente } from './actions';
import { lerDocumentos, verLeitura } from './ler-actions';
import type { ArquivoDoc } from './painel-documentos';

const PERGUNTA_MS = 3_000;
/** Internet que oscila não para a espera; internet que caiu, sim. */
const MAX_QUEDAS = 5;

type Chegada = {
  leitura: { proposta: Proposta; falhas: Falha[] };
  /** O formulário que foi mandado na pergunta. */
  mandado: DadosCedente;
  /** Onde a pessoa está agora. */
  foco: Campo | null;
  /** Ninguém mandou ler nada: a pergunta foi pelo que esperou a pessoa sair do campo. */
  soResto: boolean;
};

/**
 * O clique em "Preencher com IA" e a espera. A leitura roda no servidor: a tela
 * pergunta de 3 em 3 segundos e logo que volta a ficar visível.
 */
export function useLeitura({
  operacaoId,
  ia,
  parada,
  d,
  gravado,
  foco,
  resto,
  arquivos,
  aoChegar,
  aoDesistir,
}: {
  operacaoId: string;
  ia: SituacaoIA | null;
  /** Salvando, ou pessoa jurídica: não pergunta. */
  parada: boolean;
  d: DadosCedente;
  /** O que estava no banco quando a página veio. */
  gravado: DadosCedente;
  foco: Campo | null;
  /** Campos em que a pessoa estava quando a proposta chegou. */
  resto: readonly Campo[];
  arquivos: readonly ArquivoDoc[];
  aoChegar: (c: Chegada) => void;
  aoDesistir: () => void;
}) {
  const router = useRouter();
  const [veio, setVeio] = useState(ia);
  const [situacao, setSituacao] = useState(ia);
  const [pedindo, setPedindo] = useState(false);
  /** Do clique, ou de uma leitura que já estava andando, até a proposta chegar. */
  const [esperando, setEsperando] = useState((ia?.lendo ?? 0) > 0);
  const [erro, setErro] = useState<string | null>(null);
  const [recebeu, setRecebeu] = useState(false);

  // A página veio de novo do servidor.
  if (ia && ia !== veio) {
    setVeio(ia);
    setSituacao(ia);
    if (ia.lendo > 0) setEsperando(true);
  }

  /** A resposta chega segundos depois: vale o que está na tela naquela hora. */
  const agora = useRef({ d, gravado, foco, esperando, arquivos, aoChegar, aoDesistir });
  useEffect(() => {
    agora.current = { d, gravado, foco, esperando, arquivos, aoChegar, aoDesistir };
  });

  // Saiu do campo em que estava: pergunta de novo, para preencher o que esperou.
  const faltaResto = resto.length > 0 && !(foco && resto.includes(foco));
  const perguntando = ia !== null && !parada && !pedindo && (esperando || faltaResto);

  useEffect(() => {
    if (!perguntando) return;
    let vivo = true;
    let ocupado = false;
    let quedas = 0;
    const desistir = (motivo: string) => {
      agora.current.aoDesistir();
      setEsperando(false);
      setErro(motivo);
    };
    const perguntar = async () => {
      if (ocupado || document.hidden) return;
      ocupado = true;
      const { d: mandado, gravado: aoAbrir } = agora.current;
      const r = await verLeitura(operacaoId, mandado, aoAbrir).catch(() => null);
      ocupado = false;
      if (!vivo) return;
      if (!r) {
        quedas++;
        if (quedas >= MAX_QUEDAS) desistir('Não deu para ver a leitura. Tente de novo.');
        return;
      }
      quedas = 0;
      if (!r.ok) return desistir(r.error);
      setSituacao(r.situacao);
      const { proposta, falhas } = r;
      if (!proposta) return;
      const tela = agora.current;
      tela.aoChegar({
        leitura: { proposta, falhas },
        mandado,
        foco: tela.foco,
        soResto: !tela.esperando,
      });
      setEsperando(false);
      setErro(null);
      setRecebeu(true);
      // Arquivo que outra pessoa enviou: sem ele aqui, o "Ver" não aparece.
      const conhecidos = new Set(tela.arquivos.map((a) => a.id));
      if (arquivosDa(proposta, falhas).some((id) => !conhecidos.has(id))) router.refresh();
    };
    void perguntar();
    const t = setInterval(perguntar, PERGUNTA_MS);
    // Voltou do WhatsApp: vê na hora, sem esperar a próxima volta.
    document.addEventListener('visibilitychange', perguntar);
    return () => {
      vivo = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', perguntar);
    };
  }, [perguntando, resto, operacaoId, router]);

  /** @param quais  "lidos" traz de volta o que já foi lido, sem mandar ler nada. */
  async function ler(quais: 'novos' | 'lidos') {
    if (pedindo || esperando) return;
    setErro(null);
    if (quais === 'lidos') return setEsperando(true);
    setPedindo(true);
    const r = await lerDocumentos(operacaoId).catch(() => null);
    setPedindo(false);
    if (!r?.ok) return setErro(r?.error ?? 'Não deu para começar a leitura. Tente de novo.');
    setSituacao((s) => s && { ...s, lendo: r.lendo, limite: r.limite });
    // No limite do dia ainda dá para trazer o que já foi lido.
    setEsperando(r.limite === null || r.lendo > 0 || (situacao?.prontos ?? 0) > 0);
  }

  return { situacao, esperando: pedindo || esperando, erro, recebeu, ler };
}
