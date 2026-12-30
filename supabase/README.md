# Supabase (perguntAI)

Migrations em `migrations/`. As tabelas de rate limit/cache/teto diário só são acessadas pelo **servidor** com a chave `service_role` (RLS ligado, sem policies).

## Aplicar

Opção A, CLI:

```bash
npx supabase login
npx supabase link --project-ref <ref-do-seu-projeto>
npx supabase db push
```

Opção B, painel: abra **SQL Editor** no projeto Supabase, cole o conteúdo de cada arquivo de `migrations/` (em ordem) e execute.

## Variáveis (Vercel / `.env.local`)

| Variável | Onde pegar | Secreta? |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings > API | não |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings > API (`service_role`) | **SIM** |
| `IP_HASH_SALT` | `openssl rand -hex 32` | **SIM** |

Nunca coloque a `service_role` em variável com prefixo `NEXT_PUBLIC_`.
Sem essas variáveis o app usa um store em memória (apenas desenvolvimento local).
