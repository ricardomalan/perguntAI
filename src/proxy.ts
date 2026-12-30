import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// Next 16: "middleware.ts" foi renomeado para "proxy.ts".
export default createMiddleware(routing);

export const config = {
  // Ignora /api, /_next, /_vercel e arquivos com extensão (favicon.ico etc.).
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
