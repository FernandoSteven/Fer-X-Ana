-- Un único valor compartido para todo el diario.
begin;
alter table public.virtual_house
    add column if not exists diary_style smallint not null default 1
    check (diary_style between 1 and 5);
notify pgrst, 'reload schema';
commit;
