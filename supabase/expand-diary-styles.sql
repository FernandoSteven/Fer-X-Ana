begin;
alter table public.virtual_house
    drop constraint if exists virtual_house_diary_style_check,
    add constraint virtual_house_diary_style_check check (diary_style between 1 and 7);
commit;
