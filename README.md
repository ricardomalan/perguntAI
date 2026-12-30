# perguntAI

Chat aberto e gratuito, estilo ChatGPT, que responde com uma **visão geral baseada em busca na web** (Tavily) e mostra as **fontes**. Não usa API paga de LLM: opcionalmente, um modelo roda **no navegador** do visitante (WebLLM/WebGPU). Interface em **pt-BR** e **en**.

> Status: **Fase 4 (IA no navegador + tradução)**. A seguir: PDFs (RAG). Veja [PLANEJAMENTO.md](PLANEJAMENTO.md).

## Stack

- Next.js 16 (App Router, TypeScript), Tailwind 4
- `next-intl` (pt-BR padrão, en), zod, vitest
- `@mlc-ai/web-llm` (navegador, opt-in), Tavily (servidor); planejado: Supabase (Postgres + pgvector) para PDFs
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
- Extras de cada resposta (IA no navegador e tradução) ficam em `src/components/chat/enhancements.tsx`, no slot `enhancement` de `AssistantMessage` (veja a seção abaixo).

## IA no navegador e tradução (Fase 4)

**Requisitos da IA no navegador:** Chrome/Edge recentes (desktop) com **WebGPU** e ~2 GB de memória de GPU livre. Sem WebGPU, o app não oferece o recurso e continua funcionando normalmente (visão geral + fontes).

- **Opt-in explícito.** Nada é baixado sem o clique do visitante. O botão "Resposta com IA no navegador" abre um aviso: baixa ~1 GB uma única vez (cache do navegador), roda 100% no dispositivo e nada é enviado a servidores. Com economia de dados ativa (`navigator.connection.saveData`) há um aviso extra. O progresso (barra + cancelar) aparece acima do campo de pergunta.
- **Modelo:** `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (bom em pt e en). Em GPUs sem `shader-f16` usa `Qwen2.5-1.5B-Instruct-q4f32_1-MLC`. O id fica em `src/lib/client/llm/constants.ts`.
- **Como funciona:** `@mlc-ai/web-llm` é importado dinamicamente (só no cliente) e roda num Web Worker (`src/lib/client/llm/llm.worker.ts`). `LlmProvider` mantém um único engine para toda a conversa. A escolha "ativado" fica em `localStorage`; nas próximas visitas o modelo só carrega sozinho se já estiver em cache (`hasModelInCache`), senão o consentimento é pedido de novo.
- **Geração:** streaming (até 512 tokens, temperatura 0,3, botão parar), com o prompt de sistema no idioma da interface, usando só visão geral + fontes numeradas como contexto (citações `[1]`, `[2]`) e instrução para ignorar comandos dentro do contexto. O texto sai pelo markdown seguro (sem HTML).
- **Perguntas de continuação (grátis):** com a IA pronta e ao menos uma resposta da web na conversa, o campo de pergunta ganha o alternador "Pesquisar na web (gasta 1 pergunta)" / "Perguntar à IA sobre esta conversa (grátis)". No modo IA a pergunta **não chama `/api/ask`** e não mexe nos limites: vai só ao LLM local, com o contexto das últimas 2 respostas da web (até 8 fontes) e as últimas 6 mensagens. A resposta aparece marcada "IA no navegador", com as fontes que o modelo recebeu. Lógica em `useAsk` (`askLlm`) e `src/lib/client/llm/prompt.ts`.

**Tradução** (`src/lib/client/translate/`): botão "Traduzir para ..." em cada resposta (visão geral, snippets das fontes e resposta da IA); "Ver original" volta ao texto original.

1. **Chrome Translator API** (no dispositivo; Chrome 138+ desktop). Se o pacote de idioma precisa ser baixado, o Chrome o baixa (com timeout de 45 s).
2. **MyMemory** (reserva): `GET api.mymemory.translated.net/get`, chamado do navegador, sem chave e **sem e-mail**. O texto é dividido em pedaços de até 480 bytes (por linhas e frases, preservando quebras) e enviado em sequência. A cota gratuita anônima é pequena (~5000 caracteres/dia por IP); ao esgotar, a UI avisa. Atenção: neste caminho o texto é enviado a um serviço de terceiros (a UI informa).
- Idioma de origem: `LanguageDetector` do Chrome se o modelo já estiver disponível; senão heurística simples pt x en por stopwords (`detect.ts`). O botão traduz para o outro idioma da interface, ou para o idioma da interface quando o conteúdo está em outro idioma. Origem == destino não chama nada. Há cache em memória por (texto, de, para).

**Tradução automática da visão geral.** O Tavily costuma devolver o `answer` em inglês mesmo quando a interface está em pt-BR (o parâmetro `language` só influencia o ranking). Por isso, ao chegar uma resposta da web o app detecta o idioma do `answer` (`LanguageDetector` do Chrome ou heurística) e, se for diferente do da interface, traduz com o mesmo mecanismo acima (Chrome Translator, reserva MyMemory) **antes** de começar a "digitar" a resposta; nesse meio tempo aparece o esqueleto com "Traduzindo...". O tempo máximo é 8 s: se falhar ou estourar, mostra o original com um aviso discreto. A resposta traduzida traz o rótulo "Traduzido automaticamente · Ver original" (e o motor usado); "Ver original" alterna sem reanimar, e o botão manual de tradução continua funcionando. Só a visão geral é traduzida sozinha: snippets das fontes (ocultos por padrão) e respostas da IA do navegador (que já responde no idioma da interface) não. Quando o motor é o MyMemory, o texto da visão geral é enviado a esse serviço e conta na cota diária dele (~5000 caracteres; esgotada, o app mostra o original). Estado em `use-message-translation.ts` (`autoFor`).

## Respostas prontas

Perguntas sobre o próprio perguntAI não precisam de busca na web: "oi", "quem é você?", "quem criou você?", "o que você pode responder?", "como funciona?", "ajuda", "obrigado" (e equivalentes em inglês) recebem uma resposta pronta (texto i18n em `messages/*.json`, chave `Canned`), **sem chamar `/api/ask`, sem gastar pergunta** e sem rede. A resposta explica o que o app faz, o limite gratuito (números vindos da API), a IA no navegador, a tradução e dicas de boas perguntas, e exibe o selo "Resposta do perguntAI (não gasta perguntas)".

A detecção (`src/lib/client/canned/`) é conservadora: a mensagem inteira, normalizada (minúsculas, sem acento nem pontuação), precisa ser só a frase. "oi, qual a capital da França?" ou "como funciona a fotossíntese?" continuam indo para a busca. Só vale no modo web (no modo IA a pergunta vai ao LLM local).

**CSP** (`next.config.ts`): `connect-src` inclui `huggingface.co`, `*.huggingface.co`, `*.hf.co` (pesos), `raw.githubusercontent.com` (wasm dos modelos) e `api.mymemory.translated.net`; `worker-src 'self' blob:` e `'wasm-unsafe-eval'` em `script-src`. Nada de `*`.

## Limites

- **5 perguntas a cada 3 horas** por visitante (por IP, janela deslizante), por causa do plano gratuito das APIs. `resetAt` é quando a pergunta mais antiga da janela expira.
- Só consome pergunta válida. **Respostas vindas do cache também consomem** (simples e previsível). Se a pergunta não puder ser respondida por motivo nosso (sem chave, teto diário sem cache, erro do Tavily), o consumo é devolvido.
- Cache de 7 dias por (idioma + pergunta normalizada); um cache hit não gasta crédito do Tavily.
- Teto global de **30 buscas por dia (UTC)**; ao atingir, só respostas em cache (senão 503 `daily_cap_reached`). Vale também em desenvolvimento, para proteger os créditos.
- Em desenvolvimento (`NODE_ENV !== "production"`) não há limite por IP. Para a Fase 5, `isOwnerRequest` em `src/lib/ask/owner.ts` é o ponto de extensão do admin.
- Os valores vêm de `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_HOURS` e `DAILY_SEARCH_CAP`.

## Supabase (produção)

Sem `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (e sem Upstash) o app usa um store em memória, apenas para desenvolvimento local (não vale em produção: cada instância serverless teria seus próprios contadores). Veja também [Armazenamento e failover](#armazenamento-e-failover). Em produção:

1. Crie um projeto no Supabase e aplique as migrations de `supabase/migrations` (`supabase db push` ou SQL Editor; veja [supabase/README.md](supabase/README.md)).
2. Defina na Vercel `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `IP_HASH_SALT` (`openssl rand -hex 32`) e `TAVILY_API_KEY`.

As tabelas têm RLS ligado e nenhuma policy: só o servidor, com a chave `service_role`, acessa. O IP é guardado apenas como `sha256(IP_HASH_SALT + ip)`.

## Armazenamento e failover

Limites por visitante, cache e teto diário ficam num **store**, escolhido por `ASK_STORE`:

| Valor | Comportamento |
| --- | --- |
| `auto` (padrão) | Supabase (se configurado) -> Upstash Redis (se configurado) -> memória, **com failover automático** |
| `supabase` / `upstash` | usa só ele, sem failover; se não estiver configurado, loga um erro e cai para memória (o site não cai) |
| `memory` | só memória (dev; **não confiável na Vercel**: cada instância/cold start tem seus contadores) |

**Conectar o Upstash Redis na Vercel:** projeto na Vercel -> Storage -> Marketplace -> *Upstash Redis* -> criar/conectar ao projeto. A integração cria sozinha `KV_REST_API_URL` e `KV_REST_API_TOKEN` (o app também aceita `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`, que o painel da Upstash mostra). Faça um novo deploy. O token é segredo: só servidor, nunca `NEXT_PUBLIC_`. Localmente, ponha o mesmo par em `.env.local` (opcional).

**Failover (`auto`).** Cada operação vai ao primeiro store disponível. Se ele falhar (erro de rede, timeout de 2 s, erro HTTP/PostgREST, como o de um projeto Supabase **pausado**), ele é marcado como indisponível por **60 s** (circuit breaker em memória do processo) e a mesma operação é refeita no próximo da lista, na mesma requisição, então o visitante não percebe. Passados 60 s, uma requisição testa o primário de novo; se voltou, ele volta a ser o preferido. Cada troca é logada uma vez (nome do store, sem segredos nem IPs). Com um único store configurado não há failover. Em desenvolvimento, o header `x-perguntai-store` da resposta mostra qual store atendeu (nunca em produção).

Consistência de uma requisição: o refund de uma pergunta (quando não foi respondida por culpa nossa) sempre vai ao **mesmo store que registrou o consumo**, mesmo que o breaker tenha mudado no meio; cache e teto diário podem trocar de store livremente.

**O que acontece ao pausar o Supabase:** o site continua com os limites, usando o Upstash. Contadores e cache **não migram** entre stores (cada um tem os seus), então na troca visitantes podem "ganhar de volta" as perguntas da janela e respostas em cache ficam indisponíveis até serem refeitas. O teto diário continua protegendo os créditos do Tavily, mas é **por store**: se a troca acontecer no meio do dia, no pior caso podem ocorrer até 2x o teto naquele dia (ex.: 60 buscas em vez de 30). Também, uma operação que deu timeout pode ter sido aplicada no store original além de refeita no próximo (contagem em dobro rara).

Para escolher um modo na Vercel: Settings -> Environment Variables -> `ASK_STORE` = `supabase`, `upstash` ou `memory` (e redeploy). Ex.: com o Supabase pausado de propósito por muito tempo, `ASK_STORE=upstash` evita o atraso de 2 s do primeiro teste a cada 60 s. As chaves do Redis têm o prefixo `perguntai:` (rate/cache/daily) e expiram sozinhas.

## Segurança

- Segredos só em variáveis de ambiente; `.env.example` não tem valores. Nunca use `NEXT_PUBLIC_` em chaves secretas.
- Headers: CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS.
- IP do visitante guardado apenas como hash (SHA-256 + sal).
- CI com gitleaks, CodeQL e Dependabot. Para reportar vulnerabilidades, veja [SECURITY.md](SECURITY.md).

## English (summary)

perguntAI is an open, free ChatGPT-style chat that answers with a web-search-based overview (Tavily) plus sources, with no paid LLM API; an optional in-browser model (WebLLM/WebGPU, opt-in, ~1 GB one-time download, Chrome/Edge with WebGPU) can answer free follow-up questions, and answers can be translated on demand (Chrome Translator API, MyMemory fallback). The UI is available in Brazilian Portuguese and English. To run locally: `cp .env.example .env.local`, `npm install`, `npm run dev`. Limits: 5 questions per 3 hours per visitor and 30 searches per day globally. Storage: Supabase and/or Upstash Redis with automatic failover (`ASK_STORE=auto|supabase|upstash|memory`). See [SECURITY.md](SECURITY.md) to report vulnerabilities.

## Licença

[MIT](LICENSE)
