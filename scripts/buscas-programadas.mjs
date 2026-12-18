#!/usr/bin/env node
/**
 * Roda as buscas programadas (/admin/buscas) no computador do Mateo, com o app
 * aberto em outra janela (`npm run dev`). GASTA saldo da IA, até o limite do
 * dia (LEITURA_LIMITE_USD_DIA); o que faltar continua no dia seguinte.
 *
 *   node scripts/buscas-programadas.mjs          roda as que já deram a hora e sai
 *   node scripts/buscas-programadas.mjs --ficar  fica aberto e roda cada uma na hora
 *   ... --sem-ler                                só separa, sem a IA ler (de graça)
 *   ... --sem-tribunal                           não paga a Judit para achar o CPF
 *
 * O andamento sai na tela e em scripts/buscas-AAAA-MM-DD.log.
 */

import { appendFileSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FICAR = process.argv.includes('--ficar');
const PASTA = dirname(fileURLToPath(import.meta.url));
const URL_LOCAL = `http://localhost:${process.env.PORTA ?? '3001'}/api/cron/buscas?${new URLSearchParams(
  {
    ...(process.argv.includes('--sem-ler') && { sem_ler: '1' }),
    ...(process.argv.includes('--sem-tribunal') && { tribunal: '0' }),
  },
)}`;

try {
  process.loadEnvFile(join(PASTA, '..', '.env.local'));
} catch {
  // O aviso abaixo diz o que falta.
}
if (!process.env.CRON_SECRET) {
  console.error('Falta o CRON_SECRET no .env.local.');
  process.exit(1);
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function log(linha) {
  const agora = new Date();
  const texto = `[${agora.toLocaleTimeString('pt-BR')}] ${linha}`;
  console.log(texto);
  const dia = agora.toLocaleDateString('sv-SE');
  appendFileSync(join(PASTA, `buscas-${dia}.log`), texto + '\n');
}

/** Uma volta pode levar mais de 5 min, e o fetch do Node desiste antes disso. */
function volta() {
  return new Promise((ok, falha) => {
    const req = request(
      URL_LOCAL,
      { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, timeout: 900_000 },
      (resp) => {
        let corpo = '';
        resp.setEncoding('utf8');
        resp.on('data', (p) => (corpo += p));
        resp.on('end', () => {
          try {
            ok(JSON.parse(corpo));
          } catch {
            falha(new Error(`resposta ${resp.statusCode} sem JSON`));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('sem resposta em 15 min')));
    req.on('error', falha);
    req.end();
  });
}

let falhas = 0;
log(`Buscas programadas${FICAR ? ' · fico aberto, esperando a hora de cada uma' : ''}`);
for (;;) {
  let d;
  try {
    d = await volta();
    if (d.erro) throw new Error(d.erro);
  } catch (e) {
    d = { falha: e.message };
  }
  if (d.nada) {
    if (!FICAR) {
      log('Nenhuma busca para rodar agora.');
      break;
    }
    await dormir(5 * 60_000);
    continue;
  }
  for (const x of d.lidosAgora ?? [])
    log(
      `  ${x.numero} · ${x.decisao ?? '-'}${x.erro ? ' · erro: ' + x.erro : ''} · US$ ${x.custoUsd.toFixed(4)}`,
    );
  if (d.encontrados !== undefined)
    log(
      `  olhados nesta volta ${d.olhados} · encontrados ${d.encontrados} · lidos ${d.lidos} · gasto US$ ${d.gasto_usd.toFixed(2)} · vale ligar ${d.vale_ligar}`,
    );
  if (d.falha) {
    falhas++;
    log(`  falhou: ${d.falha}`);
    if (falhas >= 3) {
      log('3 falhas seguidas: parei. A busca continua de onde parou quando rodar de novo.');
      break;
    }
    await dormir(10 * 60_000);
    continue;
  }
  falhas = 0;
  if (d.fim) log(`Busca terminada: ${d.fim}.`);
  if (d.esperar) {
    log('O limite do dia acabou. O que falta continua amanhã.');
    if (!FICAR) break;
    await dormir(30 * 60_000);
  }
}
