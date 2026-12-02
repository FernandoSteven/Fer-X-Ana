begin;

-- Conservar la felicidad que muestra la regla anterior al cambiar el ritmo.
update public.shared_pet
   set happiness = public.current_pet_happiness(happiness, happiness_as_of, now()),
       happiness_as_of = now()
 where id = 1 and public.current_pet_happiness(100::smallint, now() - interval '1 hour', now()) = 100;

create or replace function public.current_pet_happiness(points smallint, anchor timestamptz, at_time timestamptz)
returns smallint language sql immutable strict set search_path = '' as $$
    select greatest(0, points - 10 * greatest(0, floor(extract(epoch from at_time - anchor) / 3600)))::smallint;
$$;
commit;
