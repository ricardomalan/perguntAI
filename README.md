# perguntAI

Chat aberto e gratuito, estilo ChatGPT, que responde com uma **visão geral baseada em busca na web** (Tavily) e mostra as **fontes**. Não usa API paga de LLM: opcionalmente, um modelo roda **no navegador** do visitante (WebLLM/WebGPU). Interface em **pt-BR** e **en**.

> Status: **Fase 1 (base)**. A interface real do chat e o backend de perguntas vêm nas próximas fases. Veja [PLANEJAMENTO.md](PLANEJAMENTO.md).

## Stack

- Next.js 16 (App Router, TypeScript), Tailwind 4
- `next-intl` (pt-BR padrão, en), zod, vitest
- Planejado: Supabase (Postgres + pgvector), Tavily (servidor), WebLLM (navegador)
- Deploy: Vercel

## Rodando localmente

Requer Node.js 20.9+ (recomendado 24).

```bash
cp .env.example .env.local   # todas as variáveis são opcionais na Fase 1
npm install
npm run dev                  # http://localhost:3000
```

Scripts: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Limites

- **5 perguntas a cada 3 horas** por visitante (por IP), por causa do plano gratuito das APIs.
- Teto global de **30 buscas por dia**; ao atingir, só respostas em cache.
- Em desenvolvimento (`NODE_ENV !== "production"`) não há limite por IP.

## Segurança

- Segredos só em variáveis de ambiente; `.env.example` não tem valores. Nunca use `NEXT_PUBLIC_` em chaves secretas.
- Headers: CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS.
- IP do visitante guardado apenas como hash (SHA-256 + sal).
- CI com gitleaks, CodeQL e Dependabot. Para reportar vulnerabilidades, veja [SECURITY.md](SECURITY.md).

## English (summary)

perguntAI is an open, free ChatGPT-style chat that answers with a web-search-based overview (Tavily) plus sources, with no paid LLM API; an optional in-browser model (WebLLM/WebGPU) can continue the conversation. The UI is available in Brazilian Portuguese and English. To run locally: `cp .env.example .env.local`, `npm install`, `npm run dev`. Limits: 5 questions per 3 hours per visitor and 30 searches per day globally. See [SECURITY.md](SECURITY.md) to report vulnerabilities.

## Licença

[MIT](LICENSE)
