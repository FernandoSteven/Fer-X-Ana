begin;

alter table public.shared_pet
    add column if not exists scene text not null default 'garden';

alter table public.shared_pet
    drop constraint if exists shared_pet_outfit_check;

alter table public.shared_pet
    add constraint shared_pet_outfit_check
        check (outfit in ('none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown', 'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou'));

alter table public.shared_pet
    drop constraint if exists shared_pet_scene_check;

update public.shared_pet set scene = 'sunset' where scene = 'space';

alter table public.shared_pet
    add constraint shared_pet_scene_check
        check (scene in ('garden', 'beach', 'forest', 'sunset', 'clouds', 'cafe', 'flower-field'));

commit;
