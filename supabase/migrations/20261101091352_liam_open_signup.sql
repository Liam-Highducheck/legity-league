-- Open signup: an invite code is now optional. With a code the new user joins that group as before; without one
-- they get a profile and no group, and can join or start one from the app. (A bad code still fails the signup.)

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := nullif(btrim(new.raw_user_meta_data ->> 'invite_code'), '');
  v_name text;
  v_full text := left(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), 80);
begin
  v_name := left(
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      split_part(new.email, '@', 1)
    ),
    40
  );

  insert into public.profiles (id, display_name, full_name)
  values (new.id, v_name, v_full);

  if v_code is not null then
    perform private.redeem_invite(new.id, v_code);
  end if;

  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;
