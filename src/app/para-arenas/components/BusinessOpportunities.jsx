import React from 'react';
import BrandLogo from '@/components/BrandLogo';
import EditorialImage from './EditorialImage';

export default function BusinessOpportunities() {
    return (
        <section id="oportunidades" className="scroll-mt-24 space-y-10">
            <div className="text-center space-y-3 max-w-2xl mx-auto">
                <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[#F8A902] bg-[#18191C] px-3.5 py-1 rounded-full border border-[#2D3139]">
                    Parcerias Comerciais
                </span>
                <h2 className="text-2xl sm:text-4xl font-black text-[#ECF0F5] uppercase tracking-tight leading-tight">
                    Suas jogadas também podem{' '}
                    <span className="text-[#F8A902]">abrir portas para novas parcerias.</span>
                </h2>
                <p className="text-xs sm:text-sm text-[#9FA8B6] leading-relaxed">
                    O FOX Replay permite explorar possibilidades de exposição de marcas parceiras dentro da experiência de replay.
                </p>
            </div>

            <div className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 sm:p-10 shadow-[0_14px_40px_-20px_rgba(0,0,0,0.8)]">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    {/* ESQUERDA: DUAS APLICAÇÕES */}
                    <div className="lg:col-span-7 space-y-5">
                        <div className="space-y-2">
                            <span className="text-[10px] font-mono font-bold uppercase text-[#F8A902] tracking-wider">
                                Oportunidade para sua Arena
                            </span>
                            <h3 className="text-xl sm:text-2xl font-black text-[#ECF0F5] uppercase tracking-tight">
                                Visibilidade para patrocinadores e apoiadores locais
                            </h3>
                            <p className="text-xs sm:text-sm text-[#C4CCD8] leading-relaxed">
                                Clínicas, lojas esportivas, restaurantes ou apoiadores de torneios podem ganhar visibilidade no momento em que o atleta assiste, baixa e compartilha seus lances. Trata-se de um recurso de exposição comercial configurável no painel da arena.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                            <div className="p-4 sm:p-5 rounded-2xl bg-[#0B0C0E] border border-[#2D3139] space-y-1.5">
                                <span className="text-[11px] font-mono font-black text-[#F8A902] uppercase block">
                                    01 — MARCA NO VÍDEO
                                </span>
                                <p className="text-xs text-[#9FA8B6] leading-relaxed">
                                    Na exportação do vídeo em 9:16, a arena pode exibir sua própria logo e até 4 marcas parceiras configuradas no painel.
                                </p>
                            </div>
                            <div className="p-4 sm:p-5 rounded-2xl bg-[#0B0C0E] border border-[#2D3139] space-y-1.5">
                                <span className="text-[11px] font-mono font-black text-[#F8A902] uppercase block">
                                    02 — PÁGINA DE DOWNLOAD
                                </span>
                                <p className="text-xs text-[#9FA8B6] leading-relaxed">
                                    Espaço dedicado para divulgação de parceiros diretamente na tela em que o atleta acessa e baixa o replay pelo QR Code.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* DIREITA: MOCKUP DE SMARTPHONE ILUSTRATIVO */}
                    <div className="lg:col-span-5 flex justify-center">
                        <div className="w-full max-w-[290px] rounded-[28px] bg-[#0B0C0E] p-3 text-[#ECF0F5] shadow-xl border border-[#2D3139]">
                            {/* Barra topo smartphone */}
                            <div className="flex items-center justify-between px-2 pb-2.5 text-[10px]">
                                <BrandLogo variant="wordmark" className="h-3.5 w-auto" />
                                <span className="px-2 py-0.5 rounded-full bg-[#22242A] border border-[#2D3139] text-[9px] font-semibold text-[#C4CCD8]">
                                    Sua Arena
                                </span>
                            </div>

                            {/* Vídeo esportivo com marca ilustrativa */}
                            <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#18191C]">
                                <EditorialImage
                                    src="/images/para-arenas/esporte-beach-tennis.jpg"
                                    alt="Exemplo ilustrativo de vídeo com marca parceira"
                                    sizes="280px"
                                    className="object-cover"
                                />
                                <div className="absolute top-2.5 right-2.5 px-2 py-1 rounded-md bg-[#18191C]/95 border border-[#2D3139] text-[#ECF0F5] text-[8px] font-black uppercase tracking-wider shadow-xs">
                                    Logo Arena
                                </div>
                                <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                                    <span className="w-9 h-9 rounded-full bg-[#F8A902] text-[#0B0C0E] flex items-center justify-center">
                                        <svg className="w-4 h-4 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                                            <path d="M8 5v14l11-7z" />
                                        </svg>
                                    </span>
                                </div>
                            </div>

                            {/* Barra inferior ilustrativa de patrocinadores */}
                            <div className="mt-2.5 p-2.5 rounded-xl bg-[#18191C] border border-[#2D3139] space-y-2">
                                <span className="text-[9px] font-mono uppercase tracking-wider text-[#9FA8B6] block text-center">
                                    Parceiros Oficiais da Quadra
                                </span>
                                <div className="grid grid-cols-2 gap-1.5 text-[9px] font-bold text-center">
                                    <span className="py-1.5 rounded-lg bg-[#22242A] border border-[#2D3139] text-[#ECF0F5]">Patrocinador 01</span>
                                    <span className="py-1.5 rounded-lg bg-[#22242A] border border-[#2D3139] text-[#ECF0F5]">Patrocinador 02</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
