-- Geschuetzte Namen, bestaetigte Duos, Geist des Tages, Tagessieger
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.players (name_key text primary key, code_hash text not null, created_at timestamptz not null default now());
create index players_code on private.players (code_hash);
create table private.duo_pending (name_key text, partner_key text, mode smallint, boss smallint, score integer, sec integer, created_at timestamptz not null default now(),
  primary key (name_key, partner_key));
alter table private.players enable row level security;
alter table private.duo_pending enable row level security;
create table public.ghosts (day integer primary key, name text not null, score integer not null, sec integer not null,
  data text not null check (char_length(data) <= 60000 and data ~ '^[0-9A-Za-z:;_-]+$'));
alter table public.ghosts enable row level security;
create policy "ghosts are public" on public.ghosts for select to anon, authenticated using (true);
revoke all on public.ghosts from anon, authenticated;
grant select on public.ghosts to anon, authenticated;
create view public.daily_winners with (security_invoker = true) as
  select distinct on (day) day, name, score, sec from public.scores where mode = 4 order by day, score desc, sec, created_at;
revoke all on public.daily_winners from anon, authenticated;
grant select on public.daily_winners to anon, authenticated;

-- true = Name gehoert diesem Code (oder war frei und gehoert ihm jetzt)
create function private.own_name(p_name text, p_code text) returns boolean language plpgsql set search_path = '' as $$
declare v_key text := lower(btrim(coalesce(p_name, ''))); v_hash text; v_have text;
begin
  if btrim(coalesce(p_name, '')) !~ '^[[:alnum:] _.-]{2,14}$' then raise exception 'bad name'; end if;
  if coalesce(p_code, '') !~ '^[2-9A-HJ-NP-Z]{10}$' then raise exception 'bad code'; end if;
  v_hash := encode(sha256(convert_to('boss-run:' || p_code, 'UTF8')), 'hex');
  select code_hash into v_have from private.players where name_key = v_key;
  if found then return v_have = v_hash; end if;
  if (select count(*) from private.players where created_at > now() - interval '1 minute') >= 30 then raise exception 'too many names'; end if;
  -- Namen ohne Laeufe wieder freigeben, hoechstens 5 Namen je Code
  delete from private.players p where p.code_hash = v_hash and not exists (select 1 from public.scores s where lower(s.name) = p.name_key or lower(s.partner) = p.name_key);
  if (select count(*) from private.players where code_hash = v_hash) >= 5 then raise exception 'too many own names'; end if;
  insert into private.players (name_key, code_hash) values (v_key, v_hash) on conflict (name_key) do nothing;
  return exists (select 1 from private.players where name_key = v_key and code_hash = v_hash);
end $$;
revoke execute on function private.own_name(text, text) from public;

create function public.claim_name(p_name text, p_code text) returns boolean language sql security definer set search_path = '' as $$ select private.own_name(p_name, p_code) $$;
revoke execute on function public.claim_name(text, text) from public;
grant execute on function public.claim_name(text, text) to anon, authenticated;

-- 'ok' = gespeichert, 'taken' = Name gehoert jemand anderem, 'wait' = Duo wartet auf die Bestaetigung des Partners
create function public.submit_run(p_mode int, p_boss int, p_day int, p_name text, p_code text, p_partner text, p_score int, p_sec int, p_ghost text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, '')); v_partner text := btrim(coalesce(p_partner, '')); v_a text; v_b text;
  v_now timestamp := now() at time zone 'Europe/Berlin'; v_best public.scores;
begin
  if p_mode is null or p_boss is null or p_score is null or p_sec is null then raise exception 'missing value'; end if;
  if v_partner !~ '^[[:alnum:] _.-]{0,14}$' then raise exception 'bad name'; end if;
  if p_mode in (3, 8) then if char_length(v_partner) < 2 or lower(v_partner) = lower(v_name) then raise exception 'partner missing'; end if; else v_partner := ''; end if;
  if p_mode = 4 then
    if p_boss <> 1 or p_day is null or p_day not in (to_char(v_now, 'YYYYMMDD')::int, to_char(v_now - interval '30 minutes', 'YYYYMMDD')::int) then raise exception 'bad day'; end if;
  else p_day := 0; end if;
  if p_mode not between 1 and 10 or p_boss not between 1 and 20 or p_score <= (p_boss - 1) * 1000 or p_score > 200000 or p_sec not between 1 and 7200
    or p_sec < 2 * (p_score / 1000 - (p_boss - 1)) then raise exception 'bad score'; end if;
  if not private.own_name(v_name, p_code) then return 'taken'; end if;
  if (select count(*) from public.scores where created_at > now() - interval '1 minute') >= 60 then raise exception 'too many scores'; end if;
  if v_partner <> '' then -- zaehlt erst, wenn beide denselben Lauf mit ihrem eigenen Code melden
    v_a := least(lower(v_name), lower(v_partner)); v_b := greatest(lower(v_name), lower(v_partner));
    perform pg_advisory_xact_lock(hashtext(v_a || '|' || v_b));
    delete from private.duo_pending where created_at < now() - interval '10 minutes';
    delete from private.duo_pending d where d.name_key = lower(v_partner) and d.partner_key = lower(v_name) and d.mode = p_mode and d.boss = p_boss and d.score = p_score and d.sec = p_sec;
    if not found then
      insert into private.duo_pending as d (name_key, partner_key, mode, boss, score, sec) values (lower(v_name), lower(v_partner), p_mode, p_boss, p_score, p_sec)
      on conflict (name_key, partner_key) do update set mode = excluded.mode, boss = excluded.boss, score = excluded.score, sec = excluded.sec, created_at = now();
      return 'wait';
    end if;
    if lower(v_name) <> v_a then v_a := v_name; v_name := v_partner; v_partner := v_a; end if;
  end if;
  insert into public.scores as s (mode, boss, day, name, partner, score, sec)
  values (p_mode, p_boss, p_day, v_name, v_partner, p_score, p_sec)
  on conflict (mode, boss, day, lower(name), lower(partner)) do update
    set score = excluded.score, sec = excluded.sec, name = excluded.name, partner = excluded.partner, created_at = now()
    where excluded.score > s.score or (excluded.score = s.score and excluded.sec < s.sec);
  if p_mode = 4 and p_ghost is not null and char_length(p_ghost) <= 60000 and p_ghost ~ '^[0-9A-Za-z:;_-]+$' then
    select * into v_best from public.scores where mode = 4 and day = p_day order by score desc, sec, created_at limit 1;
    if lower(v_best.name) = lower(v_name) and v_best.score = p_score and v_best.sec = p_sec then
      insert into public.ghosts as g (day, name, score, sec, data) values (p_day, v_name, p_score, p_sec, p_ghost)
      on conflict (day) do update set name = excluded.name, score = excluded.score, sec = excluded.sec, data = excluded.data
        where excluded.score > g.score or (excluded.score = g.score and excluded.sec < g.sec);
      delete from public.ghosts where day < to_char(v_now - interval '2 days', 'YYYYMMDD')::int;
    end if;
  end if;
  return 'ok';
end $$;
revoke execute on function public.submit_run(int, int, int, text, text, text, int, int, text) from public;
grant execute on function public.submit_run(int, int, int, text, text, text, int, int, text) to anon, authenticated;

-- Alter Weg ohne Namensschutz faellt weg
drop function public.submit_score(int, int, int, text, text, int, int);
