begin;
create schema if not exists fer_media_internal;
revoke all on schema fer_media_internal from public, anon, authenticated;
create table if not exists fer_media_internal.traffic_days (
  day date primary key,
  reserved_bytes bigint not null check (reserved_bytes >= 0)
);
alter table fer_media_internal.traffic_days enable row level security;
create or replace function public.reserve_media_bytes(access_key text, requested_bucket text, requested_path text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'UTC')::date;
  object_bytes bigint;
  used_bytes bigint;
begin
  if access_key is null or encode(sha256(convert_to(access_key, 'UTF8')), 'hex') <> 'f3d53487db2bdae85f4653c43bfe80cc36864c944d7bb0bd6108ea7841fc3261' then
    raise insufficient_privilege;
  end if;
  if requested_bucket not in ('shared-memories','shared-gallery') then return -1; end if;
  select (o.metadata->>'size')::bigint into object_bytes from storage.objects o
    where o.bucket_id = requested_bucket and o.name = requested_path;
  if object_bytes is null or object_bytes < 1 or object_bytes > 52428800 then return -1; end if;
  perform pg_advisory_xact_lock(367823901);
  delete from fer_media_internal.traffic_days where day < today - 31;
  select coalesce(sum(reserved_bytes),0) into used_bytes from fer_media_internal.traffic_days;
  if used_bytes + object_bytes > 3200000000 then return 0; end if;
  insert into fer_media_internal.traffic_days(day,reserved_bytes) values(today,object_bytes)
    on conflict(day) do update set reserved_bytes=fer_media_internal.traffic_days.reserved_bytes+excluded.reserved_bytes;
  return object_bytes;
end;
$$;
revoke all on function public.reserve_media_bytes(text,text,text) from public, authenticated;
grant execute on function public.reserve_media_bytes(text,text,text) to anon;
commit;