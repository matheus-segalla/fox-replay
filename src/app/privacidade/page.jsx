import React from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import {
  RAZAO_SOCIAL,
  CNPJ,
  ENDERECO,
  EMAIL_DPO,
  DATA_ATUALIZACAO,
  montarUrlEmailDpo,
} from '@/lib/legalInfo';
import { montarUrlWhatsAppSuporte } from '@/lib/auth';

export const metadata = {
  title: 'Política de Privacidade (LGPD) | FOX REPLAY',
  description:
    'Política de Privacidade da FOX REPLAY em conformidade com a LGPD (Lei 13.709/2018): tratamento de imagens esportivas, prazos de retenção, segurança e canal de exclusão de vídeos.',
  alternates: {
    canonical: '/privacidade',
  },
};

export default function PoliticaPrivacidadePage() {
  const urlWhatsAppExclusao = montarUrlWhatsAppSuporte(
    'Olá, solicito a exclusão de um replay ou exercício de direitos do titular conforme a LGPD.\n\nID ou Link do Replay: [cole aqui]\nNome do solicitante: '
  );
  const urlEmailDpo = montarUrlEmailDpo({
    assunto: 'Solicitação LGPD — Exclusão de Vídeo / Direitos do Titular',
    corpo:
      'Olá Encarregado de Dados (DPO) da FOX REPLAY,\n\nSolicito a exclusão imediata de vídeo / exercício de direitos previstos no Art. 18 da LGPD.\n\nID (UUID) ou Link do Replay:\nNome completo:\nDescrição da solicitação:\n',
  });

  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#C4CCD8] font-sans flex flex-col">
      {/* HEADER */}
      <header className="w-full border-b border-[#2D3139] bg-[#18191C]/95 sticky top-0 z-20 backdrop-blur-xs">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#C4CCD8] hover:text-[#ECF0F5] bg-[#22242A] border border-[#2D3139] px-3 py-2 rounded-xl transition-colors"
          >
            <svg
              className="w-3.5 h-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>Voltar ao Início</span>
          </Link>

          <Link href="/" className="flex items-center select-none">
            <BrandLogo variant="wordmark" className="h-7 w-auto" />
          </Link>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 sm:p-10 shadow-[0_12px_40px_-24px_rgba(0,0,0,0.8)] space-y-8">
          <header className="space-y-3 border-b border-[#2D3139] pb-6">
            <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-widest text-[#C4CCD8] bg-[#22242A] border border-[#2D3139] px-3 py-1 rounded-full">
              Conformidade LGPD • Lei nº 13.709/2018
            </span>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[#ECF0F5] uppercase">
              Política de Privacidade
            </h1>
            <p className="text-xs sm:text-sm text-[#9FA8B6] leading-relaxed">
              Última atualização: <strong className="text-[#ECF0F5]">{DATA_ATUALIZACAO}</strong>.
              Esta política explica de forma transparente como a <strong className="text-[#ECF0F5]">FOX REPLAY</strong> trata
              imagens esportivas, dados cadastrais opcionais e registros técnicos em conformidade
              com a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 — LGPD).
            </p>
          </header>

          {/* 1. PAPÉIS DE TRATAMENTO */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#ECF0F5] uppercase tracking-tight">
              1. Papéis no Tratamento de Dados
            </h2>
            <p className="text-sm text-[#C4CCD8] leading-relaxed">
              No ecossistema de replays esportivos:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#C4CCD8] leading-relaxed">
              <li>
                <strong className="text-[#ECF0F5]">Arena Parceira:</strong> é responsável pelo ambiente físico da quadra, pela
                instalação da sinalização informativa aos frequentadores e pela moderação local de
                suas quadras.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">FOX REPLAY ({RAZAO_SOCIAL}):</strong> atua na operação tecnológica da
                plataforma de captura sob demanda, armazenamento em nuvem, exportação de vídeos e
                gestão das contas opcionais de atletas, atendendo diretamente solicitações de
                exclusão e privacidade.
              </li>
            </ul>
          </section>

          {/* 2. CATEGORIAS DE DADOS */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#ECF0F5] uppercase tracking-tight">
              2. Quais Dados Tratamos
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#C4CCD8] leading-relaxed">
              <li>
                <strong className="text-[#ECF0F5]">Vídeos e áudios esportivos de quadra:</strong> clipes curtos de 30 segundos
                captados exclusivamente quando o botão físico da quadra é acionado, acompanhados de
                metadados mínimos (arena, quadra, data/hora e miniatura).
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Cadastro opcional de atleta:</strong> nome completo, e-mail, esporte
                principal, lista de replays favoritados e data/hora de aceite dos Termos de Uso e
                desta Política (utilizados apenas se você optar por criar conta gratuita).
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Contato comercial de arenas:</strong> nome do responsável, arena, cidade/UF,
                modalidade e WhatsApp fornecidos voluntariamente no formulário de diagnóstico.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Logs técnicos mínimos de segurança:</strong> registros operacionais de
                dispositivos (totens), prevenção a abuso e controle de taxa de requisições (rate
                limit), sem perfilamento comportamental ou venda de dados a terceiros.
              </li>
            </ul>
          </section>

          {/* 3. BASES LEGAIS E FINALIDADE */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#ECF0F5] uppercase tracking-tight">
              3. Bases Legais e Finalidade Estrita
            </h2>
            <p className="text-sm text-[#C4CCD8] leading-relaxed">
              Tratamos dados pessoais apenas para finalidades legítimas, específicas e informadas
              (Art. 7º da LGPD):
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#C4CCD8] leading-relaxed">
              <li>
                <strong className="text-[#ECF0F5]">Execução de serviço solicitado pelo usuário (Art. 7º, V):</strong> capturar,
                disponibilizar, exportar e salvar lances acionados na quadra ou favoritados na conta
                do atleta.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Consentimento (Art. 7º, I):</strong> criação da conta de atleta mediante
                aceite explícito e envio de formulário comercial de interesse por gestores de arena.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Legítimo interesse com salvaguardas (Art. 7º, IX):</strong> operação segura
                dos totens, prevenção contra fraudes, abuso de APIs e manutenção da estabilidade do
                sistema.
              </li>
            </ul>
          </section>

          {/* 4. PRAZOS DE RETENÇÃO E EXPURGO */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#ECF0F5] uppercase tracking-tight">
              4. Prazos de Retenção e Expurgo Automático
            </h2>
            <p className="text-sm text-[#C4CCD8] leading-relaxed">
              Adotamos o princípio da necessidade e minimização de dados com rotinas diárias de
              expurgo automático:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#C4CCD8] leading-relaxed">
              <li>
                <strong className="text-[#ECF0F5]">Vídeos gerais da quadra (não favoritados):</strong> mantidos por{' '}
                <strong className="text-[#ECF0F5]">5 (cinco) dias corridos</strong> e removidos automaticamente do banco de
                dados e do armazenamento em nuvem após esse prazo.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Vídeos favoritados na conta do atleta:</strong> preservados enquanto
                permanecerem salvos na conta ou até solicitação de exclusão pelo titular ou por
                terceiro retratado.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Logs técnicos de telemetria dos totens:</strong> mantidos por{' '}
                <strong className="text-[#ECF0F5]">30 (trinta) dias</strong> para diagnóstico operacional e auditoria de
                estabilidade, sendo apagados automaticamente em seguida.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Sessões temporárias de pareamento e filas de exportação:</strong> limpas
                automaticamente após 24 horas (pareamentos) e 7 dias (jobs concluídos e arquivos
                exportados temporários).
              </li>
            </ul>
          </section>

          {/* 5. FLUXO DE EXCLUSÃO DE VÍDEO (ART. 18 LGPD) */}
          <section
            id="exclusao"
            className="space-y-3.5 bg-[#0B0C0E] border border-[#2D3139] rounded-2xl p-5 sm:p-6 scroll-mt-24"
          >
            <h2 className="text-base sm:text-lg font-black text-[#ECF0F5] uppercase tracking-tight">
              5. Como Solicitar Exclusão de Vídeo ou Exercer Direitos (Art. 18 da LGPD)
            </h2>
            <p className="text-sm text-[#C4CCD8] leading-relaxed">
              Você tem direito a confirmar a existência de tratamento, acessar, corrigir ou
              solicitar a <strong className="text-[#ECF0F5]">eliminação imediata de qualquer vídeo em que apareça</strong>, bem
              como revogar consentimentos e excluir sua conta de atleta.
            </p>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm text-[#C4CCD8] leading-relaxed">
              <li>
                Localize o <strong className="text-[#ECF0F5]">link do replay</strong> ou o <strong className="text-[#ECF0F5]">UUID (identificador)</strong>{' '}
                exibido na tela da jogada (botão <em>&ldquo;Privacidade: Solicitar remoção deste
                vídeo&rdquo;</em>).
              </li>
              <li>
                Envie sua solicitação por um dos canais oficiais abaixo informando o UUID ou link do
                clipe.
              </li>
              <li>
                Nossa equipe validará o pedido e removerá definitivamente o registro e os arquivos
                de mídia (vídeo original, exportações e miniatura) com prioridade.
              </li>
            </ol>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <a
                href={urlWhatsAppExclusao}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#EF4444] hover:bg-[#EF4444]/90 text-white text-xs font-bold uppercase tracking-wider transition-colors min-h-[44px] shadow-xs"
              >
                <span>Solicitar Exclusão via WhatsApp</span>
              </a>
              <a
                href={urlEmailDpo}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#22242A] hover:bg-[#2D3139] text-[#ECF0F5] border border-[#2D3139] text-xs font-bold uppercase tracking-wider transition-colors min-h-[44px]"
              >
                <span>Enviar E-mail ao DPO ({EMAIL_DPO})</span>
              </a>
            </div>
          </section>

          {/* 6. SUBOPERADORES E SEGURANÇA */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#ECF0F5] uppercase tracking-tight">
              6. Suboperadores Essenciais e Medidas de Segurança
            </h2>
            <p className="text-sm text-[#C4CCD8] leading-relaxed">
              Para viabilizar o armazenamento e a entrega rápida dos vídeos com segurança, a FOX
              REPLAY utiliza provedores de infraestrutura de classe mundial como suboperadores:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#C4CCD8] leading-relaxed">
              <li>
                <strong className="text-[#ECF0F5]">Supabase:</strong> autenticação de contas e banco de dados PostgreSQL com
                políticas de segurança por linha (RLS).
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Cloudflare R2:</strong> armazenamento em nuvem de arquivos de vídeo e
                miniaturas em bucket privado.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Vercel:</strong> hospedagem da aplicação web e das rotas de API.
              </li>
              <li>
                <strong className="text-[#ECF0F5]">Upstash Redis:</strong> proteção contra abuso (rate limiting) e cache de
                metadados públicos de arenas.
              </li>
            </ul>
            <p className="text-sm text-[#C4CCD8] leading-relaxed">
              Entre as medidas técnicas adotadas estão: criptografia em trânsito via{' '}
              <strong className="text-[#ECF0F5]">TLS/HTTPS</strong>, armazenamento de mídia em <strong className="text-[#ECF0F5]">bucket privado</strong>{' '}
              com acesso por <strong className="text-[#ECF0F5]">URLs pré-assinadas temporárias</strong>, credenciais de totens
              armazenadas apenas em hash criptográfico (SHA-256) e controles de taxa de acesso em
              todas as rotas sensíveis.
            </p>
          </section>

          {/* 7. ENCARREGADO (DPO) E IDENTIFICAÇÃO */}
          <section className="space-y-3 bg-[#0B0C0E] border border-[#2D3139] rounded-2xl p-5">
            <h2 className="text-base font-black text-[#ECF0F5] uppercase tracking-tight">
              7. Identificação e Canal do Encarregado de Dados (DPO)
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm text-[#C4CCD8]">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#8A93A2]">
                  Controlador / Operador Tecnológico
                </dt>
                <dd className="font-semibold text-[#ECF0F5]">{RAZAO_SOCIAL}</dd>
              </div>
              {CNPJ && (
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-[#8A93A2]">
                    CNPJ
                  </dt>
                  <dd className="font-semibold text-[#ECF0F5]">{CNPJ}</dd>
                </div>
              )}
              {ENDERECO && (
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-[#8A93A2]">
                    Endereço
                  </dt>
                  <dd className="font-semibold text-[#ECF0F5]">{ENDERECO}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#8A93A2]">
                  Canal do Encarregado (DPO)
                </dt>
                <dd className="font-semibold text-[#ECF0F5]">
                  <a href={urlEmailDpo} className="text-[#F8A902] hover:underline">
                    {EMAIL_DPO}
                  </a>
                </dd>
              </div>
            </dl>
          </section>

          {/* RODAPÉ DO ARTIGO */}
          <div className="pt-4 border-t border-[#2D3139] flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-[#9FA8B6]">
            <Link href="/termos" className="text-[#F8A902] hover:underline">
              ← Ler Termos de Uso
            </Link>
            <Link href="/" className="hover:text-[#ECF0F5] transition-colors">
              Voltar para a página inicial
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
