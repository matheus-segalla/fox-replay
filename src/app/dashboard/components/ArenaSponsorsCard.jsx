'use client';

import React, { useEffect, useState } from 'react';
import ImageUploadField from '@/components/ImageUploadField';
import VideoBrandOverlay from '@/components/VideoBrandOverlay';
import { validarUrlHttp } from '@/lib/auth';
import {
  DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
  ROTATE_INTERVAL_SEC,
  normalizeSponsors,
} from '@/lib/videoOverlayLayout';

const DEFAULT_FOX_VIDEO_LOGO = `/brand/fox-replay-wordmark.svg?v=${DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION}`;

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
  const [previewTickSec, setPreviewTickSec] = useState(0);
  const logoVideoPreviewUrl =
    logoVideoArenaInput && validarUrlHttp(logoVideoArenaInput)
      ? logoVideoArenaInput
      : logoArenaInput && validarUrlHttp(logoArenaInput)
      ? logoArenaInput
      : '';
  const sponsorsPreview = normalizeSponsors(patrocinadoresInput);

  useEffect(() => {
    if (sponsorsPreview.length < 3) return;
    const timer = setInterval(() => {
      setPreviewTickSec((prev) => prev + ROTATE_INTERVAL_SEC);
    }, ROTATE_INTERVAL_SEC * 1000);
    return () => clearInterval(timer);
  }, [sponsorsPreview.length]);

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
    <div className="glass-card-dark rounded-2xl p-6 shadow-sm space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#2D3139] pb-4">
        <div>
          <span className="text-[10px] font-black text-[#F8A902] bg-[#F8A902]/12 border border-[#F8A902]/25 px-3 py-1 rounded-full uppercase tracking-widest inline-block">
            Monetização &amp; Publicidade &bull; 4 Posições
          </span>
          <h2 className="text-lg font-black text-[#ECF0F5] uppercase tracking-tight mt-1">
            Patrocinadores no Vídeo e Logo da Arena
          </h2>
          <p className="text-[#9FA8B6] text-xs mt-0.5">
            Envie as imagens direto do seu celular ou computador — elas são gravadas automaticamente em 100% dos downloads dos atletas.
          </p>
        </div>

        <button
          type="button"
          onClick={onSalvar}
          disabled={salvando}
          className="self-start md:self-auto text-xs bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black px-6 py-3 rounded-xl transition-all uppercase tracking-wider shadow-md active:scale-95 flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
        >
          {salvando ? 'Salvando...' : 'Salvar Marcas do Vídeo ✓'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-5">
          <div className="space-y-3">
            <div className="p-4 bg-[#0B0C0E] border border-[#2D3139] rounded-xl">
              <ImageUploadField
                arenaId={arena?.id}
                prefixo="logo-arena"
                value={logoArenaInput}
                onChange={setLogoArenaInput}
                label="Logo Oficial da Arena (Portal e Cabeçalho)"
                hint="Exibida na página da arena e no topo das jogadas"
              />
            </div>

            <div className="p-4 bg-[#0B0C0E] border border-[#F8A902]/30 rounded-xl space-y-2">
              <ImageUploadField
                arenaId={arena?.id}
                prefixo="logo-video-arena"
                value={logoVideoArenaInput}
                onChange={setLogoVideoArenaInput}
                label="Logo da Arena para o Vídeo (Sem Fundo — Rodapé Central)"
                hint="PNG transparente (sem fundo) recomendado"
              />
              {!logoVideoArenaInput && logoArenaInput && (
                <p className="text-[11px] text-[#FBBF24] font-medium">
                  Enquanto estiver em branco, o vídeo usará a Logo Oficial como padrão.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <span className="text-xs font-black text-[#ECF0F5] uppercase tracking-wide block">
              Grade dos 4 Patrocinadores (Rodapé do Vídeo)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {patrocinadoresInput.map((pat, idx) => (
                <div
                  key={pat.id || idx}
                  className="p-3.5 bg-[#0B0C0E] border border-[#2D3139] rounded-xl space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black text-[#F8A902] bg-[#F8A902]/12 border border-[#F8A902]/25 px-2 py-0.5 rounded-md uppercase font-mono">
                      Slot 0{idx + 1}
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[10px] text-[#C4CCD8] font-bold">
                      <input
                        type="checkbox"
                        checked={pat.ativo}
                        onChange={(e) => onAtualizarSlot(idx, 'ativo', e.target.checked)}
                        className="rounded text-[#F8A902] focus:ring-[#F8A902] accent-[#F8A902] w-3.5 h-3.5 cursor-pointer"
                      />
                      <span>Ativo</span>
                    </label>
                  </div>

                  <input
                    type="text"
                    value={pat.nome || ''}
                    onChange={(e) => onAtualizarSlot(idx, 'nome', e.target.value)}
                    placeholder={`Nome da Marca 0${idx + 1}`}
                    className="w-full px-3 py-2 bg-[#18191C] border border-[#2D3139] rounded-lg text-xs text-[#ECF0F5] placeholder:text-[#8A93A2] font-medium focus:outline-none focus:border-[#F8A902]"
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
          <span className="text-[11px] font-black uppercase text-[#C4CCD8] tracking-wider mb-1 font-mono">
            Prévia do Vídeo Exportado (9:16)
          </span>
          <span className="text-[10px] text-[#8A93A2] font-medium mb-2.5">
            Wordmark no topo + Arena central e patrocinadores ({ROTATE_INTERVAL_SEC}s)
          </span>

          <div className="w-[260px] bg-gradient-to-b from-[#1C212A] via-[#13171F] to-[#0E1117] border-[6px] border-[#2D3139] rounded-[32px] overflow-hidden shadow-2xl relative aspect-[9/16] flex items-center justify-center">
            <VideoBrandOverlay
              foxLogoUrl={foxLogoUrl}
              arenaName={arena?.nome || 'SUA ARENA'}
              arenaLogoUrl={logoVideoPreviewUrl || null}
              sponsors={sponsorsPreview}
              currentTime={previewTickSec}
              compact={true}
            />

            <div className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-md border border-white/40 flex items-center justify-center text-white text-xs z-10">
              ▶
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
