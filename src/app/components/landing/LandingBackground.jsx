import React from 'react';

/**
 * Sistema decorativo de fundo dark-first em CSS + SVG inline.
 * Base Obsidian (#0B0C0E), grid sutil (#2D3139),
 * marcações circulares de quadra e brilhos radiais dourados sutis.
 */
export default function LandingBackground() {
  return (
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden z-0 select-none bg-[#0B0C0E]"
      aria-hidden="true"
    >
      {/* Grid geométrico ultrafino */}
      <div
        className="absolute inset-0 fox-editorial-grid opacity-50"
        style={{
          maskImage:
            'radial-gradient(ellipse 85% 70% at 50% 25%, #000 55%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 85% 70% at 50% 25%, #000 55%, transparent 100%)',
        }}
      />

      {/* Gradientes radiais sutis em dourado (#F8A902) e âmbar (#D67403) */}
      <div
        className="absolute -top-32 right-[-10%] w-[680px] h-[680px] rounded-full opacity-70"
        style={{
          background:
            'radial-gradient(circle, rgba(248, 169, 2, 0.11) 0%, rgba(214, 116, 3, 0.04) 45%, transparent 72%)',
        }}
      />
      <div
        className="absolute top-[42%] -left-40 w-[560px] h-[560px] rounded-full opacity-60"
        style={{
          background:
            'radial-gradient(circle, rgba(248, 169, 2, 0.07) 0%, rgba(24, 25, 28, 0.25) 50%, transparent 75%)',
        }}
      />
      <div
        className="absolute bottom-[-12%] right-[12%] w-[520px] h-[520px] rounded-full opacity-55"
        style={{
          background:
            'radial-gradient(circle, rgba(248, 169, 2, 0.08) 0%, rgba(214, 116, 3, 0.03) 45%, transparent 75%)',
        }}
      />

      {/* Marcações circulares de quadra parcialmente recortadas pelas bordas */}
      <svg
        className="absolute -top-28 -right-28 w-[520px] h-[520px] md:w-[680px] md:h-[680px] opacity-45"
        viewBox="0 0 600 600"
        fill="none"
      >
        <circle cx="300" cy="300" r="245" stroke="#2D3139" strokeWidth="1" />
        <circle
          cx="300"
          cy="300"
          r="185"
          stroke="#F8A902"
          strokeOpacity="0.18"
          strokeWidth="1"
          strokeDasharray="6 10"
        />
        <line x1="55" y1="300" x2="545" y2="300" stroke="#2D3139" strokeWidth="0.75" />
        <line x1="120" y1="480" x2="480" y2="120" stroke="#2D3139" strokeWidth="0.75" />
      </svg>

      {/* Arco esquerdo inferior sugerindo linha lateral e movimento */}
      <svg
        className="absolute top-[52%] -left-36 w-[440px] h-[440px] md:w-[560px] md:h-[560px] opacity-40"
        viewBox="0 0 500 500"
        fill="none"
      >
        <circle cx="250" cy="250" r="210" stroke="#2D3139" strokeWidth="1" />
        <circle
          cx="250"
          cy="250"
          r="150"
          stroke="#F8A902"
          strokeOpacity="0.12"
          strokeWidth="1.25"
        />
        <line x1="60" y1="390" x2="410" y2="110" stroke="#2D3139" strokeWidth="0.75" />
      </svg>
    </div>
  );
}
