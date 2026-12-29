import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TIPOS_DE_CERTIDAO } from '@/lib/documentos/blocos';
import { createClient } from '@/lib/supabase/server';
import type { Esfera } from '@/lib/tribunais';
import { FormularioCorrecao } from './formulario-correcao';
import { lerParaCorrigir } from './ler';
import { ETAPAS_QUE_CORRIGEM } from './regras';

/** "Corrigir dados": quem pode e quando é conferido de novo ao salvar. */
export default async function CorrigirDadosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug, permissoes)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string; permissoes: Record<string, unknown> | null } | null }>();
  if (!['admin', 'gestao'].includes(usuario?.perfil?.slug ?? '')) redirect(`/operacoes/${id}`);

  const op = await lerParaCorrigir(supabase, id);
  if (!op) notFound();
  if (!ETAPAS_QUE_CORRIGEM.includes(op.etapa_atual)) redirect(`/operacoes/${id}`);

  const [{ data: entes }, { count: arquivos }, { count: consultas }] = await Promise.all([
    supabase
      .from('entes_devedores')
      .select('id, nome, esfera, uf, situacao')
      // O ente gravado continua na lista mesmo que tenha sido desligado.
      .or(op.ente_devedor_id ? `ativo.eq.true,id.eq.${op.ente_devedor_id}` : 'ativo.eq.true')
      .order('esfera')
      .order('nome')
      .returns<
        { id: string; nome: string; esfera: Esfera; uf: string | null; situacao: string }[]
      >(),
    supabase
      .from('documentos')
      .select('id', { count: 'exact', head: true })
      .eq('operacao_id', id)
      .in('tipo', TIPOS_DE_CERTIDAO),
    supabase
      .from('certidao_consultas')
      .select('id', { count: 'exact', head: true })
      .eq('operacao_id', id),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Corrigir dados</h1>
        <Link href={`/operacoes/${id}`} className={cn(buttonVariants({ variant: 'outline' }))}>
          <ArrowLeft className="size-4" />
          Cancelar
        </Link>
      </div>
      <FormularioCorrecao
        operacaoId={id}
        operacao={op}
        entes={entes ?? []}
        podeMunicipal={
          op.esfera === 'municipal' ||
          Boolean(usuario?.perfil?.permissoes?.['pode_esfera_municipal'])
        }
        temCertidoes={Boolean(arquivos || consultas)}
      />
    </div>
  );
}
