begin;
alter table public.shared_pet add column if not exists happiness smallint not null default 0 check (happiness between 0 and 100);

create or replace function public.stroke_shared_pet()
returns smallint language plpgsql security invoker set search_path = '' as $$
declare result smallint;
begin
    update public.shared_pet set happiness = least(100, happiness + 50)
        where id = 1 and happiness < 100 returning happiness into result;
    if not found then select happiness into result from public.shared_pet where id = 1; end if;
    return result;
end;
$$;
revoke all on function public.stroke_shared_pet() from public;
grant execute on function public.stroke_shared_pet() to anon, authenticated;

create or replace function public.reward_pet_answer_happiness()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
    update public.shared_pet set happiness = least(100, happiness + 10) where id = 1 and happiness < 100;
    return new;
end;
$$;
revoke all on function public.reward_pet_answer_happiness() from public, anon, authenticated;
drop trigger if exists pet_answer_happiness on public.pet_answer_history;
create trigger pet_answer_happiness after insert on public.pet_answer_history
    for each row execute function public.reward_pet_answer_happiness();
notify pgrst, 'reload schema';
commit;
