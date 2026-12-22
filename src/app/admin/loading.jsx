import React from 'react';
import BrandLogo from '@/components/BrandLogo';

export default function LoadingAdmin() {
  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] flex flex-col items-center justify-center p-6">
      <div className="flex flex-col items-center gap-4">
        <BrandLogo variant="shield" priority className="w-20 h-20 animate-brand-pulse" />
        <p className="text-xs font-bold uppercase tracking-widest text-[#9FA8B6]">
          Carregando NOC Admin...
        </p>
      </div>
    </div>
  );
}
