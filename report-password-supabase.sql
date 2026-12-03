-- Forward migration for the Report password sign-in pilot. Requires pgcrypto in extensions.
-- Apply through the database migration role. Browser roles cannot use these functions.
begin;
create schema if not exists ntic_report_private;

create table if not exists ntic_report_private.password_credentials (
  account_id text primary key check (account_id <> ''),
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9._@+-]{2,99}$'),
  password_hash text not null,
  updated_at timestamptz not null default statement_timestamp()
);
alter table ntic_report_private.password_credentials enable row level security;
revoke all on ntic_report_private.password_credentials from public, anon, authenticated;

-- Only the authenticated Report backend can link a verified account to a username.
-- This operation never grants roles and never replaces an existing password.
create or replace function public.ntic_report_password_enroll(
  p_account_id text, p_username text, p_password text
) returns void language plpgsql security definer set search_path to '' as $body$
declare
  normalized_username text := lower(btrim(p_username));
begin
  if p_account_id is null or btrim(p_account_id) = '' or normalized_username is null
     or normalized_username !~ '^[a-z0-9][a-z0-9._@+-]{2,99}$' then
    raise exception 'Invalid account or username' using errcode='22023';
  end if;
  if p_password is null or char_length(p_password) < 12 or octet_length(p_password) > 72 then
    raise exception 'Invalid password length' using errcode='22023';
  end if;
  insert into ntic_report_private.password_credentials(account_id,username,password_hash)
    values (p_account_id, normalized_username, extensions.crypt(p_password,extensions.gen_salt('bf',12)));
end;
$body$;

-- The backend must rate-limit login before invoking this function and look up the
-- role using account_id. A username must never be treated as an existing email.
create or replace function public.ntic_report_password_verify(
  p_username text, p_password text
) returns text language sql stable security definer set search_path to '' as $body$
  select case when p_password is not null and char_length(p_password) >= 12
    and octet_length(p_password) <= 72
    and extensions.crypt(p_password, credentials.password_hash) = credentials.password_hash
    then credentials.account_id end
  from ntic_report_private.password_credentials as credentials
  where credentials.username = lower(btrim(p_username));
$body$;
revoke all on function public.ntic_report_password_enroll(text,text,text) from public, anon, authenticated;
revoke all on function public.ntic_report_password_verify(text,text) from public, anon, authenticated;
grant execute on function public.ntic_report_password_enroll(text,text,text) to service_role;
grant execute on function public.ntic_report_password_verify(text,text) to service_role;
commit;
