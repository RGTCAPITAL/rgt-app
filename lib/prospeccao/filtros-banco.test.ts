import { describe, expect, it } from 'vitest';
import {
  aplicarOps,
  contarPorUf,
  filtrosAtivos,
  interpretarBusca,
  lerFiltros,
  operacoesDaVisao,
  operacoesDoFiltro,
  resolverPaginacao,
  ufsDoTribunal,
  type ConsultaFiltravel,
} from './filtros-banco';

const url = (s: string) => {
  const p = new URLSearchParams(s);
  return lerFiltros((k) => p.get(k));
};
const CTX = { inicioHojeMs: Date.parse('2026-12-16T00:00:00-03:00') };

/** Consulta de mentira: anota cada chamada como "metodo(args)". */
class Gravador implements ConsultaFiltravel {
  chamadas: string[] = [];
  private anota(nome: string, args: unknown[]) {
    this.chamadas.push(`${nome}(${args.map((a) => JSON.stringify(a)).join(', ')})`);
    return this;
  }
  eq(c: string, v: unknown) {
    return this.anota('eq', [c, v]);
  }
  gte(c: string, v: unknown) {
    return this.anota('gte', [c, v]);
  }
  lte(c: string, v: unknown) {
    return this.anota('lte', [c, v]);
  }
  lt(c: string, v: unknown) {
    return this.anota('lt', [c, v]);
  }
  in(c: string, v: readonly unknown[]) {
    return this.anota('in', [c, v]);
  }
  is(c: string, v: null) {
    return this.anota('is', [c, v]);
  }
  not(c: string, op: string, v: unknown) {
    return this.anota('not', [c, op, v]);
  }
  like(c: string, v: string) {
    return this.anota('like', [c, v]);
  }
  overlaps(c: string, v: readonly string[]) {
    return this.anota('overlaps', [c, v]);
  }
  or(f: string) {
    return this.anota('or', [f]);
  }
}
const montar = (s: string) => aplicarOps(new Gravador(), operacoesDoFiltro(url(s), CTX)).chamadas;

describe('lerFiltros', () => {
  it('links antigos (um valor por parâmetro) continuam valendo', () => {
    const f = url(
      'tribunal=TJAL&faixa=100-250&devedor=INSS&tipo=RPV&esfera=sem&status=enriquecido&lote=diario:2026-12-15&chegou=ontem&origem=diario',
    );
    expect(f.tribunal).toEqual(['TJAL']);
    expect(f.faixa).toEqual(['100-250']);
    expect(f.devedor).toEqual(['INSS']);
    expect(f.tipo).toEqual(['RPV']);
    expect(f.esfera).toEqual(['sem']);
    expect(f.status).toEqual(['enriquecido']);
    expect(f.lote).toBe('diario:2026-12-15');
    expect(f.chegou).toBe('ontem');
    expect(f.origem).toBe('diario');
  });

  it('vários valores: vírgula, e "|" no devedor (nome de ente tem vírgula)', () => {
    const f = url(
      'tribunal=TJAL,TRF5&devedor=ESTADO DE X, SECRETARIA|INSS&esfera=Federal,Estadual',
    );
    expect(f.tribunal).toEqual(['TJAL', 'TRF5']);
    expect(f.devedor).toEqual(['ESTADO DE X, SECRETARIA', 'INSS']);
    expect(f.esfera).toEqual(['Federal', 'Estadual']);
  });

  it('valor desconhecido é ignorado', () => {
    const f = url(
      'tipo=Outro&faixa=xpto&status=quebrado&nota=150&dono=nao-e-uuid&chegou=ano&loa=20x7',
    );
    expect(f.tipo).toEqual([]);
    expect(f.faixa).toEqual([]);
    expect(f.status).toEqual([]);
    expect(f.nota).toBeNull();
    expect(f.dono).toBe('');
    expect(f.chegou).toBe('');
    expect(f.loa).toEqual([]);
    expect(filtrosAtivos(f)).toEqual([]);
  });

  it('filtrosAtivos lista só o que está em uso', () => {
    expect(filtrosAtivos(url('tribunal=TJAL&nota=70&nome=sim'))).toEqual([
      'tribunal',
      'nota',
      'nome',
    ]);
  });
});

describe('interpretarBusca', () => {
  it('só dígitos (com pontuação do CNJ) procura no número', () => {
    expect(interpretarBusca('0802417-36.2023')).toEqual({
      tipo: 'numero',
      digitos: '0802417362023',
    });
    expect(interpretarBusca('12')).toBeNull();
  });
  it('com letra procura em credor, advogado e OAB', () => {
    expect(interpretarBusca('Fulano da Silva')).toEqual({
      tipo: 'texto',
      partes: ['Fulano', 'da', 'Silva'],
    });
    expect(interpretarBusca('AL 12345')).toEqual({ tipo: 'texto', partes: ['AL', '12345'] });
    expect(interpretarBusca('ab')).toBeNull();
    // vírgula e parêntese não chegam ao filtro
    expect(interpretarBusca('a,(b)c')).toEqual({ tipo: 'texto', partes: ['a', 'b', 'c'] });
  });
});

describe('operacoesDoFiltro + aplicarOps', () => {
  it('busca por nome vira um "ou" nos três campos', () => {
    expect(montar('q=fulano silva')).toEqual([
      'or("cedente_nome_provavel.ilike.*fulano*silva*,advogado_nome.ilike.*fulano*silva*,advogado_oab.ilike.*fulano*silva*")',
    ]);
    expect(montar('q=0802417')).toEqual(['like("numero_processo", "%0802417%")']);
  });

  it('um valor vira eq; vários, in; "sem" vira nulo', () => {
    expect(montar('tribunal=TJAL')).toEqual(['eq("tribunal", "TJAL")']);
    expect(montar('tribunal=TJAL,TRF5')).toEqual(['in("tribunal", ["TJAL","TRF5"])']);
    expect(montar('tipo=sem')).toEqual(['is("tipo_requisicao", null)']);
    expect(montar('devedor=sem|ESTADO DE X, SECRETARIA')).toEqual([
      'or("ente_devedor_nome.is.null,ente_devedor_nome.in.(\\"ESTADO DE X, SECRETARIA\\")")',
    ]);
  });

  it('faixa de valor: uma vira gte/lt, várias com "Sem valor" viram um "ou"', () => {
    expect(montar('faixa=100-250')).toEqual([
      'gte("valor_face", 100000)',
      'lt("valor_face", 250000)',
    ]);
    expect(montar('faixa=sem')).toEqual(['is("valor_face", null)']);
    expect(montar('faixa=ate100,acima2mi,sem')).toEqual([
      'or("valor_face.lt.100000,valor_face.gte.2000000,valor_face.is.null")',
    ]);
    expect(montar('vmin=150000&vmax=300000')).toEqual([
      'gte("valor_face", 150000)',
      'lte("valor_face", 300000)',
    ]);
  });

  it('dois grupos "ou" vão num or só, com and', () => {
    expect(montar('q=fulano&tipo=sem,RPV')).toEqual([
      'or("and(or(cedente_nome_provavel.ilike.*fulano*,advogado_nome.ilike.*fulano*,advogado_oab.ilike.*fulano*),or(tipo_requisicao.is.null,tipo_requisicao.in.(\\"RPV\\")))")',
    ]);
  });

  it('filtros novos: LOA, nota mínima, nome, observação, alerta, dono, UF', () => {
    expect(montar('loa=2027,sem')).toEqual([
      'or("vencimento_ano.is.null,vencimento_ano.in.(2027)")',
    ]);
    expect(montar('nota=70')).toEqual(['gte("nota_processo", 70)']);
    expect(montar('nome=sim')).toEqual(['not("cedente_nome_provavel", "is", null)']);
    expect(montar('nome=nao')).toEqual(['is("cedente_nome_provavel", null)']);
    expect(montar('obs=sim')).toEqual(['not("observacao", "is", null)']);
    expect(montar('alerta=sem')[0]).toMatch(/^not\("red_flags", "ov", "\{.*\}"\)$/);
    const id = '0b5a3c1e-1111-4222-8333-944455556666';
    expect(montar(`dono=${id}`)).toEqual([`eq("responsavel_id", "${id}")`]);
    expect(montar('uf=AL')).toEqual(['in("tribunal", ["TJAL","TRT19"])']);
  });

  it('origem, lote e chegou, como antes', () => {
    expect(montar('origem=planilha')).toEqual(['not("fonte_lote", "like", "diario:%")']);
    expect(montar('lote=diario:2026-12-15')).toEqual(['eq("fonte_lote", "diario:2026-12-15")']);
    expect(montar('chegou=ontem')).toEqual([
      'gte("created_at", "2026-12-15T03:00:00.000Z")',
      'lt("created_at", "2026-12-16T03:00:00.000Z")',
    ]);
  });
});

describe('operacoesDaVisao', () => {
  const ops = (
    v: Parameters<typeof operacoesDaVisao>[0],
    lote: string | null = 'diario:2026-12-15',
  ) => aplicarOps(new Gravador(), operacoesDaVisao(v, { loteNoite: lote })).chamadas;
  it('cada visão vira o recorte certo', () => {
    expect(ops('todos')).toEqual([]);
    expect(ops('distribuir')[0]).toBe('in("status", ["importado","enriquecido","em_prospeccao"])');
    expect(ops('distribuir')[1]).toMatch(/^not\("red_flags", "ov"/);
    expect(ops('conferir')[1]).toMatch(/^overlaps\("red_flags"/);
    expect(ops('distribuidos')).toEqual(['eq("status", "lead_criado")']);
    expect(ops('noite')).toEqual(['eq("fonte_lote", "diario:2026-12-15")']);
    expect(ops('noite', null)).toEqual(['is("id", null)']);
    expect(ops('fila')).toEqual(['in("status", ["importado","enriquecido","em_prospeccao"])']);
  });
});

describe('UF e paginação', () => {
  it('UF pelo tribunal; TRF fica de fora', () => {
    expect(ufsDoTribunal('TJAL')).toEqual(['AL']);
    expect(ufsDoTribunal('TJDFT')).toEqual(['DF']);
    expect(ufsDoTribunal('TRT6')).toEqual(['PE']);
    expect(ufsDoTribunal('TRT8')).toEqual(['PA', 'AP']);
    expect(ufsDoTribunal('TRF5')).toEqual([]);
    expect(
      contarPorUf([
        { nome: 'TJAL', qtd: 3 },
        { nome: 'TRT19', qtd: 2 },
        { nome: 'TRF5', qtd: 9 },
      ]),
    ).toEqual([{ nome: 'AL', qtd: 5 }]);
  });
  it('página e tamanho', () => {
    expect(resolverPaginacao(undefined, undefined)).toEqual({ pagina: 1, porPagina: 50 });
    expect(resolverPaginacao('3', '100')).toEqual({ pagina: 3, porPagina: 100 });
    expect(resolverPaginacao('-2', '75')).toEqual({ pagina: 1, porPagina: 50 });
  });
});
