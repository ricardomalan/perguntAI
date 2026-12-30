import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const isDev = process.env.NODE_ENV === "development";

/**
 * Origem do Supabase (NEXT_PUBLIC_SUPABASE_URL), se definida e válida. O build
 * NÃO depende de variáveis de ambiente: sem URL, nada é adicionado ao CSP.
 */
function supabaseConnectSources(): string[] {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return [];
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return [];
    const ws = u.protocol === "https:" ? "wss" : "ws";
    return [u.origin, `${ws}://${u.host}`];
  } catch {
    return [];
  }
}

/**
 * Content-Security-Policy (sem nonce).
 *
 * CSP com nonce obrigaria renderização 100% dinâmica (sem cache/CDN). Em troca,
 * não renderizamos HTML bruto e validamos toda entrada com zod.
 *
 * - script-src 'self' 'unsafe-inline': o Next injeta scripts inline (bootstrap e
 *   payload RSC). 'wasm-unsafe-eval' é exigido para compilar WebAssembly
 *   (WebLLM/WebGPU na Fase 4). 'unsafe-eval' somente em dev (React debug).
 * - style-src 'unsafe-inline': estilos inline do Next.
 * - worker-src 'self' blob: o WebLLM roda em Web Worker; o Next/Turbopack cria o
 *   worker a partir de um blob que carrega os chunks do próprio domínio.
 * - connect-src (chamadas feitas pelo NAVEGADOR). Conferido com @mlc-ai/web-llm
 *   0.2.89 (`prebuiltAppConfig`): modelos em https://huggingface.co/mlc-ai/<modelo>
 *   e libs wasm em https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/...
 *     api.mymemory.translated.net  tradução de reserva (Fase 4), sem chave.
 *     huggingface.co, *.huggingface.co, *.hf.co  download dos pesos/tokenizer;
 *       `resolve/main/...` redireciona para o CDN LFS/Xet (cdn-lfs*.hf.co,
 *       cas-bridge.xethub.hf.co), coberto por *.hf.co (o CSP também vale nos redirects).
 *     raw.githubusercontent.com  bibliotecas wasm dos modelos (model libs).
 *     Supabase (do env)  dados/auth; inclui wss:// para Realtime.
 *     ws://localhost:* só em dev (HMR).
 *   O Cache API do navegador (onde o WebLLM guarda o modelo) não é restrito por CSP.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src ${[
    "'self'",
    "https://api.mymemory.translated.net",
    "https://huggingface.co",
    "https://*.huggingface.co",
    "https://*.hf.co",
    "https://raw.githubusercontent.com",
    ...supabaseConnectSources(),
    ...(isDev ? ["ws://localhost:*", "ws://127.0.0.1:*"] : []),
  ].join(" ")}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    // Sem `preload`: entrar na lista de preload é decisão irreversível.
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default withNextIntl(nextConfig);
