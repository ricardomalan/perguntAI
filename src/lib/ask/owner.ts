import "server-only";

/**
 * Ponto de extensão da Fase 5: devolve true quando a requisição vem do dono
 * autenticado (admin Supabase Auth), que não tem limite por IP.
 * Hoje sempre false; em desenvolvimento o bypass vem de `isRateLimitBypassed()`.
 * IMPORTANTE: nunca confie em header/cookie simples aqui; valide a sessão no servidor.
 */
export async function isOwnerRequest(req: Request): Promise<boolean> {
  void req;
  return false;
}
