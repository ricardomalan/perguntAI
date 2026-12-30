# perguntAI — Planejamento

Chat estilo ChatGPT, público e aberto, que responde com base em **busca na web (Tavily)** e, futuramente, em **PDFs próprios (RAG)**. Sem API paga de LLM: a "IA" é a visão geral do Tavily + um LLM opcional rodando **no navegador do visitante** (WebLLM/WebGPU).

Repositório **público** (MIT) → segurança é requisito, não extra.

## Stack

- Next.js 16 (App Router, TypeScript, `src/`), Tailwind 4, npm
- `next-intl` — interface em **pt-BR** (padrão) e **en**
- Supabase (Postgres + pgvector, Storage, Auth) — hospedado
- `@tavily/core` (somente servidor)
- `@upstash/redis` (somente servidor; store alternativo/failover)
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
- Perguntas de continuação respondidas pela IA do navegador **não** consomem perguntas (não chamam `/api/ask`; o composer tem um alternador web/IA quando o modelo está pronto e há uma resposta da web na conversa).
- **Bypass do dono:** em desenvolvimento (`NODE_ENV !== "production"`) não há limite por IP. Em produção, admin autenticado (fase futura) não tem limite.
- Sem Supabase/Upstash configurado em dev → store em memória (fallback), para rodar local só com a chave Tavily.

## Armazenamento e failover

Motivo: o Supabase gratuito pausa (manualmente ou após ~7 dias sem uso) e o dono quer o site funcionando com os mesmos limites. Memória na Vercel não é confiável (várias instâncias/cold start), então o segundo store é **Upstash Redis** (REST, via Vercel Marketplace).

- `AskStore` tem 3 implementações: `MemoryStore`, `SupabaseStore` (funções SQL), `UpstashStore` (scripts Lua atômicos: rate limit em sorted set de janela deslizante, teto diário com INCR condicional; cache `SET EX`; refund = `ZPOPMAX`). Chaves `perguntai:{rate|daily|cache}:...`.
- `ASK_STORE=auto|supabase|upstash|memory` (padrão `auto`: Supabase -> Upstash -> memória). Forçado e não configurado → erro no log e memória (não derruba o site). Credenciais Upstash: `UPSTASH_REDIS_REST_*` ou `KV_REST_API_*`.
- `auto` usa `FailoverStore` (`store/router.ts`): timeout de 2 s por operação (também no fetch do Supabase e no cliente Upstash), falha → store marcado indisponível por 60 s (circuit breaker em memória do processo, half-open com uma única requisição de teste) e a mesma operação é refeita no próximo da lista. Uma log por transição.
- **Refund consistente:** cada requisição usa um `ScopedStore` que lembra qual store atendeu o `consumeRate`; o `refundRate` vai direto a ele (sem failover). Se falhar, o service já ignora (pior caso: o visitante perde 1 pergunta).
- **Limitações assumidas:** contadores/cache não migram entre stores (visitantes podem ganhar perguntas de volta na troca); o teto diário é por store (pior caso 2x o teto no dia da troca); operação com timeout pode ser aplicada nos dois stores.
- Header `x-perguntai-store` só fora de produção.

## Tradução

- UI: mensagens estáticas `messages/pt-BR.json` e `messages/en.json` (next-intl). Sem serviço externo.
- Respostas: busca já no idioma da UI (`language` do Tavily: `pt`/`en`, apenas impulsiona o ranking, não filtra; a pergunta não é alterada); LLM do navegador responde no idioma da UI.
- **Tradução automática da visão geral:** o `answer` do Tavily costuma vir em inglês mesmo com `language: "pt"`. No cliente, ao chegar a resposta, detecta-se o idioma do `answer`; se for diferente do da UI, traduz-se (Chrome Translator → MyMemory, timeout de 8 s) **antes** de o efeito de escrita começar (enquanto isso, esqueleto "Traduzindo..."). Rótulo "Traduzido automaticamente · Ver original"; falha/timeout → mostra o original com aviso discreto. Snippets das fontes e respostas da IA do navegador não são traduzidos sozinhos. Estado em `use-message-translation` (mesmo do botão manual).
- Tradução de conteúdo sob demanda (ex.: trecho em outro idioma): **Chrome Translator API** (on-device) quando disponível → reserva **MyMemory** (`api.mymemory.translated.net`, chamada do navegador, sem chave, sem e-mail; pedaços de ≤480 bytes; cota anônima ~5000 caracteres/dia por IP; o texto vai a um serviço de terceiros e a UI avisa). Idioma de origem: `LanguageDetector` do Chrome ou heurística pt x en.

## Respostas prontas (sem gastar pergunta)

Mensagens sobre o próprio assistente (saudação, "quem é você", "o que você pode responder / como funciona / ajuda", agradecimento) são respondidas no cliente, com texto i18n (`Canned.*`), **sem** chamar `/api/ask` e sem mexer nos limites. Detecção conservadora por padrões pt/en (`src/lib/client/canned/`): a mensagem inteira, normalizada (minúsculas, sem acento/pontuação), precisa ser só a frase; "oi, qual a capital da França?" ou "como funciona a fotossíntese?" vão para a busca. Só no modo web (no modo IA, a pergunta vai ao LLM). Selo: "Resposta do perguntAI (não gasta perguntas)". Os números de limite vêm da API (placeholders `{max}`/`{hours}`).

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
4. **IA no navegador + tradução** (feita) — WebLLM opt-in (Qwen2.5 1.5B q4f16_1, fallback q4f32_1; Web Worker; perguntas de continuação grátis), Chrome Translator + MyMemory.
5. **PDFs (RAG)** — admin com login, upload, extração, chunks, embeddings (gte-small em Edge Function), busca híbrida.

## Convenções

- Commits curtos (≤100 chars), vários por fase. Push só com autorização do dono.
- Testes: vitest (unitários com mocks). **Nada de screenshots/Playwright visual**; validação visual é feita pelo dono localmente.
