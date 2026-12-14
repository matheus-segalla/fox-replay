/**
 * Informações institucionais e legais centralizadas (Decreto 7.962/2013 — CDC e LGPD).
 * Valores sensíveis/cadastrais podem ser definidos via variáveis de ambiente públicas
 * sem expor dados fictícios em produção.
 */

export const RAZAO_SOCIAL =
  process.env.NEXT_PUBLIC_LEGAL_RAZAO_SOCIAL?.trim() || 'FOX REPLAY Tecnologia Esportiva';

export const CNPJ = process.env.NEXT_PUBLIC_LEGAL_CNPJ?.trim() || null;

export const ENDERECO = process.env.NEXT_PUBLIC_LEGAL_ENDERECO?.trim() || null;

export const EMAIL_DPO =
  process.env.NEXT_PUBLIC_DPO_EMAIL?.trim() || 'privacidade@foxreplay.com.br';

export const DATA_ATUALIZACAO = '14/12/2026';

export const LEGAL_INFO = {
  RAZAO_SOCIAL,
  CNPJ,
  ENDERECO,
  EMAIL_DPO,
  DATA_ATUALIZACAO,
};

/**
 * Monta link mailto: para o canal de Encarregado (DPO) / Privacidade.
 */
export function montarUrlEmailDpo({ assunto, corpo } = {}) {
  const params = [];
  if (assunto) params.push(`subject=${encodeURIComponent(assunto)}`);
  if (corpo) params.push(`body=${encodeURIComponent(corpo)}`);
  const query = params.length > 0 ? `?${params.join('&')}` : '';
  return `mailto:${EMAIL_DPO}${query}`;
}
