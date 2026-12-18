'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import ImageUploadField from '@/components/ImageUploadField';
import { validarUrlHttp } from '@/lib/auth';
import { isOptimizableImageUrl } from '@/lib/validators';

const DEFAULT_FOX_VIDEO_LOGO = '/images/logo-fox-escudo.png?v=2026-shield-v3';

export default function ArenaSponsorsCard({
  arena,
  logoArenaInput,
  setLogoArenaInput,
  logoVideoArenaInput,
  setLogoVideoArenaInput,
  patrocinadoresInput,
  onAtualizarSlot,
  onSalvar,
  salvando,
}) {
  const [foxLogoUrl, setFoxLogoUrl] = useState(DEFAULT_FOX_VIDEO_LOGO);
  const logoVideoPreviewUrl =
    logoVideoArenaInput && validarUrlHttp(logoVideoArenaInput)
      ? logoVideoArenaInput
      : logoArenaInput && validarUrlHttp(logoArenaInput)
      ? logoArenaInput
      : '';

  useEffect(() => {
    let ativo = true;
    fetch('/api/platform/branding')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (ativo && data?.videoLogoUrl) {
          setFoxLogoUrl(data.videoLogoUrl);
        }
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, []);
  return (
    <div className="glass-card-light rounded-2xl p-6 shadow-sm space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
        <div>
          <span className="text-[10px] font-black text-amber-700 bg-amber-500/10 px-3 py-1 rounded-full uppercase tracking-widest inline-block">
            Monetização &amp; Publicidade &bull; 4 Posições
          </span>
          <h2 className="text-lg font-black text-zinc-900 uppercase tracking-tight mt-1">
            Patrocinadores no Vídeo e Logo da Arena
          </h2>
          <p className="text-zinc-500 text-xs mt-0.5">
            Envie as imagens direto do seu celular ou computador — elas são gravadas automaticamente em 100% dos downloads dos atletas.
          </p>
        </div>

        <button
          type="button"
          onClick={onSalvar}
          disabled={salvando}
          className="self-start md:self-auto text-xs bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black px-6 py-3 rounded-xl transition-all uppercase tracking-wider shadow-md active:scale-95 flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
        >
          {salvando ? 'Salvando...' : 'Salvar Marcas do Vídeo ✓'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-5">
          <div className="space-y-3">
            <div className="p-4 bg-zinc-50 border border-zinc-200/80 rounded-xl">
              <ImageUploadField
                arenaId={arena?.id}
                prefixo="logo-arena"
                value={logoArenaInput}
                onChange={setLogoArenaInput}
                label="Logo Oficial da Arena (Portal e Cabeçalho)"
                hint="Exibida na página da arena e no topo das jogadas"
              />
            </div>

            <div className="p-4 bg-zinc-50 border border-amber-200/80 rounded-xl space-y-2">
              <ImageUploadField
                arenaId={arena?.id}
                prefixo="logo-video-arena"
                value={logoVideoArenaInput}
                onChange={setLogoVideoArenaInput}
                label="Logo da Arena para o Vídeo (Sem Fundo — Topo Direito)"
                hint="PNG transparente (sem fundo) recomendado"
              />
              {!logoVideoArenaInput && logoArenaInput && (
                <p className="text-[11px] text-amber-700 font-medium">
                  Enquanto estiver em branco, o vídeo usará a Logo Oficial como padrão.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <span className="text-xs font-black text-zinc-800 uppercase tracking-wide block">
              Grade dos 4 Patrocinadores (Rodapé do Vídeo)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {patrocinadoresInput.map((pat, idx) => (
                <div
                  key={pat.id || idx}
                  className="p-3.5 bg-zinc-50 border border-zinc-200/80 rounded-xl space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black text-amber-700 bg-amber-500/10 px-2 py-0.5 rounded-md uppercase font-mono">
                      Slot 0{idx + 1}
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[10px] text-zinc-600 font-bold">
                      <input
                        type="checkbox"
                        checked={pat.ativo}
                        onChange={(e) => onAtualizarSlot(idx, 'ativo', e.target.checked)}
                        className="rounded text-amber-500 focus:ring-amber-500 w-3.5 h-3.5 cursor-pointer"
                      />
                      <span>Ativo</span>
                    </label>
                  </div>

                  <input
                    type="text"
                    value={pat.nome || ''}
                    onChange={(e) => onAtualizarSlot(idx, 'nome', e.target.value)}
                    placeholder={`Nome da Marca 0${idx + 1}`}
                    className="w-full px-3 py-2 bg-white border border-zinc-200 rounded-lg text-xs text-zinc-900 font-medium focus:outline-none focus:border-amber-500"
                  />

                  <ImageUploadField
                    arenaId={arena?.id}
                    prefixo={`patrocinador-${idx + 1}`}
                    value={pat.logo_url || ''}
                    onChange={(url) => onAtualizarSlot(idx, 'logo_url', url)}
                    label=""
                    compact={true}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* PREVIEW 9:16 */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <span className="text-[11px] font-black uppercase text-zinc-500 tracking-wider mb-1 font-mono">
            Prévia do Vídeo Exportado (9:16)
          </span>
          <span className="text-[10px] text-zinc-400 font-medium mb-2.5">
            Quadra expandida + 2 patrocinadores em loop (4s)
          </span>

          <div className="w-[260px] bg-zinc-900 border-[6px] border-zinc-800 rounded-[32px] overflow-hidden shadow-2xl relative aspect-[9/16] flex items-center justify-center">
            {/* Vídeo Reels Tela Cheia (sem barras pretas) */}
            <div className="absolute inset-x-0 top-[10.6%] h-[10.6%] z-10 px-2.5 flex items-center justify-between pointer-events-none">
              <Image
                src={foxLogoUrl}
                alt="Fox Replay"
                width={36}
                height={36}
                unoptimized={Boolean(
                  foxLogoUrl &&
                  !foxLogoUrl.startsWith('/') &&
                  !isOptimizableImageUrl(foxLogoUrl)
                )}
                className="h-[69%] w-auto aspect-square object-contain drop-shadow"
              />

              <div className="h-[92%] flex items-center justify-end">
                {logoVideoPreviewUrl ? (
                  <Image
                    src={logoVideoPreviewUrl}
                    alt="Logo da Arena no Vídeo"
                    width={72}
                    height={32}
                    unoptimized={!isOptimizableImageUrl(logoVideoPreviewUrl)}
                    className="h-full w-auto max-w-[72px] object-contain drop-shadow"
                  />
                ) : (
                  <span className="text-[7px] font-black text-white uppercase block truncate max-w-[85px] bg-black/65 px-2 py-1 rounded border border-white/20">
                    {arena?.nome || 'SUA ARENA'}
                  </span>
                )}
              </div>
            </div>

            <div className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-md border border-white/40 flex items-center justify-center text-white text-xs z-10">
              ▶
            </div>

            {/* 2 Patrocinadores translúcidos sobrepostos no rodapé */}
            <div className="absolute inset-x-0 bottom-[10.4%] h-[13.5%] px-2 z-10 flex items-center">
              <div className="grid grid-cols-2 gap-1.5 w-full h-full">
                {patrocinadoresInput.slice(0, 2).map((p, i) => {
                  const tem = p && p.ativo && (p.logo_url || p.nome);
                  return (
                    <div
                      key={i}
                      className="bg-[#070709]/75 border border-[#FF9900]/55 rounded-lg flex flex-col items-center justify-center p-1.5 overflow-hidden text-center"
                    >
                      {tem ? (
                        p.logo_url && validarUrlHttp(p.logo_url) ? (
                          <Image
                            src={p.logo_url}
                            alt={p.nome || 'Patrocinador'}
                            width={84}
                            height={44}
                            unoptimized={!isOptimizableImageUrl(p.logo_url)}
                            className="max-h-full max-w-full w-auto h-auto object-contain"
                          />
                        ) : (
                          <span className="text-[8px] font-black text-white truncate px-1 uppercase">
                            {p.nome}
                          </span>
                        )
                      ) : (
                        <div className="flex flex-col items-center justify-center leading-none">
                          <span className="text-[7px] font-black text-white uppercase">ANUNCIE</span>
                          <span className="text-[8px] font-black text-[#FF9900]">Aqui!</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
