begin;
alter table public.virtual_house add column if not exists reunion_at timestamptz;
alter table public.shared_pet add column if not exists happiness_as_of timestamptz not null default now();

create or replace function public.current_pet_happiness(points smallint, anchor timestamptz, at_time timestamptz)
returns smallint language sql immutable strict set search_path = '' as $$
    select greatest(0, points - greatest(0, floor(extract(epoch from at_time - anchor) / 7200)))::smallint;
$$;

create or replace function public.pet_stroke_status()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    touched_at timestamptz := statement_timestamp();
    last_touch timestamptz;
    points smallint;
    anchor timestamptz;
    accepted boolean;
begin
    update public.shared_pet
       set happiness = least(100, public.current_pet_happiness(happiness, happiness_as_of, touched_at) + 30),
           last_stroked_at = touched_at, happiness_as_of = touched_at
     where id = 1 and (last_stroked_at is null or last_stroked_at <= touched_at - interval '2 minutes')
     returning happiness, last_stroked_at, happiness_as_of into points, last_touch, anchor;
    accepted := found;
    if not accepted then
        select happiness, last_stroked_at, happiness_as_of into strict points, last_touch, anchor from public.shared_pet where id = 1;
    end if;
    return jsonb_build_object('accepted', accepted, 'happiness', points, 'happiness_as_of', anchor, 'last_stroked_at', last_touch,
        'wait_seconds', greatest(0, ceil(extract(epoch from last_touch + interval '2 minutes' - clock_timestamp()))));
end;
$$;
create or replace function public.reward_pet_answer_happiness()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
    update public.shared_pet
       set happiness = least(100, public.current_pet_happiness(happiness, happiness_as_of, statement_timestamp()) + 10),
           happiness_as_of = statement_timestamp()
     where id = 1;
    return new;
end;
$$;
notify pgrst, 'reload schema';
commit;
