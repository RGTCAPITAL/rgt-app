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
 * Leitura automática (a IA lê o Banco na ordem da nota; gasta saldo da IA):
 *
 *   node scripts/coleta-noite.mjs --ler                 busca e depois lê
 *   node scripts/coleta-noite.mjs --so-ler              só lê, sem buscar
 *   node scripts/coleta-noite.mjs --so-ler --simular    mostra os 20 próximos, sem gastar
 *   node scripts/coleta-noite.mjs --so-ler --sem-tribunal --max 3
 *                                                       lê 3, sem consultar a Judit
 *
 *   --sem-contato  não busca telefone
 *
 * Só o telefone de quem já é "Vale ligar" (sem a IA), na fonte do CONTATO_FONTE:
 *
 *   node scripts/coleta-noite.mjs --so-contato --simular  mostra quem falta, sem gastar
 *   node scripts/coleta-noite.mjs --so-contato            busca quem falta
 *                          (aceita --max N, --processos A,B e --sem-tribunal,
 *                          que não paga a Judit)
 *
 * Chama a rota local em voltas de ~4 min até a fila do dia acabar e escreve
 * o andamento na tela e em scripts/coleta-AAAA-MM-DD.log (a leitura, em
 * scripts/leitura-AAAA-MM-DD.log).
 */

import { appendFileSync } from 'node:fs';
import { request } from 'node:http';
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
const LER = flag('ler');
const SO_LER = flag('so-ler');
const SIMULAR = flag('simular');
const SEM_TRIBUNAL = flag('sem-tribunal');
const SEM_CONTATO = flag('sem-contato');
const SO_CONTATO = flag('so-contato');
const MAX = opt('max');
const PROCESSOS = opt('processos');
const PASTA = dirname(fileURLToPath(import.meta.url));

// A rota da leitura gasta saldo: só responde a quem manda o CRON_SECRET, que
// fica no .env.local (nunca aparece na tela nem no log).
try {
  process.loadEnvFile(join(PASTA, '..', '.env.local'));
} catch {
  // Sem o arquivo (ou Node antes do 20.12): o aviso abaixo diz o que falta.
}
if (!process.env.CRON_SECRET) {
  console.error(
    'Falta o CRON_SECRET no .env.local (o "vercel env pull" apaga: copie da Vercel, em Production). ' +
      'Precisa também do Node 20.12 ou mais novo.',
  );
  process.exit(1);
}

/**
 * GET na rota local esperando até `ms`. O fetch do Node desiste em 5 min sem
 * resposta, e uma volta da leitura pode levar mais que isso.
 */
function pedirLocal(url, ms) {
  return new Promise((ok, falha) => {
    const req = request(
      url,
      { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ''}` }, timeout: ms },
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
    req.on('timeout', () =>
      req.destroy(new Error(`sem resposta em ${Math.round(ms / 60000)} min`)),
    );
    req.on('error', falha);
    req.end();
  });
}

const dois = (n) => String(n).padStart(2, '0');
const isoLocal = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const ontem = () => isoLocal(new Date(Date.now() - 24 * 3600 * 1000));
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function log(dia, linha, arquivo = 'coleta') {
  const texto = `[${new Date().toLocaleTimeString('pt-BR')}] ${linha}`;
  console.log(texto);
  appendFileSync(join(PASTA, `${arquivo}-${dia}.log`), texto + '\n');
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
      d = await pedirLocal(url, 330_000);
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

const PARADAS = {
  meta: 'bateu a meta de "Vale ligar" com telefone esperando a gestão',
  contato:
    'já há aprovados demais esperando telefone: resolva o CPF e rode --so-contato antes de ler mais',
  limite: 'chegou no limite de gasto do dia da leitura automática',
  erros: 'três falhas seguidas do sistema (saldo da IA, IA ou banco fora do ar)',
  acabou: 'não sobrou processo para ler',
  max: 'leu o máximo pedido',
};
const PASSADAS = {
  tribunal: 'conferir (tribunal)',
  novo: 'novo',
  acompanhar: 'acompanhar (publicação nova)',
  rpv: 'RPV',
  alerta: 'alerta fraco',
};

const linhaDoContato = (c) =>
  `  contato ${c.numero} · ${c.buscaPor ?? '-'}${c.cpfOrigem ? ' (' + c.cpfOrigem + ')' : ''} · ${c.encontrado ? 'achou' : 'não achou'} · ${c.telefones} tel do credor${c.whatsapp ? ' · WhatsApp' : ''}${c.obito === 'sim' ? ' · FALECIDO' : ''}${c.motivo ? ' · ' + c.motivo : ''}${c.erro ? ' · erro: ' + c.erro : ''}`;

/** Só o telefone de quem já é "Vale ligar", sem a IA. Não repete ninguém na mesma sessão. */
async function soContato() {
  const l = (linha) => log(isoLocal(new Date()), linha, 'contato');
  const p = new URLSearchParams({ desde: new Date().toISOString() });
  if (SIMULAR) p.set('simular', '1');
  if (SEM_TRIBUNAL) p.set('tribunal', '0');
  l(
    `Só telefone${SIMULAR ? ' (simulação, não gasta)' : ''}${SEM_TRIBUNAL ? ' · sem Judit' : ''}${MAX ? ` · no máximo ${MAX}` : ''}`,
  );
  if (args.includes('--processos')) p.set('processos', PROCESSOS ?? '');
  const todos = [];
  for (;;) {
    if (MAX) p.set('max', String(Number(MAX) - todos.length));
    let d;
    try {
      d = await pedirLocal(`http://localhost:${PORTA}/api/cron/contatos?${p}`, 900_000);
      if (d.erro) throw new Error(d.erro);
    } catch (e) {
      l(`Parou: falhou (${e.message}). Rodar de novo continua de onde parou.`);
      return;
    }
    if (d.simulacao) {
      const semCpf = d.proximos.filter((x) => !x.cpf).length;
      l(`  Fonte: ${d.fonte} · ${d.bons} "Vale ligar" · ${d.pendentes} sem busca nessa fonte`);
      d.proximos.forEach((x, i) =>
        l(
          `  ${String(i + 1).padStart(3)}. ${x.numero} · ${x.cpf ? 'CPF de graça (' + x.cpf + ')' : 'sem CPF: precisa da Judit'}`,
        ),
      );
      l(`  ${d.proximos.length - semCpf} com CPF de graça, ${semCpf} sem CPF.`);
      return;
    }
    // Voltar alguém já tentado = o banco não gravou a busca: parar antes de pagar de novo.
    const repetiu = d.contatos.some((c) => todos.some((t) => t.numero === c.numero));
    todos.push(...d.contatos);
    d.contatos.forEach((c) => l(linhaDoContato(c)));
    if (d.parou === 'tempo' && d.contatos.length > 0 && !repetiu) continue;
    const motivo = repetiu
      ? 'o banco não está gravando as buscas'
      : d.parou === 'erros'
        ? 'três falhas seguidas (veja o erro acima)'
        : d.parou === 'tempo'
          ? 'uma volta inteira sem conseguir buscar ninguém'
          : d.parou === 'sem_saldo'
            ? 'a Judit está SEM SALDO: recarregue e rode de novo (ou use --sem-tribunal para buscar só quem tem CPF de graça)'
            : MAX && todos.length >= Number(MAX)
              ? 'buscou o máximo pedido'
              : 'não sobrou ninguém pra buscar';
    l(
      `Parou: ${motivo}. Fonte: ${d.fonte} · ${todos.length} tentados · ${todos.filter((c) => c.telefones > 0).length} com telefone · ${todos.filter((c) => c.whatsapp).length} com WhatsApp.`,
    );
    return;
  }
}

/**
 * A leitura automática, em voltas, até parar por um motivo. Cada volta começa
 * leituras por ~2 min e espera as que começaram (até 5 min cada): o tempo de
 * espera aqui é maior que isso, pra nunca abrir uma volta em cima da outra.
 */
async function ler() {
  const hoje = isoLocal(new Date());
  const l = (linha) => log(hoje, linha, 'leitura');
  const p = new URLSearchParams();
  if (SIMULAR) p.set('simular', '1');
  if (SEM_TRIBUNAL) p.set('tribunal', '0');
  if (SEM_CONTATO) p.set('contato', '0');
  if (MAX) p.set('max', MAX);
  const url = `http://localhost:${PORTA}/api/cron/leitura?${p}`;
  l(
    `Leitura automática${SIMULAR ? ' (simulação, não gasta)' : ''}${SEM_TRIBUNAL ? ' · sem Judit' : ''}${SEM_CONTATO ? ' · sem buscar contato' : ''}${MAX ? ` · no máximo ${MAX} por volta` : ''}`,
  );
  let falhasSeguidas = 0;
  let voltasVazias = 0;
  let tentouDepoisDeErro = false;
  let total = 0;
  for (;;) {
    let d;
    try {
      d = await pedirLocal(url, 900_000);
      if (d.erro) throw new Error(d.erro);
      falhasSeguidas = 0;
    } catch (e) {
      falhasSeguidas++;
      l(`  falhou (${e.message}).`);
      if (falhasSeguidas >= 3) {
        l('  3 falhas seguidas: parei. Veja se o `npm run dev` está aberto.');
        return;
      }
      // Espera a volta que pode ter ficado rodando no servidor acabar.
      l('  Tentando de novo em 10 min…');
      await dormir(600_000);
      continue;
    }
    if (d.simulacao) {
      l(
        `  Os próximos ${d.proximos.length} da fila (olhou ${d.olhados ?? 0} processos no Diário, de graça):`,
      );
      d.proximos.forEach((c, i) =>
        l(
          `  ${String(i + 1).padStart(3)}. ${c.numero_processo} · ${PASSADAS[c.passada] ?? c.passada}${c.olhada ? ' · ' + c.olhada.motivo : ''}`,
        ),
      );
      return;
    }
    for (const x of d.lidos) {
      total++;
      l(
        `  ${x.numero} · ${PASSADAS[x.passada] ?? x.passada} · ${x.decisao ?? '-'}${x.erro ? ' · erro: ' + x.erro : ''} · US$ ${x.custoUsd.toFixed(4)}`,
      );
    }
    for (const c of d.contatos ?? []) l(linhaDoContato(c));
    if (d.semSaldoJudit)
      l('  ATENÇÃO: a Judit está SEM SALDO. Sem CPF, não há telefone: recarregue.');
    l(
      `  volta: ${d.conferidos ?? 0} olhados de graça · ${d.lidos.length} lidos pela IA · "Vale ligar" com telefone ${d.prontos} de ${d.meta} (${d.esperando} esperando telefone) · gasto do dia US$ ${d.gastoDia.toFixed(2)} de ${d.limiteUsd.toFixed(2)}`,
    );
    // Uma volta que leu sem terminar em erro: a próxima instabilidade ganha outra chance.
    if (d.lidos.length > 0 && d.parou !== 'erros') tentouDepoisDeErro = false;
    if (d.parou === 'tempo') {
      // Conferir o Diário sem achar novidade também é andar a fila.
      const andou = d.lidos.length > 0 || (d.conferidos ?? 0) > 0;
      voltasVazias = andou ? 0 : voltasVazias + 1;
      if (voltasVazias >= 2) {
        l('Parou: duas voltas seguidas sem ler nada.');
        return;
      }
      continue;
    }
    if (d.parou === 'erros' && !tentouDepoisDeErro) {
      // Uma instabilidade curta da IA derruba três leituras juntas: tenta mais uma vez.
      tentouDepoisDeErro = true;
      l('  Três falhas seguidas. Tentando mais uma volta em 15 min…');
      await dormir(900_000);
      continue;
    }
    l(
      `Parou: ${PARADAS[d.parou] ?? d.parou}. ${total} lidos nesta sessão; "Vale ligar" com telefone ${d.prontos} de ${d.meta} (${d.esperando} esperando telefone); gasto do dia US$ ${d.gastoDia.toFixed(2)} de ${d.limiteUsd.toFixed(2)}.`,
    );
    return;
  }
}

if (SO_CONTATO) {
  if (AS) await esperarAte(AS);
  await soContato();
} else if (SO_LER) {
  if (AS) await esperarAte(AS);
  await ler();
} else if (TODO_DIA) {
  const hora = AS ?? '02:00';
  console.log(`Modo todo dia: às ${hora} busca o dia anterior. Deixe esta janela aberta.`);
  for (;;) {
    await esperarAte(hora);
    await coletarComRetentativa(ontem());
    if (LER) await ler();
  }
} else {
  if (AS) await esperarAte(AS);
  await coletarComRetentativa(DIA_FIXO ?? ontem());
  if (LER) await ler();
}
