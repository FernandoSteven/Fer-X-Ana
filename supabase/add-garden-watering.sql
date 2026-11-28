-- Permite que el riego diario de las flores se comparta entre visitantes.
-- Ejecuta este archivo una vez después de add-virtual-garden-house.sql.

begin;

alter table public.garden_flowers
    add column if not exists watered_on date;

commit;
