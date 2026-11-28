-- Programa cada flor con su propio minuto aleatorio del día y permite solicitudes simultáneas.
-- Ejecutar después de add-shared-store.sql y add-pet-store-expansion.sql.

begin;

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
    local_now timestamp := timezone('Pacific/Galapagos', now());
    local_day date := local_now::date;
    local_minute integer := extract(hour from local_now)::integer * 60 + extract(minute from local_now)::integer;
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
    if public.garden_flower_hash(p_flower_id, p_day) % 1440 > local_minute then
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

revoke all on function public.water_garden_flower(uuid, date) from public;
grant execute on function public.water_garden_flower(uuid, date) to anon, authenticated;

commit;
