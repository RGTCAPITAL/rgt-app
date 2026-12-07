import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { assinarAutenticado, LIMITE_SEM_CONEXAO_MS } from './realtime';

type Status = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';

/** Supabase de mentira: guarda o callback do subscribe pra o teste ditar o status. */
function montarCenario() {
  let avisarStatus: ((s: Status, err?: Error) => void) | null = null;
  const canal = {
    subscribe(cb: (s: Status, err?: Error) => void) {
      avisarStatus = cb;
      return canal;
    },
  };
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
    realtime: { setAuth: vi.fn(async () => {}) },
    removeChannel: vi.fn(async () => 'ok'),
  };
  const ouvintes = new Map<string, (e: { persisted?: boolean }) => void>();
  vi.stubGlobal('window', {
    addEventListener: (nome: string, f: (e: { persisted?: boolean }) => void) =>
      ouvintes.set(nome, f),
    removeEventListener: (nome: string) => ouvintes.delete(nome),
  });
  vi.stubGlobal('document', { visibilityState: 'visible' });

  const aoReconectar = vi.fn();
  const parar = assinarAutenticado(
    supabase as unknown as SupabaseClient,
    () => canal as unknown as RealtimeChannel,
    'avisos',
    { aoReconectar },
  );
  return {
    supabase,
    ouvintes,
    aoReconectar,
    parar,
    status: (s: Status) => avisarStatus!(s, new Error('channel error: transport failure')),
    /** Espera o getSession/setAuth assíncronos e o subscribe. */
    pronto: () => vi.waitFor(() => expect(avisarStatus).not.toBeNull()),
  };
}

describe('assinarAutenticado', () => {
  let erro: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    erro = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    erro.mockRestore();
  });

  it('entrega o token da sessão antes de assinar', async () => {
    const c = montarCenario();
    await c.pronto();
    expect(c.supabase.realtime.setAuth).toHaveBeenCalledWith('token');
  });

  it('primeira conexão não recarrega a tela', async () => {
    const c = montarCenario();
    await c.pronto();
    c.status('SUBSCRIBED');
    expect(c.aoReconectar).not.toHaveBeenCalled();
  });

  it('queda que volta sozinha não acusa erro e recarrega a tela uma vez', async () => {
    const c = montarCenario();
    await c.pronto();
    c.status('SUBSCRIBED');
    c.status('CHANNEL_ERROR');
    c.status('CHANNEL_ERROR');
    vi.advanceTimersByTime(1_000);
    c.status('SUBSCRIBED');
    vi.advanceTimersByTime(LIMITE_SEM_CONEXAO_MS * 2);
    expect(erro).not.toHaveBeenCalled();
    expect(c.aoReconectar).toHaveBeenCalledTimes(1);
  });

  it('sair da página não acusa erro (a biblioteca desconecta de propósito)', async () => {
    const c = montarCenario();
    await c.pronto();
    c.ouvintes.get('pagehide')!({});
    c.status('CHANNEL_ERROR');
    vi.advanceTimersByTime(LIMITE_SEM_CONEXAO_MS * 2);
    expect(erro).not.toHaveBeenCalled();
  });

  it('caída por mais de 30 s com a tela à vista vira erro, uma vez', async () => {
    const c = montarCenario();
    await c.pronto();
    c.status('SUBSCRIBED');
    c.status('CHANNEL_ERROR');
    vi.advanceTimersByTime(LIMITE_SEM_CONEXAO_MS - 1);
    expect(erro).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(erro).toHaveBeenCalledTimes(1);
    expect(String(erro.mock.calls[0][0])).toMatch(
      /\[avisos\] realtime sem conexão há mais de 30 s/,
    );
  });

  it('aba escondida não acusa; volta à vista ainda caída, acusa', async () => {
    const c = montarCenario();
    await c.pronto();
    c.status('CHANNEL_ERROR');
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    vi.advanceTimersByTime(LIMITE_SEM_CONEXAO_MS * 3);
    expect(erro).not.toHaveBeenCalled();
    vi.stubGlobal('document', { visibilityState: 'visible' });
    vi.advanceTimersByTime(LIMITE_SEM_CONEXAO_MS);
    expect(erro).toHaveBeenCalledTimes(1);
  });

  it('voltou pelo "Voltar" do navegador: recarrega quando reconectar', async () => {
    const c = montarCenario();
    await c.pronto();
    c.status('SUBSCRIBED');
    c.ouvintes.get('pagehide')!({});
    c.status('CHANNEL_ERROR');
    c.ouvintes.get('pageshow')!({ persisted: true });
    c.status('SUBSCRIBED');
    expect(c.aoReconectar).toHaveBeenCalledTimes(1);
  });

  it('a limpeza tira o canal e os ouvintes, e ignora status que chegar depois', async () => {
    const c = montarCenario();
    await c.pronto();
    c.status('CHANNEL_ERROR');
    c.parar();
    expect(c.supabase.removeChannel).toHaveBeenCalledTimes(1);
    expect(c.ouvintes.size).toBe(0);
    c.status('SUBSCRIBED');
    vi.advanceTimersByTime(LIMITE_SEM_CONEXAO_MS * 2);
    expect(c.aoReconectar).not.toHaveBeenCalled();
    expect(erro).not.toHaveBeenCalled();
  });
});
