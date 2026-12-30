# perguntAI

Chat aberto e gratuito, estilo ChatGPT, que responde com uma **visão geral baseada em busca na web** (Tavily) e mostra as **fontes**. Não usa API paga de LLM: opcionalmente, um modelo roda **no navegador** do visitante (WebLLM/WebGPU). Interface em **pt-BR** e **en**.

> Status: **Fase 3 (interface do chat)**. A IA no navegador e a tradução vêm na próxima fase. Veja [PLANEJAMENTO.md](PLANEJAMENTO.md).

## Stack

- Next.js 16 (App Router, TypeScript), Tailwind 4
- `next-intl` (pt-BR padrão, en), zod, vitest
- Planejado: Supabase (Postgres + pgvector), Tavily (servidor), WebLLM (navegador)
- Deploy: Vercel

## Rodando localmente

Requer Node.js 20.9+ (recomendado 24).

```bash
cp .env.example .env.local   # só TAVILY_API_KEY é necessária para testar localmente
npm install
npm run dev                  # http://localhost:3000
```

Scripts: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## API

- `POST /api/ask` com `{ "question": "...", "locale": "pt-BR" | "en" }` devolve `{ answer, sources, cached, limits, dailyCapReached }`. Os tipos estão em `src/lib/ask/types.ts`.
- `GET /api/ask/limits` devolve `{ limits }` sem consumir.
- Erros: `{ error: { code } }` com `invalid_input` (400), `rate_limited` (429, com `Retry-After` e `limits`), `daily_cap_reached` e `search_unavailable` (503), `upstream_error` (502) e `internal_error` (500). As mensagens ao usuário ficam no front (i18n).

## Interface do chat

- UI estilo ChatGPT (pt-BR/en, claro/escuro) em `src/components/chat/*`; a lógica de requisição fica em `src/lib/client/` (`ask-client.ts` para o `fetch` com timeout de 25 s, `use-ask.ts` para o estado da conversa, `limits-format.ts` para os textos de limites/erros).
- O histórico vive só em memória (trocar de idioma ou "Nova conversa" limpa). Os limites (`X de N perguntas, renova às HH:MM`) vêm sempre da API.
- Respostas são markdown **seguro** (`react-markdown` sem HTML bruto, sem imagens, links só http/https com `rel="noopener noreferrer nofollow"`). Fontes mostram só o domínio em texto (sem favicons externos, por causa do CSP).
- Ponto de extensão da Fase 4: `src/components/chat/enhancements.tsx` (`AssistantEnhancements`), renderizado no slot `enhancement` de `AssistantMessage`.

## Limites

- **5 perguntas a cada 3 horas** por visitante (por IP, janela deslizante), por causa do plano gratuito das APIs. `resetAt` é quando a pergunta mais antiga da janela expira.
- Só consome pergunta válida. **Respostas vindas do cache também consomem** (simples e previsível). Se a pergunta não puder ser respondida por motivo nosso (sem chave, teto diário sem cache, erro do Tavily), o consumo é devolvido.
- Cache de 7 dias por (idioma + pergunta normalizada); um cache hit não gasta crédito do Tavily.
- Teto global de **30 buscas por dia (UTC)**; ao atingir, só respostas em cache (senão 503 `daily_cap_reached`). Vale também em desenvolvimento, para proteger os créditos.
- Em desenvolvimento (`NODE_ENV !== "production"`) não há limite por IP. Para a Fase 5, `isOwnerRequest` em `src/lib/ask/owner.ts` é o ponto de extensão do admin.
- Os valores vêm de `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_HOURS` e `DAILY_SEARCH_CAP`.

## Supabase (produção)

Sem `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` o app usa um store em memória, apenas para desenvolvimento local (não vale em produção: cada instância serverless teria seus próprios contadores). Em produção:

1. Crie um projeto no Supabase e aplique as migrations de `supabase/migrations` (`supabase db push` ou SQL Editor; veja [supabase/README.md](supabase/README.md)).
2. Defina na Vercel `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `IP_HASH_SALT` (`openssl rand -hex 32`) e `TAVILY_API_KEY`.

As tabelas têm RLS ligado e nenhuma policy: só o servidor, com a chave `service_role`, acessa. O IP é guardado apenas como `sha256(IP_HASH_SALT + ip)`.

## Segurança

- Segredos só em variáveis de ambiente; `.env.example` não tem valores. Nunca use `NEXT_PUBLIC_` em chaves secretas.
- Headers: CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS.
- IP do visitante guardado apenas como hash (SHA-256 + sal).
- CI com gitleaks, CodeQL e Dependabot. Para reportar vulnerabilidades, veja [SECURITY.md](SECURITY.md).

## English (summary)

perguntAI is an open, free ChatGPT-style chat that answers with a web-search-based overview (Tavily) plus sources, with no paid LLM API; an optional in-browser model (WebLLM/WebGPU) can continue the conversation. The UI is available in Brazilian Portuguese and English. To run locally: `cp .env.example .env.local`, `npm install`, `npm run dev`. Limits: 5 questions per 3 hours per visitor and 30 searches per day globally. See [SECURITY.md](SECURITY.md) to report vulnerabilities.

## Licença

[MIT](LICENSE)
