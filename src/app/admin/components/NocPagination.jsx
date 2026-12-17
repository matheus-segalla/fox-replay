'use client';

import React from 'react';

function gerarPaginasVisiveis(page, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const paginas = [1];
  const inicio = Math.max(2, page - 1);
  const fim = Math.min(totalPages - 1, page + 1);

  if (inicio > 2) paginas.push('...');
  for (let p = inicio; p <= fim; p += 1) paginas.push(p);
  if (fim < totalPages - 1) paginas.push('...');
  paginas.push(totalPages);
  return paginas;
}

export default function NocPagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  carregando,
  onChangePage,
}) {
  if (totalItems === 0) return null;

  const inicio = (page - 1) * pageSize + 1;
  const fim = Math.min(page * pageSize, totalItems);
  const paginas = gerarPaginasVisiveis(page, totalPages);

  return (
    <div className="px-4 sm:px-6 py-4 border-t border-zinc-800 bg-zinc-950/50 flex flex-col sm:flex-row items-center justify-between gap-3">
      <p className="text-xs text-zinc-400 font-mono">
        Mostrando <span className="text-zinc-100 font-bold">{inicio}–{fim}</span> de{' '}
        <span className="text-zinc-100 font-bold">{totalItems}</span> arena(s)
      </p>

      {totalPages > 1 && (
        <nav aria-label="Paginação de arenas" className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={carregando || page <= 1}
            onClick={() => onChangePage(page - 1)}
            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            ← Anterior
          </button>

          <div className="hidden sm:flex items-center gap-1">
            {paginas.map((item, idx) =>
              item === '...' ? (
                <span key={`dots-${idx}`} className="px-2 text-xs text-zinc-500">
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  disabled={carregando}
                  aria-current={item === page ? 'page' : undefined}
                  onClick={() => onChangePage(item)}
                  className={`min-w-[34px] h-[34px] px-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    item === page
                      ? 'bg-amber-500 text-zinc-950 border-amber-400'
                      : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                  }`}
                >
                  {item}
                </button>
              )
            )}
          </div>

          <span className="sm:hidden text-xs font-mono text-zinc-400 px-2">
            {page} / {totalPages}
          </span>

          <button
            type="button"
            disabled={carregando || page >= totalPages}
            onClick={() => onChangePage(page + 1)}
            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            Próxima →
          </button>
        </nav>
      )}
    </div>
  );
}
