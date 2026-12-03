#!/usr/bin/env node
/**
 * Teste do robô do Banco de processos no computador do Mateo (decisão de
 * 03/12/2026: o robô não roda em produção até o app estar pronto).
 * Funciona no Mac e no Windows (só precisa do Node).
 *
 * Com o app rodando em outra janela (`npm run dev`):
 *
 *   node scripts/coleta-noite.mjs                       busca ontem, agora
 *   node scripts/coleta-noite.mjs --dia 2026-12-02      um dia específico
 *   node scripts/coleta-noite.mjs --tribunais TRF5,TJAL só esses tribunais
 *   node scripts/coleta-noite.mjs --todo-dia --as 02:00 toda madrugada às 2h,
 *                                                       busca o dia anterior
 *
 * Chama a rota local em voltas de ~4 min até a fila do dia acabar e escreve
 * o andamento na tela e em scripts/coleta-AAAA-MM-DD.log.
 */

import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (nome) => {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (nome) => args.includes(`--${nome}`);

const PORTA = opt('porta') ?? '3001';
const TRIBUNAIS = opt('tribunais');
const DIA_FIXO = opt('dia');
const AS = opt('as'); // HH:MM
const TODO_DIA = flag('todo-dia');
const PASTA = dirname(fileURLToPath(import.meta.url));

const dois = (n) => String(n).padStart(2, '0');
const isoLocal = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const ontem = () => isoLocal(new Date(Date.now() - 24 * 3600 * 1000));
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function log(dia, linha) {
  const texto = `[${new Date().toLocaleTimeString('pt-BR')}] ${linha}`;
  console.log(texto);
  appendFileSync(join(PASTA, `coleta-${dia}.log`), texto + '\n');
}

async function esperarAte(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const alvo = new Date();
  alvo.setHours(h, m, 0, 0);
  if (alvo <= new Date()) alvo.setDate(alvo.getDate() + 1);
  console.log(`Esperando até ${alvo.toLocaleString('pt-BR')}…`);
  await dormir(alvo - new Date());
}

async function coletar(dia, retentar = false) {
  const p = new URLSearchParams({ dia });
  if (retentar) p.set('retentar', '1');
  if (TRIBUNAIS) p.set('tribunais', TRIBUNAIS);
  const url = `http://localhost:${PORTA}/api/cron/coleta-diario?${p}`;
  log(
    dia,
    `Robô do Banco de processos · dia ${dia}${TRIBUNAIS ? ` · ${TRIBUNAIS}` : ' · todos os tribunais'}`,
  );
  let total = 0;
  let falhasSeguidas = 0;
  const inicio = Date.now();
  for (;;) {
    let d;
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(330_000) });
      d = await resp.json();
      if (d.erro) throw new Error(d.erro);
      falhasSeguidas = 0;
    } catch (e) {
      falhasSeguidas++;
      log(dia, `  falhou (${e.message}). O app está rodando? Tentando de novo em 1 min…`);
      if (falhasSeguidas >= 5) {
        log(dia, '  5 falhas seguidas: parei. Veja se o `npm run dev` está aberto.');
        return;
      }
      await dormir(60_000);
      continue;
    }
    for (const f of d.feitos) {
      total += f.novos;
      const erro = f.descartados?.erro ? '  ⚠ erro' : '';
      log(
        dia,
        `  ${f.tribunal.padEnd(6)} ${String(f.publicacoes).padStart(6)} publicações · ${String(f.novos).padStart(5)} novos · ${String(f.jaNoBanco).padStart(4)} já no banco${erro}`,
      );
    }
    if (d.acabou) break;
  }
  const min = Math.round((Date.now() - inicio) / 60000);
  log(dia, `Fim do dia ${dia}: ${total} processos novos no banco em ${min} min.`);
  return total;
}

/** Uma passada no dia e, no fim, mais uma só pros tribunais que deram erro. */
async function coletarComRetentativa(dia) {
  await coletar(dia);
  log(dia, 'Tentando de novo os tribunais que deram erro (se houver)…');
  await dormir(30_000);
  await coletar(dia, true);
}

if (TODO_DIA) {
  const hora = AS ?? '02:00';
  console.log(`Modo todo dia: às ${hora} busca o dia anterior. Deixe esta janela aberta.`);
  for (;;) {
    await esperarAte(hora);
    await coletarComRetentativa(ontem());
  }
} else {
  if (AS) await esperarAte(AS);
  await coletarComRetentativa(DIA_FIXO ?? ontem());
}
