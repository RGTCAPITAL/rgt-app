import { expect, it } from 'vitest';
import { checklists } from './completos';

const OP = { tipo: 'precatorio', cedente_estado_civil: null, cedente_data_nascimento: null };

it('diz quais certidões obrigatórias ainda estão sem arquivo', () => {
  const vazio = checklists(OP, new Set());
  expect(vazio.certidoesSemArquivo).toContain('serasa');
  expect(vazio.certidoesSemArquivo).toHaveLength(vazio.certidoesFaltando);

  const quase = checklists(OP, new Set(vazio.certidoesSemArquivo.filter((t) => t !== 'serasa')));
  expect(quase.certidoesSemArquivo).toEqual(['serasa']);
  expect(quase.certidoesCompletas).toBe(false);
});
