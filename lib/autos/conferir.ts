import { normalizarCnj } from '@/lib/djen/mappers';
import { trechoConfere } from '@/lib/triagem/freios';
import { ondeFicam, type Pagina } from './paginas';
import { TEMAS, type ParecerIA, type Ponto, type ResultadoAutos } from './schema';

/**
 * O que o app confere na resposta da IA, sem confiar nela: se cada trecho está
 * mesmo na página citada, se os 11 pontos foram tratados, se a recomendação
 * combina com os pontos e se os autos são do processo certo. Puro.
 */
export function conferirParecer(
  ia: ParecerIA,
  ctx: { numero: string; dentro: readonly Pagina[]; fora: readonly Pagina[]; arquivos: number },
): ResultadoAutos {
  const avisos: string[] = [];
  const achar = (arquivo: number, pagina: number) =>
    ctx.dentro.find((p) => p.arquivo === arquivo && p.pagina === pagina);

  const pontos: Ponto[] = TEMAS.map(({ key }) => {
    const p = ia.pontos.find((x) => x.tema === key);
    if (!p)
      return {
        tema: key,
        situacao: 'nao_consta',
        texto: 'A leitura não tratou deste ponto. Confira nos autos.',
        provas: [],
      };
    return {
      ...p,
      provas: p.provas.map((x) => {
        const pagina = achar(x.arquivo, x.pagina);
        if (pagina?.imagem) return { ...x, confere: null };
        // O trecho pode passar de uma página para a outra.
        const texto = [pagina, achar(x.arquivo, x.pagina + 1)].map((y) => y?.texto ?? '').join(' ');
        return { ...x, confere: !!pagina && trechoConfere(x.trecho, texto) };
      }),
    };
  });

  let { recomendacao } = ia;
  const rotulos = (l: Ponto[]) =>
    l.map((p) => TEMAS.find((t) => t.key === p.tema)!.rotulo.toLowerCase()).join(', ');
  if (recomendacao === 'comprar') {
    const impede = pontos.filter((p) => p.situacao === 'problema');
    const semBase = pontos.filter(
      (p) => p.situacao === 'nao_consta' && ['titularidade', 'decisao_final'].includes(p.tema),
    );
    if (impede.length > 0 || semBase.length > 0) {
      recomendacao = 'conferir';
      avisos.push(
        `O rascunho recomenda a compra, mas há ponto que não deixa: ${rotulos([...impede, ...semBase])}. Confira antes de usar.`,
      );
    }
  }

  const falhas = pontos.flatMap((p) => p.provas).filter((p) => p.confere === false).length;
  if (falhas > 0)
    avisos.push(
      falhas === 1
        ? 'Um trecho citado não foi encontrado na página indicada. Está marcado abaixo.'
        : `${falhas} trechos citados não foram encontrados na página indicada. Estão marcados abaixo.`,
    );

  const cnj = normalizarCnj(ctx.numero);
  const temImagem = ctx.dentro.some((p) => p.imagem);
  if (!ctx.dentro.some((p) => normalizarCnj(p.texto).includes(cnj)))
    avisos.push(
      `O número deste processo não aparece no texto dos autos${temImagem ? ' (as folhas digitalizadas não entram nessa busca)' : ''}. Confira se o arquivo é o certo.`,
    );

  if (ctx.fora.length > 0)
    avisos.push(
      `Os autos são grandes e ${ctx.fora.length} páginas ficaram sem leitura: ${ondeFicam(ctx.fora, ctx.arquivos)}.`,
    );

  return { ...ia, recomendacao, pontos, avisos };
}
