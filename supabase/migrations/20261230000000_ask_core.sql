-- perguntAI - Fase 2: rate limit por visitante, cache de respostas e teto diário.
--
-- Acesso SOMENTE pelo servidor (service role). RLS está habilitado em todas as
-- tabelas e NÃO há policies: anon/authenticated não leem nem escrevem nada.
-- As funções são SECURITY DEFINER com search_path vazio e só o service_role
-- pode executá-las.

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table if not exists public.ask_rate_hits (
  id         bigserial primary key,
  ip_hash    text not null,                 -- sha256(salt + ip); nunca o IP em claro
  created_at timestamptz not null default now()
);
create index if not exists ask_rate_hits_ip_created_idx
  on public.ask_rate_hits (ip_hash, created_at);
create index if not exists ask_rate_hits_created_idx
  on public.ask_rate_hits (created_at);

create table if not exists public.ask_cache (
  key        text primary key,              -- sha256(locale + pergunta normalizada)
  locale     text not null,
  payload    jsonb not null,                -- { answer, sources[] }
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists ask_cache_expires_idx on public.ask_cache (expires_at);

create table if not exists public.ask_daily_usage (
  day   date primary key,                   -- dia UTC
  count int not null default 0
);

alter table public.ask_rate_hits   enable row level security;
alter table public.ask_cache       enable row level security;
alter table public.ask_daily_usage enable row level security;
-- (sem policies de propósito: só o service role, que ignora RLS, acessa.)

-- ---------------------------------------------------------------------------
-- Funções atômicas
-- ---------------------------------------------------------------------------

-- Conta os hits da janela deslizante e, se couber, registra mais um.
create or replace function public.ask_consume_rate(
  p_ip_hash text,
  p_max int,
  p_window_hours int
)
returns table (allowed boolean, remaining int, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window interval := make_interval(hours => p_window_hours);
  v_count  int;
  v_oldest timestamptz;
  v_ok     boolean;
begin
  -- Serializa as chamadas do mesmo visitante (evita corrida entre contar e inserir).
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));

  -- Limpeza ocasional de hits fora da janela (de qualquer visitante).
  if random() < 0.05 then
    delete from public.ask_rate_hits where created_at < now() - v_window;
  end if;

  select count(*), min(created_at)
    into v_count, v_oldest
    from public.ask_rate_hits
   where ip_hash = p_ip_hash and created_at > now() - v_window;

  v_ok := v_count < p_max;
  if v_ok then
    insert into public.ask_rate_hits (ip_hash) values (p_ip_hash);
    v_count := v_count + 1;
    v_oldest := coalesce(v_oldest, now());
  end if;

  return query select
    v_ok,
    greatest(p_max - v_count, 0),
    case when v_oldest is null then null else v_oldest + v_window end;
end;
$$;

-- Mesma conta, sem registrar.
create or replace function public.ask_peek_rate(
  p_ip_hash text,
  p_max int,
  p_window_hours int
)
returns table (allowed boolean, remaining int, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window interval := make_interval(hours => p_window_hours);
  v_count  int;
  v_oldest timestamptz;
begin
  select count(*), min(created_at)
    into v_count, v_oldest
    from public.ask_rate_hits
   where ip_hash = p_ip_hash and created_at > now() - v_window;

  return query select
    v_count < p_max,
    greatest(p_max - v_count, 0),
    case when v_oldest is null then null else v_oldest + v_window end;
end;
$$;

-- Desfaz o hit mais recente do visitante (pergunta que não pôde ser respondida).
create or replace function public.ask_refund_rate(p_ip_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  delete from public.ask_rate_hits
   where id = (
     select id from public.ask_rate_hits
      where ip_hash = p_ip_hash
      order by created_at desc, id desc
      limit 1
   );
end;
$$;

-- Incrementa o contador do dia UTC somente se estiver abaixo do teto.
create or replace function public.ask_incr_daily(p_cap int)
returns table (allowed boolean, used int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day   date := (now() at time zone 'utc')::date;
  v_count int;
begin
  insert into public.ask_daily_usage (day, count) values (v_day, 0)
    on conflict (day) do nothing;

  -- O UPDATE condicional trava a linha: concorrentes não ultrapassam o teto.
  update public.ask_daily_usage u
     set count = u.count + 1
   where u.day = v_day and u.count < p_cap
  returning u.count into v_count;

  if found then
    -- Mantém só alguns dias de histórico.
    delete from public.ask_daily_usage where day < v_day - 30;
    return query select true, v_count;
  else
    select u.count into v_count from public.ask_daily_usage u where u.day = v_day;
    return query select false, v_count;
  end if;
end;
$$;

-- Contador do dia UTC atual.
create or replace function public.ask_get_daily()
returns int
language sql
security definer
set search_path = ''
stable
as $$
  select coalesce(
    (select u.count from public.ask_daily_usage u
      where u.day = (now() at time zone 'utc')::date),
    0
  );
$$;

-- Lê do cache (ignora entradas expiradas).
create or replace function public.ask_get_cache(p_key text)
returns jsonb
language sql
security definer
set search_path = ''
stable
as $$
  select c.payload from public.ask_cache c
   where c.key = p_key and c.expires_at > now();
$$;

-- Grava/atualiza uma entrada do cache e limpa as expiradas.
create or replace function public.ask_set_cache(
  p_key text,
  p_locale text,
  p_payload jsonb,
  p_ttl_seconds int
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.ask_cache (key, locale, payload, created_at, expires_at)
  values (p_key, p_locale, p_payload, now(), now() + make_interval(secs => p_ttl_seconds))
  on conflict (key) do update
    set locale = excluded.locale,
        payload = excluded.payload,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at;

  delete from public.ask_cache where expires_at < now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões: somente service_role executa as funções.
-- ---------------------------------------------------------------------------

revoke all on function public.ask_consume_rate(text, int, int) from public, anon, authenticated;
revoke all on function public.ask_peek_rate(text, int, int)    from public, anon, authenticated;
revoke all on function public.ask_refund_rate(text)            from public, anon, authenticated;
revoke all on function public.ask_incr_daily(int)              from public, anon, authenticated;
revoke all on function public.ask_get_daily()                  from public, anon, authenticated;
revoke all on function public.ask_get_cache(text)              from public, anon, authenticated;
revoke all on function public.ask_set_cache(text, text, jsonb, int) from public, anon, authenticated;

grant execute on function public.ask_consume_rate(text, int, int) to service_role;
grant execute on function public.ask_peek_rate(text, int, int)    to service_role;
grant execute on function public.ask_refund_rate(text)            to service_role;
grant execute on function public.ask_incr_daily(int)              to service_role;
grant execute on function public.ask_get_daily()                  to service_role;
grant execute on function public.ask_get_cache(text)              to service_role;
grant execute on function public.ask_set_cache(text, text, jsonb, int) to service_role;

-- As tabelas também não são acessíveis pelas roles públicas da API.
revoke all on table public.ask_rate_hits   from anon, authenticated;
revoke all on table public.ask_cache       from anon, authenticated;
revoke all on table public.ask_daily_usage from anon, authenticated;
revoke all on sequence public.ask_rate_hits_id_seq from anon, authenticated;
