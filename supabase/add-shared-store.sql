-- Monedas compartidas, tienda y accesorios comprables para la mascota.
-- Ejecuta este archivo después de add-garden-watering.sql.

begin;

alter table public.shared_pet add column if not exists accessory text not null default 'none';

alter table public.shared_pet drop constraint if exists shared_pet_outfit_check;
alter table public.shared_pet
    add constraint shared_pet_outfit_check check (outfit in (
        'none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown',
        'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou',
        'moon-pajamas', 'royal-cape', 'adventurer'
    ));

alter table public.shared_pet drop constraint if exists shared_pet_accessory_check;
alter table public.shared_pet
    add constraint shared_pet_accessory_check check (accessory in ('none', 'heart-glasses', 'flower-crown', 'star-scarf'));

create table if not exists public.shared_store (
    id smallint primary key default 1 check (id = 1),
    coins integer not null default 0 check (coins >= 0),
    items text[] not null default '{}',
    updated_at timestamptz not null default now()
);

insert into public.shared_store (id) values (1) on conflict (id) do nothing;

alter table public.shared_store enable row level security;
revoke all on table public.shared_store from public, anon, authenticated;
grant select on table public.shared_store to anon, authenticated;
drop policy if exists "Anyone can read the shared store" on public.shared_store;
create policy "Anyone can read the shared store"
    on public.shared_store for select to anon, authenticated using (true);

-- Solo se puede cambiar la pala; el riego pasa por una función atómica que también acredita la moneda.
revoke update on table public.garden_flowers from anon, authenticated;
grant update (removed_at) on table public.garden_flowers to anon, authenticated;

create or replace function public.garden_flower_hash(p_flower_id uuid, p_day date)
returns bigint
language plpgsql
immutable
set search_path = public
as $$
declare
    hash_value bigint := 2166136261;
    input_bytes bytea := convert_to(p_flower_id::text || ':' || p_day::text, 'UTF8');
    byte_index integer;
begin
    for byte_index in 0..length(input_bytes) - 1 loop
        hash_value := (hash_value # get_byte(input_bytes, byte_index)) * 16777619;
        hash_value := hash_value % 4294967296;
    end loop;
    return hash_value;
end;
$$;

create or replace function public.water_garden_flower(p_flower_id uuid, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    selected_flower public.garden_flowers%rowtype;
    updated_flower public.garden_flowers%rowtype;
    updated_coins integer;
    local_day date := timezone('Pacific/Galapagos', now())::date;
    available_count integer;
    due_count integer;
    fallback_flower uuid;
begin
    if p_day is distinct from local_day then
        raise exception 'El riego solo se puede reclamar para el día actual';
    end if;

    select * into selected_flower
    from public.garden_flowers
    where id = p_flower_id
    for update;

    if not found or selected_flower.removed_at is not null then
        raise exception 'Esta flor ya no está en el jardín';
    end if;
    if selected_flower.watered_on = p_day then
        raise exception 'Esta flor ya recibió agua hoy';
    end if;

    select count(*) into available_count
    from public.garden_flowers
    where removed_at is null and watered_on is distinct from p_day;
    select count(*) into due_count
    from public.garden_flowers
    where removed_at is null
      and watered_on is distinct from p_day
      and public.garden_flower_hash(id, p_day) % 100 < 30;

    if due_count = 0 and available_count > 0 then
        select id into fallback_flower
        from public.garden_flowers
        where removed_at is null and watered_on is distinct from p_day
        order by created_at asc, id asc
        offset ((p_day - date '1970-01-01') % available_count)
        limit 1;
        if fallback_flower is distinct from p_flower_id then
            raise exception 'Esta flor todavía no pide agua';
        end if;
    elsif public.garden_flower_hash(p_flower_id, p_day) % 100 >= 30 then
        raise exception 'Esta flor todavía no pide agua';
    end if;

    update public.garden_flowers
    set watered_on = p_day
    where id = p_flower_id
    returning * into updated_flower;

    insert into public.shared_store (id) values (1) on conflict (id) do nothing;
    update public.shared_store
    set coins = coins + 1, updated_at = now()
    where id = 1
    returning coins into updated_coins;

    return jsonb_build_object('flower', to_jsonb(updated_flower), 'coins', updated_coins);
end;
$$;

create or replace function public.purchase_store_item(p_item_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    item_price integer;
    item_kind text;
    item_value text;
    current_coins integer;
    current_items text[];
begin
    case p_item_id
        when 'outfit:moon-pajamas' then item_price := 12; item_kind := 'outfit'; item_value := 'moon-pajamas';
        when 'outfit:royal-cape' then item_price := 16; item_kind := 'outfit'; item_value := 'royal-cape';
        when 'outfit:adventurer' then item_price := 14; item_kind := 'outfit'; item_value := 'adventurer';
        when 'accessory:heart-glasses' then item_price := 8; item_kind := 'accessory'; item_value := 'heart-glasses';
        when 'accessory:flower-crown' then item_price := 9; item_kind := 'accessory'; item_value := 'flower-crown';
        when 'accessory:star-scarf' then item_price := 7; item_kind := 'accessory'; item_value := 'star-scarf';
        when 'food:portion' then item_price := 2; item_kind := 'food'; item_value := 'portion';
        when 'decor:rose-arch' then item_price := 18; item_kind := 'decor'; item_value := 'rose-arch';
        when 'decor:moon-lamp' then item_price := 14; item_kind := 'decor'; item_value := 'moon-lamp';
        when 'decor:heart-piano' then item_price := 20; item_kind := 'decor'; item_value := 'heart-piano';
        when 'decor:wishing-well' then item_price := 16; item_kind := 'decor'; item_value := 'wishing-well';
        else raise exception 'Ese artículo no está disponible en la tienda';
    end case;

    insert into public.shared_store (id) values (1) on conflict (id) do nothing;
    select coins, items into current_coins, current_items
    from public.shared_store
    where id = 1
    for update;

    if item_kind <> 'food' and p_item_id = any(current_items) then
        raise exception 'Este tesoro ya está en su bolsita';
    end if;
    if current_coins < item_price then
        raise exception 'Todavía no tienen suficientes monedas';
    end if;

    if item_kind = 'food' then
        update public.shared_pet set food_count = food_count + 1 where id = 1;
        if not found then raise exception 'No se encontró la mascota compartida'; end if;
    elsif item_kind = 'outfit' then
        update public.shared_pet set outfit = item_value where id = 1;
        if not found then raise exception 'No se encontró la mascota compartida'; end if;
    elsif item_kind = 'accessory' then
        update public.shared_pet set accessory = item_value where id = 1;
        if not found then raise exception 'No se encontró la mascota compartida'; end if;
    end if;

    update public.shared_store
    set coins = coins - item_price,
        items = case when item_kind = 'food' then items else array_append(items, p_item_id) end,
        updated_at = now()
    where id = 1
    returning coins, items into current_coins, current_items;

    return jsonb_build_object('coins', current_coins, 'items', to_jsonb(current_items), 'item', p_item_id);
end;
$$;

revoke all on function public.water_garden_flower(uuid, date) from public;
revoke all on function public.purchase_store_item(text) from public;
revoke all on function public.garden_flower_hash(uuid, date) from public;
grant execute on function public.water_garden_flower(uuid, date) to anon, authenticated;
grant execute on function public.purchase_store_item(text) to anon, authenticated;
grant execute on function public.garden_flower_hash(uuid, date) to anon, authenticated;

commit;
