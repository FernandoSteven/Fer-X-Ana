-- Nuevos trajes, accesorios gratis y de tienda, escenarios comprables
-- y solicitudes de riego compartidas que llegan de una en una a horas aleatorias.

begin;

alter table public.shared_pet drop constraint if exists shared_pet_outfit_check;
alter table public.shared_pet add constraint shared_pet_outfit_check check (outfit in (
    'none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown',
    'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou',
    'moon-pajamas', 'royal-cape', 'adventurer', 'cloud-hoodie', 'strawberry-picnic',
    'astronaut', 'moon-wizard', 'barista', 'detective'
));

alter table public.shared_pet drop constraint if exists shared_pet_accessory_check;
alter table public.shared_pet add constraint shared_pet_accessory_check check (accessory in (
    'none', 'heart-glasses', 'flower-crown', 'star-scarf', 'heart-chain', 'xo-chain',
    'six-seven-collar', 'moon-pendant', 'strawberry-bandana', 'pearl-collar'
));

alter table public.shared_pet drop constraint if exists shared_pet_scene_check;
alter table public.shared_pet add constraint shared_pet_scene_check check (scene in (
    'garden', 'beach', 'forest', 'sunset', 'clouds', 'cafe', 'flower-field',
    'aurora', 'cherry-blossom', 'underwater', 'starry-night', 'rainy-window'
));

alter table public.shared_store
    add column if not exists water_request_flower_id uuid,
    add column if not exists water_request_at timestamptz;

create or replace function public.garden_water_request()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    request_flower_id uuid;
    request_at timestamptz;
    selected_flower public.garden_flowers%rowtype;
    replacement_flower_id uuid;
    local_day date := timezone('Pacific/Galapagos', now())::date;
    tomorrow_start timestamptz := ((timezone('Pacific/Galapagos', now())::date + 1)::timestamp at time zone 'Pacific/Galapagos');
begin
    insert into public.shared_store (id) values (1) on conflict (id) do nothing;
    select water_request_flower_id, water_request_at
        into request_flower_id, request_at
    from public.shared_store
    where id = 1
    for update;

    if request_flower_id is not null then
        select * into selected_flower
        from public.garden_flowers
        where id = request_flower_id;
        if not found
           or selected_flower.removed_at is not null
           or (selected_flower.watered_on = local_day and request_at <= now()) then
            request_flower_id := null;
            request_at := null;
        end if;
    end if;

    if request_flower_id is null or request_at is null then
        select id into replacement_flower_id
        from public.garden_flowers
        where removed_at is null and watered_on is distinct from local_day
        order by random()
        limit 1;

        if replacement_flower_id is not null then
            request_flower_id := replacement_flower_id;
            request_at := now() + interval '5 minutes' + random() * interval '2 hours 55 minutes';
        else
            select id into replacement_flower_id
            from public.garden_flowers
            where removed_at is null
            order by random()
            limit 1;

            if replacement_flower_id is not null then
                request_flower_id := replacement_flower_id;
                request_at := tomorrow_start + random() * interval '23 hours';
            end if;
        end if;

        update public.shared_store
        set water_request_flower_id = request_flower_id,
            water_request_at = request_at,
            updated_at = now()
        where id = 1;
    end if;

    return jsonb_build_object('flower_id', request_flower_id, 'available_at', request_at);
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
    request_flower_id uuid;
    request_at timestamptz;
    next_flower_id uuid;
    next_request_at timestamptz;
    local_day date := timezone('Pacific/Galapagos', now())::date;
    tomorrow_start timestamptz := ((timezone('Pacific/Galapagos', now())::date + 1)::timestamp at time zone 'Pacific/Galapagos');
begin
    if p_day is distinct from local_day then
        raise exception 'El riego solo se puede reclamar para el día actual';
    end if;

    insert into public.shared_store (id) values (1) on conflict (id) do nothing;
    select water_request_flower_id, water_request_at
        into request_flower_id, request_at
    from public.shared_store
    where id = 1
    for update;

    if request_flower_id is distinct from p_flower_id or request_at is null or request_at > now() then
        raise exception 'Esta flor todavía no pide agua; otra llegará en un ratito';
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

    update public.garden_flowers
    set watered_on = p_day
    where id = p_flower_id
    returning * into updated_flower;

    select id into next_flower_id
    from public.garden_flowers
    where removed_at is null and watered_on is distinct from p_day
    order by random()
    limit 1;

    if next_flower_id is not null then
        next_request_at := now() + interval '20 minutes' + random() * interval '2 hours 40 minutes';
    else
        select id into next_flower_id
        from public.garden_flowers
        where removed_at is null
        order by random()
        limit 1;
        if next_flower_id is not null then
            next_request_at := tomorrow_start + random() * interval '23 hours';
        end if;
    end if;

    update public.shared_store
    set coins = coins + 1,
        water_request_flower_id = next_flower_id,
        water_request_at = next_request_at,
        updated_at = now()
    where id = 1
    returning coins into updated_coins;

    return jsonb_build_object(
        'flower', to_jsonb(updated_flower),
        'coins', updated_coins,
        'flower_id', next_flower_id,
        'available_at', next_request_at
    );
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
        when 'outfit:cloud-hoodie' then item_price := 13; item_kind := 'outfit'; item_value := 'cloud-hoodie';
        when 'outfit:strawberry-picnic' then item_price := 16; item_kind := 'outfit'; item_value := 'strawberry-picnic';
        when 'outfit:astronaut' then item_price := 24; item_kind := 'outfit'; item_value := 'astronaut';
        when 'outfit:moon-wizard' then item_price := 22; item_kind := 'outfit'; item_value := 'moon-wizard';
        when 'outfit:barista' then item_price := 18; item_kind := 'outfit'; item_value := 'barista';
        when 'outfit:detective' then item_price := 20; item_kind := 'outfit'; item_value := 'detective';
        when 'accessory:heart-glasses' then item_price := 8; item_kind := 'accessory'; item_value := 'heart-glasses';
        when 'accessory:flower-crown' then item_price := 9; item_kind := 'accessory'; item_value := 'flower-crown';
        when 'accessory:star-scarf' then item_price := 7; item_kind := 'accessory'; item_value := 'star-scarf';
        when 'accessory:heart-chain' then item_price := 0; item_kind := 'accessory'; item_value := 'heart-chain';
        when 'accessory:xo-chain' then item_price := 14; item_kind := 'accessory'; item_value := 'xo-chain';
        when 'accessory:six-seven-collar' then item_price := 11; item_kind := 'accessory'; item_value := 'six-seven-collar';
        when 'accessory:moon-pendant' then item_price := 10; item_kind := 'accessory'; item_value := 'moon-pendant';
        when 'accessory:strawberry-bandana' then item_price := 9; item_kind := 'accessory'; item_value := 'strawberry-bandana';
        when 'accessory:pearl-collar' then item_price := 12; item_kind := 'accessory'; item_value := 'pearl-collar';
        when 'scene:aurora' then item_price := 24; item_kind := 'scene'; item_value := 'aurora';
        when 'scene:cherry-blossom' then item_price := 18; item_kind := 'scene'; item_value := 'cherry-blossom';
        when 'scene:underwater' then item_price := 22; item_kind := 'scene'; item_value := 'underwater';
        when 'scene:starry-night' then item_price := 17; item_kind := 'scene'; item_value := 'starry-night';
        when 'scene:rainy-window' then item_price := 16; item_kind := 'scene'; item_value := 'rainy-window';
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
    elsif item_kind = 'scene' then
        update public.shared_pet set scene = item_value where id = 1;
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

revoke all on function public.garden_water_request() from public;
revoke all on function public.water_garden_flower(uuid, date) from public;
revoke all on function public.purchase_store_item(text) from public;
grant execute on function public.garden_water_request() to anon, authenticated;
grant execute on function public.water_garden_flower(uuid, date) to anon, authenticated;
grant execute on function public.purchase_store_item(text) to anon, authenticated;

commit;
