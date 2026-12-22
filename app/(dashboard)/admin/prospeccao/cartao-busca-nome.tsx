'use client';

import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';

/**
 * Busca por nome, uma das fontes da página Trazer processos.
 *
 * O caso de uso é "alguém mandou um nome por WhatsApp, isso vira precatório?".
 * Como botão pequeno no canto do título ela passava despercebida; aqui o
 * campo já está pronto para digitar. É um <form> GET comum: leva para a página
 * de busca com ?nome=, e ela começa a pesquisar sozinha.
 */
export function CartaoBuscaNome() {
  return (
    <Card className="border-neutral-300">
      <CardContent className="space-y-4 pt-5">
        <div className="flex items-center gap-2">
          <Search className="size-4 text-neutral-700" />
          <span className="text-base font-semibold text-neutral-900">
            Recebeu um nome por WhatsApp?
          </span>
        </div>

        <form action="/admin/prospeccao/buscar-por-nome" method="get" className="flex gap-2">
          <Input
            name="nome"
            required
            minLength={3}
            placeholder="Ex.: Maria ou Silva"
            aria-label="Nome da pessoa"
            className="max-w-md"
          />
          <Button type="submit">
            <Search className="size-4" />
            Buscar
          </Button>
        </form>
        <p className="text-sm text-neutral-700">Digite só um nome ou um sobrenome, sem abreviar.</p>
        {/* Antes era um "?" que só abria passando o mouse: agora abre no clique. */}
        <ComoFunciona topicos={TOPICOS_BUSCA_NOME} />
      </CardContent>
    </Card>
  );
}

const TOPICOS_BUSCA_NOME: TopicoAjuda[] = [
  {
    titulo: 'Onde procura',
    texto:
      'No Diário da Justiça do TRT19, TJAL e TRF5, só pelo nome, sem precisar do número do processo. Leva até um minuto.',
  },
  {
    titulo: 'O que aparece',
    texto:
      'Primeiro os processos contra governo (União, Estado, INSS…), que são os únicos que podem virar precatório. Os contra empresa ou pessoa ficam escondidos.',
  },
  {
    titulo: 'Sem abreviar',
    texto: 'O Diário casa o nome letra por letra: abreviação não acha nada.',
  },
];
