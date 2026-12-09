/**
 * Executa fetch autenticado via cookies SSR (`credentials: 'same-origin'`)
 * padronizando o tratamento de erros JSON.
 */
export async function fetchComToken(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
  };

  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers,
  });
  const json = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(json?.error || `Erro na requisição (${res.status}).`);
  }

  return json;
}
