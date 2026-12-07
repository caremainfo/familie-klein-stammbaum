-- Stammbaum – Erweiterung "Fotos" (nach schema.sql ausführen; enthält keine Daten und keine Codes).
-- Fotos werden im Browser verkleinert und als JPEG gespeichert. Sichtbar nur mit Familien-Code.
-- Kann gefahrlos mehrfach ausgeführt werden.

create table if not exists stammbaum.photos (
  id bigint generated always as identity primary key,
  person_id text not null,
  author text not null check (char_length(author) between 1 and 60),
  caption text not null default '' check (char_length(caption) <= 300),
  data bytea not null check (octet_length(data) between 100 and 600000),
  thumb bytea not null check (octet_length(thumb) between 100 and 40000),
  is_portrait boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists photos_person_idx on stammbaum.photos (person_id);
alter table stammbaum.photos enable row level security;
revoke all on stammbaum.photos from public, anon, authenticated;

create or replace function stammbaum.b64(p bytea)
returns text language sql immutable set search_path = '' as $$
  select pg_catalog.replace(pg_catalog.encode(p, 'base64'), E'\n', '')
$$;
revoke all on function stammbaum.b64(bytea) from public, anon, authenticated;

-- Baum laden: wie bisher, zusätzlich Foto-Liste (ohne Bilddaten) und Porträt-Vorschaubilder
create or replace function public.stb_get_tree(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code);
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  return pg_catalog.jsonb_build_object(
    'ok', true, 'role', v_role,
    'persons', coalesce((select pg_catalog.jsonb_agg(p.data || pg_catalog.jsonb_build_object('id', p.id) order by p.id) from stammbaum.persons p), '[]'::jsonb),
    'notes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', n.id, 'person_id', n.person_id, 'author', n.author, 'body', n.body, 'created_at', n.created_at) order by n.created_at desc)
                       from stammbaum.notes n where not n.hidden), '[]'::jsonb),
    'photos', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', f.id, 'person_id', f.person_id, 'author', f.author, 'caption', f.caption, 'is_portrait', f.is_portrait, 'created_at', f.created_at) order by f.created_at desc)
                        from stammbaum.photos f where not f.hidden), '[]'::jsonb),
    'portraits', coalesce((select pg_catalog.jsonb_object_agg(f.person_id, stammbaum.b64(f.thumb))
                           from stammbaum.photos f where f.is_portrait and not f.hidden), '{}'::jsonb));
end $$;

-- Foto hinzufügen (sofort sichtbar). p_data und p_thumb sind JPEG-Daten in Base64.
create or replace function public.stb_add_photo(p_code text, p_person text, p_author text, p_caption text, p_data text, p_thumb text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code); v_data bytea; v_thumb bytea; v_n int; v_bytes bigint; v_recent int; v_id bigint; v_first boolean;
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  p_author := pg_catalog.btrim(coalesce(p_author, '')); p_caption := pg_catalog.btrim(coalesce(p_caption, ''));
  if char_length(p_author) not between 1 and 60 or char_length(p_caption) > 300
     or p_data is null or char_length(p_data) > 820000 or p_thumb is null or char_length(p_thumb) > 56000 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  if not exists (select 1 from stammbaum.persons where id = p_person) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'person');
  end if;
  begin
    v_data := pg_catalog.decode(p_data, 'base64'); v_thumb := pg_catalog.decode(p_thumb, 'base64');
  exception when others then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'bild');
  end;
  -- nur JPEG (beginnt mit FF D8 FF)
  if pg_catalog.substring(v_data, 1, 3) <> '\xffd8ff'::bytea or pg_catalog.substring(v_thumb, 1, 3) <> '\xffd8ff'::bytea
     or pg_catalog.octet_length(v_data) not between 100 and 600000 or pg_catalog.octet_length(v_thumb) not between 100 and 40000 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'bild');
  end if;
  select count(*), coalesce(sum(pg_catalog.octet_length(data)), 0) into v_n, v_bytes from stammbaum.photos;
  if v_n >= 300 or v_bytes >= 100000000 then return pg_catalog.jsonb_build_object('ok', false, 'error', 'voll'); end if;
  select count(*) into v_recent from stammbaum.photos where created_at > pg_catalog.now() - interval '1 hour';
  if v_recent >= 30 then return pg_catalog.jsonb_build_object('ok', false, 'error', 'zuviele'); end if;
  v_first := not exists (select 1 from stammbaum.photos where person_id = p_person and is_portrait and not hidden);
  insert into stammbaum.photos (person_id, author, caption, data, thumb, is_portrait)
  values (p_person, p_author, p_caption, v_data, v_thumb, v_first) returning id into v_id;
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Fotos einer Person: Liste mit kleinen Vorschaubildern
create or replace function public.stb_get_photos(p_code text, p_person text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code);
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'photos',
    coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', f.id, 'author', f.author, 'caption', f.caption, 'is_portrait', f.is_portrait, 'created_at', f.created_at, 'thumb', stammbaum.b64(f.thumb)) order by f.is_portrait desc, f.created_at)
              from stammbaum.photos f where f.person_id = p_person and not f.hidden), '[]'::jsonb));
end $$;

-- Ein Foto in voller Größe
create or replace function public.stb_get_photo(p_code text, p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := stammbaum.role_of(p_code); v_data text;
begin
  if v_role is null then return stammbaum.deny(v_role); end if;
  select stammbaum.b64(f.data) into v_data from stammbaum.photos f where f.id = p_id and (not f.hidden or v_role = 'admin');
  if v_data is null then return pg_catalog.jsonb_build_object('ok', false, 'error', 'bild'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'data', v_data);
end $$;

-- Verwaltung: Liste um Fotos ergänzt
create or replace function public.stb_admin_list(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  return pg_catalog.jsonb_build_object('ok', true,
    'suggestions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.created_at desc) from stammbaum.suggestions s), '[]'::jsonb),
    'notes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(n) order by n.created_at desc) from stammbaum.notes n), '[]'::jsonb),
    'photos', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', f.id, 'person_id', f.person_id, 'author', f.author, 'caption', f.caption, 'is_portrait', f.is_portrait, 'hidden', f.hidden, 'created_at', f.created_at, 'thumb', stammbaum.b64(f.thumb)) order by f.created_at desc) from stammbaum.photos f), '[]'::jsonb),
    'photo_bytes', (select coalesce(sum(pg_catalog.octet_length(data)), 0) from stammbaum.photos),
    'failed_24h', (select count(*) from stammbaum.attempts));
end $$;

-- Verwaltung: Foto ausblenden, zeigen, als Porträt setzen oder löschen
create or replace function public.stb_admin_photo(p_code text, p_id bigint, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_person text;
begin
  if stammbaum.role_of(p_code) is distinct from 'admin' then return stammbaum.deny(null); end if;
  select person_id into v_person from stammbaum.photos where id = p_id;
  if v_person is null then return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe'); end if;
  if p_action = 'hide' then update stammbaum.photos set hidden = true where id = p_id;
  elsif p_action = 'show' then update stammbaum.photos set hidden = false where id = p_id;
  elsif p_action = 'portrait' then
    update stammbaum.photos set is_portrait = (id = p_id) where person_id = v_person;
  elsif p_action = 'delete' then delete from stammbaum.photos where id = p_id;
  else return pg_catalog.jsonb_build_object('ok', false, 'error', 'eingabe');
  end if;
  -- hat die Person kein sichtbares Bild im Baum mehr, rückt das älteste sichtbare Foto nach
  if not exists (select 1 from stammbaum.photos where person_id = v_person and is_portrait and not hidden) then
    update stammbaum.photos set is_portrait = coalesce(id = (select min(id) from stammbaum.photos where person_id = v_person and not hidden), false)
    where person_id = v_person;
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

revoke all on function public.stb_add_photo(text,text,text,text,text,text), public.stb_get_photos(text,text),
  public.stb_get_photo(text,bigint), public.stb_admin_photo(text,bigint,text) from public;
grant execute on function public.stb_add_photo(text,text,text,text,text,text), public.stb_get_photos(text,text),
  public.stb_get_photo(text,bigint), public.stb_admin_photo(text,bigint,text) to anon, authenticated;
