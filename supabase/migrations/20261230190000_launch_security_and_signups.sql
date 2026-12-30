-- Launch: lock down access, label samples, and make studio signups work end to end.
begin;

alter table public.studios
  add column if not exists is_sample boolean not null default false,
  add column if not exists studio_type text,
  add column if not exists owner_id uuid references auth.users(id) on delete set null,
  add column if not exists registration_id integer unique references public.studio_registrations(id) on delete set null;

-- Everything seeded before launch is a sample, except the real signup and the gear hub.
update public.studios set is_sample = true where name not in ('M studios', 'PluggedIn Gear Hub');
update public.studios set studio_type = case when name = 'Jungle Home Studio' then 'home' else 'recording' end
  where studio_type is null and name <> 'PluggedIn Gear Hub';
-- M studios is a real signup: link it, and drop the rating no customer gave.
update public.studios s set registration_id = r.id, rating = null
  from public.studio_registrations r where s.name = 'M studios' and r.studio_name = s.name;
update public.studio_registrations r set status = 'approved'
  from public.studios s where s.registration_id = r.id;

-- Listing text is shown on public pages, so it may not contain markup.
alter table public.studios
  add constraint studios_plain_text check (
    concat_ws(' ', name, location, studio_type) !~ '[<>"`]' and coalesce(description, '') !~ '[<>`]'
    and coalesce(array_to_string(amenities, ' '), '') !~ '[<>"`]'
    and length(name) <= 120 and length(coalesce(description, '')) <= 4000),
  add constraint studios_https_image check (image_url is null or image_url ~ '^https://[^\s"''<>`]+$');
alter table public.equipment
  add constraint equipment_plain_text check (concat_ws(' ', name, brand, model, category, room, description, image_url) !~ '[<>`]') not valid;
alter table public.studio_registrations
  add constraint registrations_size check (
    length(studio_name) between 1 and 120 and length(contact_name) between 1 and 120
    and length(contact_email) <= 254 and contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    and length(city) between 1 and 100 and length(state) between 1 and 100 and length(coalesce(phone, '')) <= 40
    and length(concat_ws('', studio_type, studio_size, hourly_rate, operating_hours, primary_daw, equipment, current_booking, interest_reason, heard_about)) <= 6000) not valid;

alter table public.bookings add constraint bookings_studio_id_fkey foreign key (studio_id) references public.studios(id);
alter table public.availabilities add constraint availabilities_studio_id_fkey foreign key (studio_id) references public.studios(id) on delete cascade;
create index if not exists studios_owner_id_idx on public.studios(owner_id);

-- Helpers ------------------------------------------------------------------
create or replace function public.is_admin() returns boolean language sql stable set search_path = ''
  as $$ select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin', false) $$;

create or replace function public.review_registration(reg_id integer, approve boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.studio_registrations; new_id uuid;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into r from public.studio_registrations where id = reg_id for update;
  if not found then raise exception 'Signup not found'; end if;
  if r.status <> 'pending' then raise exception 'Signup was already reviewed'; end if;
  if approve then
    insert into public.studios (name, location, description, hourly_rate, amenities, studio_type, registration_id, is_sample)
    values (translate(r.studio_name, '<>"`', ''), translate(r.city || ', ' || r.state, '<>"`', ''),
      left(translate(coalesce(r.equipment, ''), '<>`', ''), 4000),
      case when r.hourly_rate ~ '^\d{1,5}(\.\d{1,2})?$' then r.hourly_rate::numeric end,
      case when coalesce(r.primary_daw, '') = '' then '{}'::text[] else string_to_array(translate(r.primary_daw, '<>"`', ''), ', ') end,
      translate(r.studio_type, '<>"`', ''), r.id, false)
    returning id into new_id;
  end if;
  update public.studio_registrations set status = case when approve then 'approved' else 'declined' end where id = reg_id;
  return new_id;
end $$;

-- An account takes over an approved studio only when its email is confirmed and matches the signup.
create or replace function public.claim_my_studios() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.studios s set owner_id = u.id
    from public.studio_registrations r, auth.users u
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
      and s.registration_id = r.id and s.owner_id is null and lower(r.contact_email) = lower(u.email);
  get diagnostics n = row_count; return n;
end $$;

-- New accounts get a profile row; studio owners also get a signup to review.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  begin
    insert into public.users (id, email, full_name) values (new.id, new.email, left(m ->> 'full_name', 200)) on conflict do nothing;
  exception when others then raise warning 'profile row: %', sqlerrm; end;
  if m ->> 'user_type' = 'studio' and coalesce(trim(m ->> 'studio_name'), '') <> '' then
    begin
      insert into public.studio_registrations (studio_name, contact_name, contact_email, phone, city, state, studio_type, primary_daw, heard_about, status)
      values (trim(m ->> 'studio_name'), coalesce(nullif(trim(m ->> 'full_name'), ''), 'Not given'), new.email, m ->> 'phone',
        coalesce(nullif(trim(m ->> 'city'), ''), 'Not given'), coalesce(nullif(trim(m ->> 'state'), ''), 'Not given'),
        coalesce(nullif(m ->> 'studio_type', ''), 'recording'),
        case when jsonb_typeof(m -> 'amenities') = 'array' then (select string_agg(v, ', ') from jsonb_array_elements_text(m -> 'amenities') v) end,
        m ->> 'referral', 'pending');
    exception when others then raise warning 'studio signup: %', sqlerrm; end;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into public.users (id, email, full_name)
  select id, email, raw_user_meta_data ->> 'full_name' from auth.users on conflict do nothing;

revoke all on function public.is_admin(), public.review_registration(integer, boolean), public.claim_my_studios(), public.handle_new_user() from public, anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.review_registration(integer, boolean), public.claim_my_studios() to authenticated;

-- Access rules -------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['availabilities','bookings','conversation_participants','conversations','equipment','messages','payouts','studio_registrations','studios','users'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select on public.studios, public.equipment, public.availabilities to anon, authenticated;
grant update (name, location, description, hourly_rate, amenities, image_url, studio_type, is_active) on public.studios to authenticated;
create policy "Public reads active studios" on public.studios for select using (is_active is not false or owner_id = (select auth.uid()) or public.is_admin());
create policy "Owners edit their studio" on public.studios for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin()) with check (owner_id = (select auth.uid()) or public.is_admin());

grant insert, update, delete on public.equipment, public.availabilities to authenticated;
create policy "Public reads equipment" on public.equipment for select using (true);
create policy "Owners add equipment" on public.equipment for insert to authenticated
  with check (studio_id = (select auth.uid())::text or studio_id in (select id::text from public.studios where owner_id = (select auth.uid())) or public.is_admin());
create policy "Owners edit equipment" on public.equipment for update to authenticated
  using (studio_id = (select auth.uid())::text or studio_id in (select id::text from public.studios where owner_id = (select auth.uid())) or public.is_admin())
  with check (studio_id = (select auth.uid())::text or studio_id in (select id::text from public.studios where owner_id = (select auth.uid())) or public.is_admin());
create policy "Owners remove equipment" on public.equipment for delete to authenticated
  using (studio_id = (select auth.uid())::text or studio_id in (select id::text from public.studios where owner_id = (select auth.uid())) or public.is_admin());

create policy "Public reads availability" on public.availabilities for select using (true);
create policy "Owners add availability" on public.availabilities for insert to authenticated with check (studio_id in (select id from public.studios where owner_id = (select auth.uid())));
create policy "Owners edit availability" on public.availabilities for update to authenticated using (studio_id in (select id from public.studios where owner_id = (select auth.uid()))) with check (studio_id in (select id from public.studios where owner_id = (select auth.uid())));
create policy "Owners remove availability" on public.availabilities for delete to authenticated using (studio_id in (select id from public.studios where owner_id = (select auth.uid())));

grant insert (studio_name, contact_name, contact_email, phone, city, state, studio_type, studio_size, hourly_rate, operating_hours, primary_daw, equipment, current_booking, interest_reason, heard_about, status) on public.studio_registrations to anon, authenticated;
grant usage on sequence public.studio_registrations_id_seq to anon, authenticated;
grant select on public.studio_registrations to authenticated;
create policy "Anyone can submit a studio" on public.studio_registrations for insert to anon, authenticated with check (status = 'pending');
create policy "Admins read signups" on public.studio_registrations for select to authenticated using (public.is_admin());

grant select on public.bookings to authenticated;
grant insert (studio_id, user_id, booking_date, start_time, end_time, status) on public.bookings to authenticated;
grant update (status) on public.bookings to authenticated;
create policy "Guests and hosts read bookings" on public.bookings for select to authenticated
  using (user_id = (select auth.uid()) or studio_id in (select id from public.studios where owner_id = (select auth.uid())) or public.is_admin());
create policy "Guests request bookings" on public.bookings for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending' and studio_id in (select id from public.studios where not is_sample and is_active is not false));
create policy "Hosts answer bookings" on public.bookings for update to authenticated
  using (studio_id in (select id from public.studios where owner_id = (select auth.uid()))) with check (studio_id in (select id from public.studios where owner_id = (select auth.uid())));

grant select on public.users to authenticated;
grant update (full_name, avatar_url) on public.users to authenticated;
create policy "People read their own profile" on public.users for select to authenticated using (id = (select auth.uid()) or public.is_admin());
create policy "People edit their own profile" on public.users for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select on public.payouts to authenticated;
create policy "Owners read payouts" on public.payouts for select to authenticated using (studio_id in (select id from public.studios where owner_id = (select auth.uid())) or public.is_admin());
-- conversations, participants and messages stay closed: the site does not use them yet.

-- Studio photos ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('studio-pictures', 'studio-pictures', true, 5242880, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy "Owners upload studio photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'studio-pictures' and split_part(name, '/', 1) in (select 'studio-' || id::text from public.studios where owner_id = (select auth.uid())));

commit;
