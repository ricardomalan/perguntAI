# perguntAI — Planejamento

Chat estilo ChatGPT, público e aberto, que responde com base em **busca na web (Tavily)** e, futuramente, em **PDFs próprios (RAG)**. Sem API paga de LLM: a "IA" é a visão geral do Tavily + um LLM opcional rodando **no navegador do visitante** (WebLLM/WebGPU).

Repositório **público** (MIT) → segurança é requisito, não extra.

## Stack

- Next.js 16 (App Router, TypeScript, `src/`), Tailwind 4, npm
- `next-intl` — interface em **pt-BR** (padrão) e **en**
- Supabase (Postgres + pgvector, Storage, Auth) — hospedado
- `@tavily/core` (somente servidor)
- `@mlc-ai/web-llm` (somente cliente, opt-in)
- zod para validação, vitest para testes
- Deploy: Vercel

## Fluxo de uma pergunta

```
Pergunta (idioma da UI)
  → POST /api/ask  { question, locale }
      → valida (zod, 3–500 chars)
      → rate limit por IP: 5 perguntas / 3 horas (janela deslizante)
      → cache (pergunta normalizada + locale, TTL 7 dias)  → hit = 0 crédito
      → teto global diário: 30 buscas Tavily/dia (UTC)
      → Tavily /search { search_depth: "basic", include_answer: "basic", max_results: 5, topic: "general", language: "pt"|"en" }
      → [futuro] busca híbrida nos PDFs (pgvector + full-text)
  ← { answer, sources[{title,url,snippet}], cached, limits{remaining, resetAt} }
  → A (sempre): mostra a visão geral + fontes
  → B (opt-in, WebGPU): LLM no navegador reescreve/conversa usando answer+sources como contexto
```

## Limites (explícitos para o visitante)

- **5 perguntas a cada 3 horas** por visitante (IP). Cache hits também consomem; perguntas que falham por culpa nossa (sem chave, teto, erro do Tavily) são devolvidas. A UI mostra sempre: "Você tem X de 5 perguntas. Renova às HH:MM." e explica o motivo (plano gratuito).
- Teto global de 30 buscas/dia; ao atingir, responde só com cache/PDFs e avisa.
- Perguntas de continuação respondidas pela IA do navegador **não** consomem perguntas.
- **Bypass do dono:** em desenvolvimento (`NODE_ENV !== "production"`) não há limite por IP. Em produção, admin autenticado (fase futura) não tem limite.
- Sem Supabase configurado em dev → store em memória (fallback), para rodar local só com a chave Tavily.

## Tradução

- UI: mensagens estáticas `messages/pt-BR.json` e `messages/en.json` (next-intl). Sem serviço externo.
- Respostas: busca já no idioma da UI (`language` do Tavily: `pt`/`en`, apenas impulsiona o ranking, não filtra; a pergunta não é alterada); LLM do navegador responde no idioma da UI.
- Tradução de conteúdo sob demanda (ex.: trecho em outro idioma): **Chrome Translator API** (on-device) quando disponível → reserva **MyMemory** (`api.mymemory.translated.net`, chamada do navegador, sem chave, sem e-mail).

## Segurança (repo público)

- Segredos só em env (Vercel / `.env.local`). Nunca `NEXT_PUBLIC_` em chave secreta. `.env.example` sem valores.
- `import "server-only"` em todo módulo que lê segredo.
- gitleaks (GitHub Action) + Dependabot + CodeQL. Ativar no GitHub: secret scanning e push protection.
- Supabase: RLS em todas as tabelas; tabelas de cache/rate limit acessadas só pelo servidor (service role); bucket de PDFs privado.
- Headers: CSP, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, nosniff.
- Markdown renderizado sanitizado (sem HTML bruto); links externos `rel="noopener noreferrer nofollow"` `target="_blank"`.
- IP do visitante armazenado apenas como hash (SHA-256 + salt de env), nunca em claro.
- Nada de dados pessoais no README/código.

## Fases

1. **Base** — scaffold Next, i18n, layout, headers de segurança, `.env.example`, CI (lint/typecheck/test/gitleaks), Dependabot.
2. **Backend de perguntas** — migrations Supabase, cliente Tavily, cache, rate limit, teto diário, `POST /api/ask`, testes.
3. **Interface do chat** — UI estilo ChatGPT, fontes, aviso de limites, troca de idioma, markdown seguro.
4. **IA no navegador + tradução** — WebLLM opt-in com fallback, Chrome Translator + MyMemory.
5. **PDFs (RAG)** — admin com login, upload, extração, chunks, embeddings (gte-small em Edge Function), busca híbrida.

## Convenções

- Commits curtos (≤100 chars), vários por fase. Push só com autorização do dono.
- Testes: vitest (unitários com mocks). **Nada de screenshots/Playwright visual**; validação visual é feita pelo dono localmente.
