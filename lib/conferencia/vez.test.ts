import { beforeEach, expect, it, vi } from 'vitest';

/** A vez guardada, num banco de mentira de uma linha só. */
const banco = vi.hoisted(() => ({ vez: { dono: null as string | null, ate: '' }, caiu: false }));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => {
    if (banco.caiu) throw new Error('sem banco');
    return {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...banco.vez } }) }) }),
        update: (vez: typeof banco.vez) => {
          let dono: string | undefined;
          const q = {
            eq: (coluna: string, valor: string) => {
              if (coluna === 'dono') dono = valor;
              return q;
            },
            then: (pronto: (v: unknown) => unknown) => {
              if (dono === undefined || dono === banco.vez.dono) banco.vez = { ...vez };
              return Promise.resolve({ error: null }).then(pronto);
            },
          };
          return q;
        },
      }),
    };
  },
}));

const { comDiarioSoMeu } = await import('./vez');
const livre = () => banco.vez.dono === null && Date.parse(banco.vez.ate) === 0;
const presa = () => banco.vez.dono !== null && Date.parse(banco.vez.ate) > Date.now();

/** Uma rotina que só termina quando o teste manda. */
function rotina() {
  let acabar = () => {};
  const espera = new Promise<void>((ok) => (acabar = ok));
  const fim = comDiarioSoMeu(() => espera);
  return { acabar: () => (acabar(), fim) };
}

beforeEach(() => {
  banco.vez = { dono: null, ate: new Date(0).toISOString() };
  banco.caiu = false;
});

it('segura durante a tarefa e solta no fim, mesmo com erro', async () => {
  await expect(
    comDiarioSoMeu(async () => {
      expect(presa()).toBe(true);
      throw new Error('falhou');
    }),
  ).rejects.toThrow('falhou');
  expect(livre()).toBe(true);
});

it('a rotina curta que chegou depois não solta a vez da longa', async () => {
  const longa = rotina();
  await vi.waitFor(() => expect(presa()).toBe(true));
  const daLonga = banco.vez.dono;
  await comDiarioSoMeu(async () => expect(banco.vez.dono).not.toBe(daLonga));
  expect(banco.vez.dono).toBe(daLonga);
  await longa.acabar();
  expect(livre()).toBe(true);
});

it('tomou a vez da conferência: no fim deixa livre, sem devolver a ela', async () => {
  banco.vez = { dono: 'aaaaaaaa-0000', ate: new Date(Date.now() + 60_000).toISOString() };
  await comDiarioSoMeu(async () => {});
  expect(livre()).toBe(true);
});

it('no descanso da conferência, devolve o descanso', async () => {
  const descanso = { dono: null, ate: new Date(Date.now() + 60_000).toISOString() };
  banco.vez = { ...descanso };
  await comDiarioSoMeu(async () => {});
  expect(banco.vez).toEqual(descanso);
});

it('sem o banco, a tarefa roda do mesmo jeito', async () => {
  banco.caiu = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await comDiarioSoMeu(async () => 42)).toBe(42);
});
