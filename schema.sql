-- Stammbaum Familie Klein – Datenbankschema (Supabase / Postgres)
-- Enthält keine Personendaten. Die Tabellen liegen im Schema "stammbaum", das
-- nicht über die API erreichbar ist. Der Zugriff läuft nur über die Funktionen
-- public.stb_*, die einen Familien- oder Verwaltungscode verlangen.

create schema if not exists stammbaum;
revoke all on schema stammbaum from public, anon, authenticated;

create table if not exists stammbaum.config (
  key text primary key,
  value text not null
);
create table if not exists stammbaum.persons (
  id text primary key check (id ~ '^[a-z0-9-]{2,60}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
create table if not exists stammbaum.notes (
  id bigint generated always as identity primary key,
  person_id text not null,
  author text not null check (char_length(author) between 1 and 60),
  body text not null check (char_length(body) between 1 and 4000),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notes_person_idx on stammbaum.notes (person_id);
create table if not exists stammbaum.suggestions (
  id bigint generated always as identity primary key,
  person_id text,
  author text not null check (char_length(author) between 1 and 60),
  body text not null check (char_length(body) between 1 and 4000),
  status text not null default 'offen' check (status in ('offen','uebernommen','abgelehnt')),
  admin_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create table if not exists stammbaum.attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);

alter table stammbaum.config enable row level security;
alter table stammbaum.persons enable row level security;
alter table stammbaum.notes enable row level security;
alter table stammbaum.suggestions enable row level security;
alter table stammbaum.attempts enable row level security;
revoke all on all tables in schema stammbaum from public, anon, authenticated;

-- Rolle zu einem Code ermitteln.
-- Die Codes sind lange Zufallscodes; gespeichert wird nur "salz$sha256(salz:code)".
-- Bewusst kein bcrypt und keine Wartezeit: Die Datenbank wird mit anderen Anwendungen geteilt,
-- und eine teure Prüfung ließe sich von außen als Lastangriff missbrauchen.
-- Fehlversuche werden (gedeckelt) mitgezählt, damit die Verwaltung sie sieht.
create or replace function stammbaum.hash_code(p_salt text, p_code text)
returns text language sql immutable set search_path = '' as $$
  select pg_catalog.encode(extensions.digest(p_salt || ':' || p_code, 'sha256'), 'hex')
$$;
revoke all on function stammbaum.hash_code(text, text) from public, anon, authenticated;

create or replace function stammbaum.role_of(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v text; v_fails int;
begin
  if p_code is null or char_length(p_code) < 10 or char_length(p_code) > 100 then
    return null;
  end if;
  select value into v from stammbaum.config where key = 'admin_hash';
  if v is not null and stammbaum.hash_code(pg_catalog.split_part(v, '$', 1), p_code) = pg_catalog.split_part(v, '$', 2) then return 'admin'; end if;
  select value into v from stammbaum.config where key = 'family_hash';
  if v is not null and stammbaum.hash_code(pg_catalog.split_part(v, '$', 1), p_code) = pg_catalog.split_part(v, '$', 2) then return 'familie'; end if;
  select count(*) into v_fails from stammbaum.attempts where at > pg_catalog.now() - interval '15 minutes';
  if v_fails < 200 then
    delete from stammbaum.attempts where at < pg_catalog.now() - interval '1 day';
    insert into stammbaum.attempts default values;
  end if;
  return null;
end $$;
revoke all on function stammbaum.role_of(text) from public, anon, authenticated;

create or replace function stammbaum.deny(p_role text)
returns jsonb language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object('ok', false, 'error', 'code')
$$;
revoke all on function stammbaum.deny(text) from public, anon, authenticated;

-- Baum und Notizen laden
create or replace function public.stb_get_tree(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code);
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  return pg_catalog.jsonb_build_object(
    'ok', true, 'role', v_role,
    'persons', coalesce((select pg_catalog.jsonb_agg(p.data || pg_catalog.jsonb_build_object('id', p.id) order by p.id) from stammbaum.persons p), '[]'::jsonb),
    'notes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', n.id, 'person_id', n.person_id, 'author', n.author, 'body', n.body, 'created_at', n.created_at) order by n.created_at desc)
                       from stammbaum.notes n where not n.hidden), '[]'::jsonb));
end $$;

-- Notiz oder Anekdote hinzufügen (sofort sichtbar)
create or replace function public.stb_add_note(p_code text, p_person text, p_author text, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code); v_recent int; v_id bigint;
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  p_author := pg_catalog.btrim(coalesce(p_author, '')); p_body := pg_catalog.btrim(coalesce(p_body, ''));
  if char_length(p_author) not between 1 and 60 or char_length(p_body) not between 1 and 4000 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  if not exists (select 1 from stammbaum.persons where id = p_person) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'person');
  end if;
  select count(*) into v_recent from stammbaum.notes where created_at > pg_catalog.now() - interval '1 hour';
  if v_recent >= 40 then return pg_catalog.jsonb_build_object('ok', false, 'error', 'zuviele'); end if;
  insert into stammbaum.notes (person_id, author, body) values (p_person, p_author, p_body) returning id into v_id;
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Korrektur oder Ergänzung vorschlagen (geht an die Verwaltung)
create or replace function public.stb_suggest(p_code text, p_person text, p_author text, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code); v_recent int;
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  p_author := pg_catalog.btrim(coalesce(p_author, '')); p_body := pg_catalog.btrim(coalesce(p_body, ''));
  if char_length(p_author) not between 1 and 60 or char_length(p_body) not between 1 and 4000 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  if p_person is not null and not exists (select 1 from stammbaum.persons where id = p_person) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'person');
  end if;
  select count(*) into v_recent from stammbaum.suggestions where created_at > pg_catalog.now() - interval '1 hour';
  if v_recent >= 40 then return pg_catalog.jsonb_build_object('ok', false, 'error', 'zuviele'); end if;
  insert into stammbaum.suggestions (person_id, author, body) values (p_person, p_author, p_body);
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- Verwaltung: Vorschläge und alle Notizen
create or replace function public.stb_admin_list(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  return pg_catalog.jsonb_build_object('ok', true,
    'suggestions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.created_at desc) from stammbaum.suggestions s), '[]'::jsonb),
    'notes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(n) order by n.created_at desc) from stammbaum.notes n), '[]'::jsonb),
    'failed_24h', (select count(*) from stammbaum.attempts));
end $$;

create or replace function public.stb_admin_resolve(p_code text, p_id bigint, p_status text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  if p_status not in ('offen','uebernommen','abgelehnt') then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  update stammbaum.suggestions set status = p_status, admin_note = pg_catalog.left(p_note, 1000),
    resolved_at = case when p_status = 'offen' then null else pg_catalog.now() end where id = p_id;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

create or replace function public.stb_admin_hide_note(p_code text, p_id bigint, p_hidden boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  update stammbaum.notes set hidden = coalesce(p_hidden, true) where id = p_id;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- Verwaltung: Person anlegen oder ändern
create or replace function public.stb_admin_save_person(p_code text, p_id text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  if p_id is null or p_id !~ '^[a-z0-9-]{2,60}$' or p_data is null or pg_catalog.jsonb_typeof(p_data) <> 'object'
     or char_length(p_data::text) > 20000 or coalesce(p_data->>'name', '') = '' then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  insert into stammbaum.persons (id, data) values (p_id, p_data - 'id')
  on conflict (id) do update set data = excluded.data, updated_at = pg_catalog.now();
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

create or replace function public.stb_admin_delete_person(p_code text, p_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  delete from stammbaum.persons where id = p_id;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- Verwaltung: Codes ändern (p_which: 'family' oder 'admin')
create or replace function public.stb_admin_set_code(p_code text, p_which text, p_new text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_salt text := pg_catalog.encode(extensions.gen_random_bytes(16), 'hex');
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  if p_which not in ('family','admin') or p_new is null or char_length(p_new) not between 16 and 100 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  insert into stammbaum.config (key, value) values (p_which || '_hash', v_salt || '$' || stammbaum.hash_code(v_salt, p_new))
  on conflict (key) do update set value = excluded.value;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

revoke all on function public.stb_get_tree(text), public.stb_add_note(text,text,text,text),
  public.stb_suggest(text,text,text,text), public.stb_admin_list(text),
  public.stb_admin_resolve(text,bigint,text,text), public.stb_admin_hide_note(text,bigint,boolean),
  public.stb_admin_save_person(text,text,jsonb), public.stb_admin_delete_person(text,text),
  public.stb_admin_set_code(text,text,text) from public;
grant execute on function public.stb_get_tree(text), public.stb_add_note(text,text,text,text),
  public.stb_suggest(text,text,text,text), public.stb_admin_list(text),
  public.stb_admin_resolve(text,bigint,text,text), public.stb_admin_hide_note(text,bigint,boolean),
  public.stb_admin_save_person(text,text,jsonb), public.stb_admin_delete_person(text,text),
  public.stb_admin_set_code(text,text,text) to anon, authenticated;
