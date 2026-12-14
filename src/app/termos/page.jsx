import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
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
  title: 'Termos de Uso | FOX REPLAY',
  description:
    'Termos de Uso da plataforma FOX REPLAY para captação sob demanda de replays esportivos em quadras, direito de imagem, retenção de vídeos e transparência publicitária.',
  alternates: {
    canonical: '/termos',
  },
};

export default function TermosDeUsoPage() {
  const urlWhatsAppAtendimento = montarUrlWhatsAppSuporte(
    'Olá equipe FOX Replay! Tenho uma dúvida sobre os Termos de Uso ou solicitação referente a um vídeo.'
  );
  const urlEmailDpo = montarUrlEmailDpo({
    assunto: 'FOX REPLAY — Termos de Uso / Solicitação de Privacidade',
    corpo:
      'Olá equipe FOX REPLAY,\n\nEscrevo sobre os Termos de Uso / solicitação relacionada a um replay.\n\nID ou link do vídeo (se aplicável):\nDescrição da solicitação:\n',
  });

  return (
    <div className="min-h-dvh bg-[#FCFBF9] text-[#111111] font-sans flex flex-col">
      {/* HEADER */}
      <header className="w-full border-b border-[#EAE8E5] bg-white/95 sticky top-0 z-20 backdrop-blur-xs">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#68666B] hover:text-[#111111] bg-[#FCFBF9] border border-[#EAE8E5] px-3 py-2 rounded-xl transition-colors"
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

          <Link href="/" className="flex items-center gap-2 select-none">
            <Image
              src="/logo-fox.jpeg"
              alt="Logo FOX Replay"
              width={26}
              height={26}
              className="h-6.5 w-6.5 object-cover rounded-lg border border-[#EAE8E5]"
            />
            <span className="text-xs sm:text-sm font-black tracking-[0.14em] uppercase text-[#111111]">
              FOX <span className="text-[#FF9900]">REPLAY</span>
            </span>
          </Link>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-white border border-[#EAE8E5] rounded-3xl p-6 sm:p-10 shadow-[0_12px_40px_-24px_rgba(17,17,17,0.12)] space-y-8">
          <header className="space-y-3 border-b border-[#EAE8E5] pb-6">
            <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-widest text-[#111111] bg-[#F7EBD7] border border-[#EAE8E5] px-3 py-1 rounded-full">
              Documento Legal • CDC &amp; Direito de Imagem
            </span>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[#111111] uppercase">
              Termos de Uso
            </h1>
            <p className="text-xs sm:text-sm text-[#68666B] leading-relaxed">
              Última atualização: <strong className="text-[#111111]">{DATA_ATUALIZACAO}</strong>. Ao
              utilizar as quadras equipadas com o sistema FOX REPLAY, acessar o portal de replays ou
              criar uma conta gratuita de atleta, você concorda com as regras abaixo.
            </p>
          </header>

          {/* 1. NATUREZA DO SERVIÇO */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#111111] uppercase tracking-tight">
              1. Natureza do Serviço (Gravação Sob Demanda)
            </h2>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              A plataforma <strong>FOX REPLAY</strong> oferece tecnologia de captura instantânea de
              lances esportivos em arenas parceiras (como Beach Tennis, Futevôlei, Vôlei de Areia,
              Padel e Tênis). O equipamento instalado na quadra mantém um buffer local temporário e
              salva na nuvem exclusivamente os <strong>últimos 30 segundos</strong> da partida
              quando um praticante aciona voluntariamente o <strong>botão físico na quadra</strong>.
            </p>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              O serviço não tem finalidade de vigilância patrimonial ou monitoramento contínuo de
              segurança; trata-se de ferramenta recreativa e esportiva sob demanda para registro de
              jogadas.
            </p>
          </section>

          {/* 2. DIREITO DE IMAGEM */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#111111] uppercase tracking-tight">
              2. Direito de Imagem em Ambientes Esportivos
            </h2>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              As arenas parceiras comprometem-se a manter <strong>sinalização visível</strong> nas
              quadras equipadas (incluindo placas, totens e QR Codes informativos) indicando a
              existência do sistema de replay esportivo sob demanda.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#4A484D] leading-relaxed">
              <li>
                <strong>Uso permitido:</strong> o atleta pode assistir, salvar no perfil e baixar os
                clipes para uso pessoal, esportivo e compartilhamento em redes sociais, respeitando
                a honra e a imagem dos demais participantes da partida.
              </li>
              <li>
                <strong>Uso proibido:</strong> é estritamente vedado utilizar os vídeos para fins
                difamatórios, constrangedores, ilícitos, discriminatórios ou para exploração
                comercial/publicitária de terceiros sem autorização expressa dos retratados.
              </li>
              <li>
                <strong>Remoção a pedido:</strong> qualquer pessoa que apareça em um lance e não
                deseje manter sua imagem disponível pode solicitar a exclusão imediata pelos canais
                descritos na seção 6 e em nossa{' '}
                <Link href="/privacidade" className="text-[#D97706] hover:underline font-semibold">
                  Política de Privacidade
                </Link>
                .
              </li>
            </ul>
          </section>

          {/* 3. RETENÇÃO E CONTA DO ATLETA */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#111111] uppercase tracking-tight">
              3. Retenção de Vídeos e Conta Gratuita de Atleta
            </h2>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              Os lances gerais capturados nas quadras ficam disponíveis na nuvem pelo prazo mínimo
              de <strong>5 (cinco) dias corridos</strong>, sendo excluídos automaticamente após esse
              período por nossa rotina diária de expurgo.
            </p>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              Caso deseje preservar um lance específico por prazo superior, o atleta pode criar uma{' '}
              <strong>conta gratuita</strong> e marcar o vídeo como favorito em seu perfil. Vídeos
              salvos na conta do atleta permanecem preservados enquanto a conta estiver ativa ou até
              que haja solicitação de exclusão pelo próprio titular ou por terceiro retratado.
            </p>
          </section>

          {/* 4. TRANSPARÊNCIA PUBLICITÁRIA */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#111111] uppercase tracking-tight">
              4. Transparência de Patrocinadores (Art. 36 do CDC)
            </h2>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              Em conformidade com o <strong>Art. 36 do Código de Defesa do Consumidor</strong> (Lei
              nº 8.078/1990), informamos de maneira clara e ostensiva que os vídeos exportados pelo
              sistema FOX REPLAY podem exibir a marca da plataforma, a identidade visual da Arena
              Parceira e as logomarcas de <strong>patrocinadores locais apoiadores da arena</strong>
              , que viabilizam a operação gratuita dos replays para os atletas.
            </p>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              A inclusão e a veracidade das marcas patrocinadoras exibidas em cada arena são de
              responsabilidade do respectivo estabelecimento parceiro.
            </p>
          </section>

          {/* 5. DISPONIBILIDADE E RESPONSABILIDADES */}
          <section className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-black text-[#111111] uppercase tracking-tight">
              5. Disponibilidade, Conduta e Limitações Técnicas
            </h2>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              A FOX REPLAY emprega boas práticas de engenharia para manter o sistema disponível,
              mas a captura e o envio dos clipes dependem de energia elétrica, rede local, câmeras
              da arena e conectividade à internet. Eventuais oscilações técnicas ou manutenções
              programadas podem atrasar ou impedir temporariamente a disponibilização de um lance.
            </p>
            <p className="text-sm text-[#4A484D] leading-relaxed">
              É proibido tentar contornar controles de acesso, realizar scraping automatizado,
              sobrecarregar APIs ou redistribuir credenciais de gestores e dispositivos.
            </p>
          </section>

          {/* 6. IDENTIFICAÇÃO DO FORNECEDOR E CONTATO */}
          <section className="space-y-3 bg-[#FCFBF9] border border-[#EAE8E5] rounded-2xl p-5">
            <h2 className="text-base font-black text-[#111111] uppercase tracking-tight">
              6. Identificação do Fornecedor e Canais de Atendimento
            </h2>
            <p className="text-xs sm:text-sm text-[#4A484D] leading-relaxed">
              Em atendimento ao Decreto nº 7.962/2013 (Comércio Eletrônico / CDC), disponibilizamos
              os dados de identificação e canais diretos de suporte e remoção de conteúdo:
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm text-[#4A484D]">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#68666B]">
                  Fornecedor / Razão Social
                </dt>
                <dd className="font-semibold text-[#111111]">{RAZAO_SOCIAL}</dd>
              </div>
              {CNPJ && (
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-[#68666B]">
                    CNPJ
                  </dt>
                  <dd className="font-semibold text-[#111111]">{CNPJ}</dd>
                </div>
              )}
              {ENDERECO && (
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-[#68666B]">
                    Endereço
                  </dt>
                  <dd className="font-semibold text-[#111111]">{ENDERECO}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#68666B]">
                  E-mail de Atendimento &amp; Privacidade (DPO)
                </dt>
                <dd className="font-semibold text-[#111111]">{EMAIL_DPO}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <a
                href={urlWhatsAppAtendimento}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#111111] hover:bg-zinc-800 text-white text-xs font-bold uppercase tracking-wider transition-colors min-h-[44px]"
              >
                <span>Atendimento via WhatsApp</span>
              </a>
              <a
                href={urlEmailDpo}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F7EBD7]/60 text-[#111111] border border-[#EAE8E5] text-xs font-bold uppercase tracking-wider transition-colors min-h-[44px]"
              >
                <span>Enviar E-mail ({EMAIL_DPO})</span>
              </a>
            </div>
          </section>

          {/* RODAPÉ DO ARTIGO */}
          <div className="pt-4 border-t border-[#EAE8E5] flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-[#68666B]">
            <Link href="/privacidade" className="text-[#D97706] hover:underline">
              Ler Política de Privacidade (LGPD) →
            </Link>
            <Link href="/" className="hover:text-[#111111] transition-colors">
              Voltar para a página inicial
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
