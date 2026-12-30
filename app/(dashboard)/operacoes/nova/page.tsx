import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { NovaOperacaoForm, type LeadInicial } from './nova-operacao-form';
import { iaConfigurada } from '@/lib/ia/client';
import {
  dadosDoBanco,
  escolherProcesso,
  type ProcessoDoBanco,
} from '@/lib/operacoes/dados-do-banco';
import { dadosDaBuscaDoCredor } from '@/lib/contato/dados-do-credor';
import type { Esfera } from '@/lib/tribunais';
import type { DadosColetados } from '@/lib/whatsapp/robo/schema';

type Search = { lead_id?: string };

const COLUNAS_PROCESSO =
  'numero_processo, tribunal, esfera, ente_devedor_nome, natureza_credito, tipo_requisicao, valor_face, autuacao_data, vencimento_ano, cedente_cpf_provavel';

/**
 * O processo do Banco ligado a um credor do comercial (estagiário).
 *
 * A RLS de `prospeccao_precatorios` não deixa o comercial ler o Banco, então
 * o processo embutido no lead volta vazio para ele. Aqui ele lê só as colunas
 * acima, só do processo ligado a este credor, e só depois de o próprio lead
 * passar pela RLS (o comercial só enxerga os credores dele). Sem a chave do
 * servidor, segue sem o processo: o formulário usa o que o CRM tem.
 */
async function processosDoCredor(leadId: string): Promise<ProcessoDoBanco[]> {
  try {
    const { data } = await createServiceClient()
      .from('prospeccao_precatorios')
      .select(COLUNAS_PROCESSO)
      .eq('lead_id', leadId)
      .returns<ProcessoDoBanco[]>();
    return data ?? [];
  } catch {
    return [];
  }
}

/**
 * O estado civil que o credor contou na conversa, para não perguntar de novo.
 * A RLS já limita às conversas que a pessoa pode ver.
 */
async function estadoCivilDaConversa(
  supabase: Awaited<ReturnType<typeof createClient>>,
  leadId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('whatsapp_conversas')
    .select('dados_coletados')
    .eq('lead_id', leadId)
    .order('updated_at', { ascending: false })
    .returns<{ dados_coletados: DadosColetados | null }[]>();
  return data?.find((c) => c.dados_coletados?.estado_civil)?.dados_coletados?.estado_civil ?? null;
}

export default async function NovaOperacaoPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const { lead_id } = await searchParams;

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

  // O banco não deixa o jurídico criar operação; a tela abria e falhava no fim.
  if (usuario?.perfil?.slug === 'juridico') redirect('/operacoes');

  const podeMunicipal = Boolean(usuario?.perfil?.permissoes?.['pode_esfera_municipal']);

  const { data: entes } = await supabase
    .from('entes_devedores')
    .select('id, nome, esfera, uf, situacao')
    .eq('ativo', true)
    .order('esfera')
    .order('nome')
    .returns<{ id: string; nome: string; esfera: Esfera; uf: string | null; situacao: string }[]>();

  // Se veio de um lead ("Virar operação" no CRM), pré-preenche o cedente e
  // tudo que o Banco já tem do processo (achado 9 do teste de 22/12).
  let leadInicial: LeadInicial | null = null;
  if (lead_id) {
    const { data: lead } = await supabase
      .from('leads')
      .select(
        `id, nome, cpf_cnpj, status, operacao_id, numero_processo, valor_processo, ente_devedor,
         processo:prospeccao_precatorios(${COLUNAS_PROCESSO})`,
      )
      .eq('id', lead_id)
      .single<{
        id: string;
        nome: string;
        cpf_cnpj: string | null;
        status: string;
        operacao_id: string | null;
        numero_processo: string | null;
        valor_processo: number | string | null;
        ente_devedor: string | null;
        processo: ProcessoDoBanco[] | null;
      }>();

    // Só permite se lead existe e ainda não virou operação
    if (lead && !lead.operacao_id && lead.status !== 'ganho') {
      let processos = lead.processo ?? [];
      if (!processos.length && usuario?.perfil?.slug === 'comercial') {
        processos = await processosDoCredor(lead.id);
      }
      const banco = dadosDoBanco({
        lead,
        processo: escolherProcesso(processos, lead.numero_processo),
        entes: entes ?? [],
        podeMunicipal,
      });
      const cpfDoCrm = (lead.cpf_cnpj ?? '').length === 11 ? (lead.cpf_cnpj ?? '') : '';
      const cpf = (banco.passo1.cedente_cpf ?? cpfDoCrm).replace(/\D/g, '');
      // O parceiro externo segue com a ficha de sempre.
      const [estadoCivil, busca] =
        usuario?.perfil?.slug === 'broker'
          ? [null, null]
          : await Promise.all([
              estadoCivilDaConversa(supabase, lead.id),
              dadosDaBuscaDoCredor(lead.id, { nome: lead.nome, cpf }),
            ]);
      leadInicial = {
        id: lead.id,
        nome: lead.nome,
        cpf,
        estadoCivil,
        nascimento: busca?.nascimento ?? null,
        ...banco,
      };
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Nova operação</h1>
          {/* Os 3 passos já aparecem logo abaixo; a frase só fica quando veio do CRM. */}
          {leadInicial && (
            <p className="mt-1 text-base text-neutral-700">
              {leadInicial.veioDoBanco
                ? `Dados de “${leadInicial.nome}” vindos do Banco: confira e complete.`
                : `Dados de “${leadInicial.nome}”, vindos do CRM.`}
            </p>
          )}
        </div>
        <Link
          href={leadInicial ? '/crm' : '/operacoes'}
          className={buttonVariants({ variant: 'outline' })}
        >
          <ArrowLeft className="size-4" />
          Cancelar
        </Link>
      </div>

      <NovaOperacaoForm
        entesDevedores={entes ?? []}
        podeMunicipal={podeMunicipal}
        leadInicial={leadInicial}
        iaConfigurada={iaConfigurada()}
        conferirCpf={usuario?.perfil?.slug !== 'broker'}
      />
    </div>
  );
}
