begin;
alter table public.shared_pet add column if not exists last_stroked_at timestamptz;

create or replace function public.pet_stroke_status()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    touched_at timestamptz := statement_timestamp();
    last_touch timestamptz;
    points smallint;
    accepted boolean;
begin
    update public.shared_pet
       set happiness = least(100, happiness + 30), last_stroked_at = touched_at
     where id = 1 and (last_stroked_at is null or last_stroked_at <= touched_at - interval '2 minutes')
     returning happiness, last_stroked_at into points, last_touch;
    accepted := found;
    if not accepted then
        select happiness, last_stroked_at into strict points, last_touch from public.shared_pet where id = 1;
    end if;
    return jsonb_build_object('accepted', accepted, 'happiness', points, 'last_stroked_at', last_touch,
        'wait_seconds', greatest(0, ceil(extract(epoch from last_touch + interval '2 minutes' - clock_timestamp()))));
end;
$$;
revoke all on function public.pet_stroke_status() from public;
grant execute on function public.pet_stroke_status() to anon, authenticated;

-- Las pestañas abiertas con la versión anterior comparten el mismo tiempo de espera.
create or replace function public.stroke_shared_pet()
returns smallint language sql security invoker set search_path = '' as $$
    select (public.pet_stroke_status()->>'happiness')::smallint;
$$;
notify pgrst, 'reload schema';
commit;
