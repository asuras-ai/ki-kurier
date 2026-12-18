begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$')
);
create table public.best_scores (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  driving_ms bigint not null check (driving_ms > 0),
  collisions integer not null check (collisions >= 0),
  total_ms bigint not null check (total_ms = driving_ms + collisions::bigint * 3000 and total_ms <= 86400000),
  achieved_at timestamptz not null default now()
);
create table public.login_attempts (
  key text primary key,
  attempts integer not null,
  started_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
alter table public.best_scores enable row level security;
alter table public.login_attempts enable row level security;
revoke all on public.profiles, public.best_scores, public.login_attempts from anon, authenticated;

create function public.is_work_email(value text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(value ~* '^[^@[:space:]]+@carexpert[.]de$', false)
$$;

create function public.before_user_created(event jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if not public.is_work_email(event->'user'->>'email') then
    return jsonb_build_object('error', jsonb_build_object('http_code',400,'message','Nur @carexpert.de ist erlaubt.'));
  end if;
  if not coalesce(lower(trim(event->'user'->'user_metadata'->>'username')) ~ '^[a-z0-9_]{3,24}$', false) then
    return jsonb_build_object('error', jsonb_build_object('http_code',400,'message','Benutzername: 3-24 Buchstaben, Ziffern oder Unterstriche.'));
  end if;
  return '{}'::jsonb;
end $$;

create function public.guard_work_email() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_work_email(new.email) then
    raise exception 'Nur @carexpert.de ist erlaubt.';
  end if;
  return new;
end $$;
create trigger carexpert_email before insert or update of email on auth.users
for each row execute function public.guard_work_email();

create function public.create_player() returns trigger
language plpgsql security definer set search_path = '' as $$
declare name text := lower(trim(new.raw_user_meta_data->>'username'));
begin
  if not coalesce(name ~ '^[a-z0-9_]{3,24}$', false) then
    raise exception 'Benutzername: 3-24 Buchstaben, Ziffern oder Unterstriche.';
  end if;
  insert into public.profiles(id,username) values (new.id,name);
  return new;
end $$;
create trigger carexpert_player after insert on auth.users
for each row execute function public.create_player();

create function public.require_player() returns uuid
language plpgsql security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  if player is null or not exists (
    select 1 from auth.users u join public.profiles p on p.id=u.id
    where u.id=player and u.email_confirmed_at is not null and public.is_work_email(u.email)
  ) then
    raise exception 'Bestaetigtes carexpert-Konto erforderlich.' using errcode='42501';
  end if;
  return player;
end $$;

create function public.submit_score(p_driving_ms bigint, p_collisions integer)
returns table(total_ms bigint, improved boolean)
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := public.require_player();
  score bigint;
  changed integer;
begin
  if p_driving_ms is null or p_collisions is null or p_driving_ms <= 0
     or p_driving_ms > 86400000 or p_collisions < 0 or p_collisions > 28800 then
    raise exception 'Ungueltige Fahrzeit oder Strafzeit.' using errcode='22023';
  end if;
  score := p_driving_ms + p_collisions::bigint * 3000;
  if score > 86400000 then
    raise exception 'Ungueltige Fahrzeit oder Strafzeit.' using errcode='22023';
  end if;
  insert into public.best_scores as b(user_id,driving_ms,collisions,total_ms)
    values (player,p_driving_ms,p_collisions,score)
    on conflict (user_id) do update
    set driving_ms=excluded.driving_ms, collisions=excluded.collisions,
        total_ms=excluded.total_ms, achieved_at=now()
    where excluded.total_ms < b.total_ms;
  get diagnostics changed = row_count;
  return query select b.total_ms, changed=1 from public.best_scores b where b.user_id=player;
end $$;

create function public.get_leaderboard()
returns table(rank bigint, username text, total_ms bigint, achieved_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_player();
  return query
    select rank() over (order by b.total_ms), p.username, b.total_ms, b.achieved_at
    from public.best_scores b join public.profiles p on p.id=b.user_id
    join auth.users u on u.id=p.id
    where u.email_confirmed_at is not null and public.is_work_email(u.email)
    order by b.total_ms, b.achieved_at, p.username;
end $$;

create function public.resolve_login_email(p_username text) returns text
language sql security definer set search_path = '' as $$
  select u.email from auth.users u join public.profiles p on p.id=u.id
  where p.username=p_username and public.is_work_email(u.email)
$$;

create function public.consume_login_attempt(p_key text, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare count integer;
begin
  if length(p_key) > 128 or p_key is null or p_limit not between 1 and 100 then
    raise exception 'Invalid rate limit parameters';
  end if;
  delete from public.login_attempts where started_at < now()-interval '15 minutes';
  insert into public.login_attempts as a(key,attempts) values (p_key,1)
    on conflict (key) do update set attempts=least(a.attempts+1,p_limit+1)
    returning attempts into count;
  return count <= p_limit;
end $$;

revoke all on function public.is_work_email(text) from public,anon,authenticated;
revoke all on function public.before_user_created(jsonb) from public,anon,authenticated;
revoke all on function public.guard_work_email() from public,anon,authenticated;
revoke all on function public.create_player() from public,anon,authenticated;
revoke all on function public.require_player() from public,anon,authenticated;
revoke all on function public.submit_score(bigint,integer) from public,anon,authenticated;
revoke all on function public.get_leaderboard() from public,anon,authenticated;
revoke all on function public.resolve_login_email(text) from public,anon,authenticated;
revoke all on function public.consume_login_attempt(text,integer) from public,anon,authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.is_work_email(text), public.before_user_created(jsonb),
  public.guard_work_email() to supabase_auth_admin;
grant execute on function public.submit_score(bigint,integer), public.get_leaderboard() to authenticated;
grant execute on function public.resolve_login_email(text), public.consume_login_attempt(text,integer) to service_role;
commit;
