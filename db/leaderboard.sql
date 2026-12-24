-- Oeffentliches Leaderboard. Lesen darf jeder, schreiben geht nur ueber submit_score (prueft die Werte).
create table public.scores (
  id bigint generated always as identity primary key,
  mode smallint not null check (mode between 1 and 10),
  boss smallint not null check (boss between 1 and 20),
  day integer not null default 0,
  name text not null check (char_length(name) between 2 and 14),
  partner text not null default '' check (char_length(partner) <= 14),
  score integer not null check (score between 0 and 200000),
  sec integer not null check (sec between 1 and 7200),
  created_at timestamptz not null default now()
);
create unique index scores_player on public.scores (mode, boss, day, lower(name), lower(partner));
create index scores_top on public.scores (mode, boss, day, score desc, sec);
create index scores_recent on public.scores (created_at);
alter table public.scores enable row level security;
create policy "scores are public" on public.scores for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.scores from anon, authenticated;
grant select on public.scores to anon, authenticated;

create function public.submit_score(p_mode int, p_boss int, p_day int, p_name text, p_partner text, p_score int, p_sec int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, '')); v_partner text := btrim(coalesce(p_partner, ''));
  v_now timestamp := now() at time zone 'Europe/Berlin';
begin
  if p_mode is null or p_boss is null or p_score is null or p_sec is null then raise exception 'missing value'; end if;
  if v_name !~ '^[[:alnum:] _.-]{2,14}$' or v_partner !~ '^[[:alnum:] _.-]{0,14}$' then raise exception 'bad name'; end if;
  if p_mode in (3, 8) then if v_partner = '' then raise exception 'partner missing'; end if; else v_partner := ''; end if;
  if p_mode = 4 then
    if p_boss <> 1 or p_day is null or p_day not in (to_char(v_now, 'YYYYMMDD')::int, to_char(v_now - interval '1 day', 'YYYYMMDD')::int) then raise exception 'bad day'; end if;
  else p_day := 0; end if;
  if p_score <= (p_boss - 1) * 1000 or p_sec < 2 * (p_score / 1000 - (p_boss - 1)) then raise exception 'bad score'; end if;
  if (select count(*) from public.scores where created_at > now() - interval '1 minute') >= 60 then raise exception 'too many scores'; end if;
  insert into public.scores as s (mode, boss, day, name, partner, score, sec)
  values (p_mode, p_boss, p_day, v_name, v_partner, p_score, p_sec)
  on conflict (mode, boss, day, lower(name), lower(partner)) do update
    set score = excluded.score, sec = excluded.sec, name = excluded.name, partner = excluded.partner, created_at = now()
    where excluded.score > s.score or (excluded.score = s.score and excluded.sec < s.sec);
end $$;
revoke execute on function public.submit_score(int, int, int, text, text, int, int) from public;
grant execute on function public.submit_score(int, int, int, text, text, int, int) to anon, authenticated;
