-- Nuevas funciones compartidas: jardín, casa, reacciones y escenarios del cachorro.
-- Ejecuta este archivo una vez en Supabase > SQL Editor después de las migraciones
-- de diario, galería y mascota que ya usa la página.

begin;

-- El perro conserva peso ilimitado; solo añadimos la fecha para el ejercicio diario.
alter table public.shared_pet
    add column if not exists last_exercised_on date,
    add column if not exists weight_updated_on date;

update public.shared_pet
set weight_updated_on = coalesce(last_fed_on, current_date)
where weight_updated_on is null;

alter table public.shared_pet
    alter column weight_kg type numeric using weight_kg::numeric,
    alter column weight_updated_on set default current_date,
    alter column weight_updated_on set not null,
    drop constraint if exists shared_pet_weight_check;

-- Agrega el atardecer y conserva los atuendos compartidos ya creados.
alter table public.shared_pet drop constraint if exists shared_pet_outfit_check;
alter table public.shared_pet
    add constraint shared_pet_outfit_check
    check (outfit in ('none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown', 'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou'));

alter table public.shared_pet add column if not exists scene text not null default 'garden';
alter table public.shared_pet drop constraint if exists shared_pet_scene_check;
update public.shared_pet set scene = 'sunset' where scene = 'space';
alter table public.shared_pet
    add constraint shared_pet_scene_check
    check (scene in ('garden', 'beach', 'forest', 'sunset', 'clouds', 'cafe', 'flower-field'));

-- Reacciones acumuladas del diario.
alter table public.memories
    add column if not exists reactions jsonb not null default '{}'::jsonb;
alter table public.memories drop constraint if exists memories_reactions_object_check;
alter table public.memories
    add constraint memories_reactions_object_check check (jsonb_typeof(reactions) = 'object');
grant update (reactions) on table public.memories to anon, authenticated;

create or replace function public.add_diary_reaction(p_memory_id uuid, p_emoji text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    updated_reactions jsonb;
begin
    if p_emoji is null or p_emoji not in ('🤍', '🥰', '😂', '🥺', '🌷') then
        raise exception 'Reacción no permitida';
    end if;

    update public.memories
    set reactions = jsonb_set(
        coalesce(reactions, '{}'::jsonb),
        array[p_emoji],
        to_jsonb(coalesce((reactions ->> p_emoji)::integer, 0) + 1),
        true
    )
    where id = p_memory_id and kind = 'diary'
    returning reactions into updated_reactions;

    if updated_reactions is null then
        raise exception 'No se encontró el registro del diario';
    end if;
    return updated_reactions;
end;
$$;
revoke all on function public.add_diary_reaction(uuid, text) from public;
grant execute on function public.add_diary_reaction(uuid, text) to anon, authenticated;

-- Una flor compartida por cada entrada del diario. Retirarla es reversible.
create table if not exists public.garden_flowers (
    id uuid primary key default gen_random_uuid(),
    memory_id uuid not null unique references public.memories(id) on delete cascade,
    color text not null,
    created_at timestamptz not null default now(),
    removed_at timestamptz,
    constraint garden_flower_color_check check (color ~ '^#[0-9a-fA-F]{6}$')
);

alter table public.garden_flowers enable row level security;
revoke all on table public.garden_flowers from public, anon, authenticated;
grant select, update on table public.garden_flowers to anon, authenticated;
drop policy if exists "Anyone can read shared garden flowers" on public.garden_flowers;
create policy "Anyone can read shared garden flowers"
    on public.garden_flowers for select to anon, authenticated using (true);
drop policy if exists "Anyone can remove or restore shared flowers" on public.garden_flowers;
create policy "Anyone can remove or restore shared flowers"
    on public.garden_flowers for update to anon, authenticated using (true) with check (true);

create or replace function public.plant_diary_flower()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    flower_colors text[] := array['#e783a8', '#f1c75b', '#a98add', '#f29a72', '#83c6ac', '#ed8d9f', '#83b7df', '#c49358'];
    color_index integer;
begin
    if new.kind = 'diary' then
        color_index := 1 + (get_byte(decode(substr(md5(new.id::text), 1, 2), 'hex'), 0) % array_length(flower_colors, 1));
        insert into public.garden_flowers (memory_id, color)
        values (new.id, flower_colors[color_index])
        on conflict (memory_id) do nothing;
    end if;
    return new;
end;
$$;

drop trigger if exists plant_flower_after_diary_entry on public.memories;
create trigger plant_flower_after_diary_entry
after insert on public.memories
for each row execute function public.plant_diary_flower();

insert into public.garden_flowers (memory_id, color)
select m.id, flower_colors.colors[1 + (get_byte(decode(substr(md5(m.id::text), 1, 2), 'hex'), 0) % array_length(flower_colors.colors, 1))]
from public.memories as m
cross join (select array['#e783a8', '#f1c75b', '#a98add', '#f29a72', '#83c6ac', '#ed8d9f', '#83b7df', '#c49358']::text[] as colors) as flower_colors
where m.kind = 'diary'
on conflict (memory_id) do nothing;

-- Casa compartida con tres pisos que se desbloquean por decoración.
create table if not exists public.virtual_house (
    id smallint primary key default 1 check (id = 1),
    decorations jsonb not null default '{}'::jsonb,
    riddle_solved boolean not null default false,
    luxury_unlocked boolean not null default false,
    updated_at timestamptz not null default now()
);
alter table public.virtual_house add column if not exists luxury_unlocked boolean not null default false;
insert into public.virtual_house (id) values (1) on conflict (id) do nothing;
alter table public.virtual_house enable row level security;
revoke all on table public.virtual_house from public, anon, authenticated;
grant select, update on table public.virtual_house to anon, authenticated;
drop policy if exists "Anyone can read the shared virtual house" on public.virtual_house;
create policy "Anyone can read the shared virtual house"
    on public.virtual_house for select to anon, authenticated using (true);
drop policy if exists "Anyone can decorate the shared virtual house" on public.virtual_house;
create policy "Anyone can decorate the shared virtual house"
    on public.virtual_house for update to anon, authenticated using (true) with check (true);

commit;
