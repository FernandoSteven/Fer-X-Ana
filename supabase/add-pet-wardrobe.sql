-- Ampliación del vestuario. Ejecutar después de add-pet-store-expansion.sql.
begin;

alter table public.shared_pet drop constraint if exists shared_pet_outfit_check;
alter table public.shared_pet add constraint shared_pet_outfit_check check (outfit in (
    'none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown',
    'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou',
    'moon-pajamas', 'royal-cape', 'adventurer', 'cloud-hoodie', 'strawberry-picnic',
    'astronaut', 'moon-wizard', 'barista', 'detective', 'mathematician', 'manga-rage', 'santa-claus'
));

alter table public.shared_pet drop constraint if exists shared_pet_accessory_check;
alter table public.shared_pet add constraint shared_pet_accessory_check check (accessory in (
    'none', 'heart-glasses', 'flower-crown', 'star-scarf', 'heart-chain', 'xo-chain',
    'six-seven-collar', 'moon-pendant', 'strawberry-bandana', 'pearl-collar',
    'reindeer-antlers', 'starlight-headphones', 'love-letter', 'butterfly-clip',
    'pilot-goggles', 'cherry-bells', 'santa-hat'
));

alter table public.shared_pet drop constraint if exists shared_pet_scene_check;
alter table public.shared_pet add constraint shared_pet_scene_check check (scene in (
    'garden', 'beach', 'forest', 'sunset', 'clouds', 'cafe', 'flower-field',
    'aurora', 'cherry-blossom', 'underwater', 'starry-night', 'rainy-window', 'snow-village'
));

create or replace function public.purchase_store_item(p_item_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    item_price integer;
    item_kind text := split_part(p_item_id, ':', 1);
    item_value text := split_part(p_item_id, ':', 2);
    current_coins integer;
    current_items text[];
begin
    item_price := case p_item_id
        when 'outfit:santa-claus' then 14
        when 'accessory:santa-hat' then 8
        when 'scene:snow-village' then 16
        when 'outfit:mathematician' then 18
        when 'outfit:manga-rage' then 20
        when 'accessory:reindeer-antlers' then 12
        when 'accessory:starlight-headphones' then 15
        when 'accessory:love-letter' then 8
        when 'accessory:butterfly-clip' then 9
        when 'accessory:pilot-goggles' then 13
        when 'accessory:cherry-bells' then 7
        when 'outfit:moon-pajamas' then 12
        when 'outfit:royal-cape' then 16
        when 'outfit:adventurer' then 14
        when 'outfit:cloud-hoodie' then 13
        when 'outfit:strawberry-picnic' then 16
        when 'outfit:astronaut' then 24
        when 'outfit:moon-wizard' then 22
        when 'outfit:barista' then 18
        when 'outfit:detective' then 20
        when 'accessory:heart-glasses' then 8
        when 'accessory:flower-crown' then 9
        when 'accessory:star-scarf' then 7
        when 'accessory:heart-chain' then 0
        when 'accessory:xo-chain' then 14
        when 'accessory:six-seven-collar' then 11
        when 'accessory:moon-pendant' then 10
        when 'accessory:strawberry-bandana' then 9
        when 'accessory:pearl-collar' then 12
        when 'scene:aurora' then 24
        when 'scene:cherry-blossom' then 18
        when 'scene:underwater' then 22
        when 'scene:starry-night' then 17
        when 'scene:rainy-window' then 16
        when 'food:portion' then 2
        when 'decor:rose-arch' then 18
        when 'decor:moon-lamp' then 14
        when 'decor:heart-piano' then 20
        when 'decor:wishing-well' then 16
    end;
    if item_price is null then
        raise exception 'Ese artículo no está disponible en la tienda';
    end if;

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

revoke all on function public.purchase_store_item(text) from public;
grant execute on function public.purchase_store_item(text) to anon, authenticated;
commit;
