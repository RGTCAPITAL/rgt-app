import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

/**
 * Quanto tempo a conexão pode ficar caída, com a tela à vista, antes de virar
 * erro no console. Queda curta é normal e a biblioteca volta sozinha.
 */
export const LIMITE_SEM_CONEXAO_MS = 30_000;

export type OpcoesAssinatura = {
  /**
   * A conexão caiu e voltou. O Realtime não reenvia o que aconteceu no meio
   * (aviso criado com o notebook dormindo, por exemplo): quem assina recarrega
   * os dados da tela pra não ficar pra trás.
   */
  aoReconectar?: () => void;
};

/**
 * Assina um canal do Realtime já com a sessão do usuário.
 *
 * A armadilha: no navegador, a sessão vem do cookie e carrega de forma
 * assíncrona. Um canal assinado direto no `useEffect` entra antes disso, como
 * anônimo — e a RLS das tabelas (destinatario = auth.uid(), dono do lead)
 * filtra tudo. O canal fica SUBSCRIBED, não dá erro nenhum, e nenhum evento
 * chega. Aconteceu no primeiro teste do sino ao vivo (2026-10-28).
 *
 * Por isso: pega a sessão, entrega o token ao Realtime, e só então assina. A
 * renovação do token depois disso o próprio cliente do Supabase repassa.
 *
 * Quedas (07/12/2026): o console mostrava "[avisos] realtime CHANNEL_ERROR
 * transport failure" e parecia defeito do sino. Não era: a biblioteca fecha a
 * conexão de propósito ao sair da página (pagehide) e, com a aba em segundo
 * plano, o computador dormindo ou a rede piscando, cai e reconecta sozinha em
 * ~1 s. Agora sair da página não acusa nada, queda que volta não acusa e
 * dispara `aoReconectar`, e só vira erro se ficar caída mais de
 * LIMITE_SEM_CONEXAO_MS com a tela à vista (aba escondida, o navegador segura
 * a reconexão de propósito).
 *
 * Devolve a função de limpeza do `useEffect`.
 */
export function assinarAutenticado(
  supabase: SupabaseClient,
  montar: () => RealtimeChannel,
  rotulo: string,
  { aoReconectar }: OpcoesAssinatura = {},
): () => void {
  let canal: RealtimeChannel | null = null;
  let encerrado = false;
  /** Caiu depois de ter conectado: na volta, a tela precisa recarregar. */
  let caiu = false;
  /** A página está indo embora: a biblioteca desconecta, não é falha. */
  let saindo = false;
  let alarme: ReturnType<typeof setTimeout> | null = null;

  function desarmar() {
    if (alarme) clearTimeout(alarme);
    alarme = null;
  }
  function armar(motivo: unknown) {
    if (alarme) return;
    alarme = setTimeout(function conferir() {
      alarme = null;
      if (encerrado || !caiu) return;
      if (document.visibilityState === 'hidden') {
        alarme = setTimeout(conferir, LIMITE_SEM_CONEXAO_MS);
        return;
      }
      console.error(
        `[${rotulo}] realtime sem conexão há mais de ${LIMITE_SEM_CONEXAO_MS / 1000} s`,
        motivo ?? '',
      );
    }, LIMITE_SEM_CONEXAO_MS);
  }

  const aoSair = () => {
    saindo = true;
  };
  const aoVoltarPraPagina = (e: PageTransitionEvent) => {
    saindo = false;
    // Voltou pelo "Voltar" do navegador com a página guardada: a biblioteca
    // reconecta, e o que chegou enquanto isso precisa ser lido de novo.
    if (e.persisted) caiu = true;
  };
  window.addEventListener('pagehide', aoSair);
  window.addEventListener('pageshow', aoVoltarPraPagina);

  void (async () => {
    const { data } = await supabase.auth.getSession();
    if (encerrado) return;
    if (data.session) await supabase.realtime.setAuth(data.session.access_token);
    if (encerrado) return;
    canal = montar().subscribe((status, err) => {
      if (encerrado) return;
      if (status === 'SUBSCRIBED') {
        desarmar();
        if (caiu) {
          caiu = false;
          aoReconectar?.();
        }
      } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !saindo) {
        caiu = true;
        armar(err);
      }
    });
  })();

  return () => {
    encerrado = true;
    desarmar();
    window.removeEventListener('pagehide', aoSair);
    window.removeEventListener('pageshow', aoVoltarPraPagina);
    if (canal) void supabase.removeChannel(canal);
  };
}
