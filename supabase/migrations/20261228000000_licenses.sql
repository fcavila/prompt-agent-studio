-- Licenses of the governance module. Only the two edge functions reach this.
-- No name, address or readable email is kept.

create table public.licenses (
	-- The purchase code, or a key made by create_key.
	key text primary key check (key = upper(key)),
	-- Purchases of the same subscription are one license.
	owner text not null,
	kind text not null check (kind in ('paid', 'trial')),
	-- Keyed fingerprint of the purchase email. Null: the key is enough.
	email_hash text,
	-- Null here and in days: never expires.
	expires_at timestamptz,
	-- For made keys: the time counts from the first activation.
	days integer check (days > 0),
	-- Refunded, or taken back by the bank.
	reversed boolean not null default false,
	created_at timestamptz not null default now()
);
create index licenses_owner on public.licenses (owner);

create table public.activations (
	owner text not null,
	-- Random, made by the plugin for this use only.
	device text not null,
	token_hash text not null unique,
	last_seen timestamptz not null default now(),
	primary key (owner, device)
);

-- Row security with no policy: the public keys of the project read nothing.
alter table public.licenses enable row level security;
alter table public.activations enable row level security;
revoke all on public.licenses, public.activations from anon, authenticated;

/* What a license is worth now: the longest of its purchases that were not reversed. */
create function public.license_standing(p_owner text) returns jsonb
language sql stable security invoker set search_path = '' as $$
	select coalesce(
		(
			select case
				when l.expires_at is not null and l.expires_at <= now() then jsonb_build_object('ok', false, 'reason', 'expired')
				else jsonb_strip_nulls(jsonb_build_object(
					'ok', true,
					'kind', l.kind,
					'expiresAt', floor(extract(epoch from l.expires_at) * 1000)
				))
			end
			from public.licenses l
			where l.owner = p_owner and not l.reversed
			order by l.expires_at desc nulls first
			limit 1
		),
		jsonb_build_object('ok', false, 'reason', 'cancelled')
	);
$$;

/* The store may repeat a notice or send them out of order: the result is the same. */
create function public.record_purchase(
	p_key text, p_subscriber text, p_email_hash text, p_expires_at timestamptz, p_reversed boolean
) returns void
language sql security invoker set search_path = '' as $$
	insert into public.licenses as l (key, owner, kind, email_hash, expires_at, reversed)
	values (upper(p_key), coalesce('sub:' || p_subscriber, upper(p_key)), 'paid', p_email_hash, p_expires_at, p_reversed)
	on conflict (key) do update set
		owner = case when p_subscriber is null then l.owner else excluded.owner end,
		email_hash = coalesce(excluded.email_hash, l.email_hash),
		-- A reversal says nothing about the date.
		expires_at = case when excluded.reversed then l.expires_at else greatest(l.expires_at, excluded.expires_at) end,
		reversed = l.reversed or excluded.reversed;
$$;

create function public.activate_license(
	p_key text, p_email_hash text, p_device text, p_token_hash text, p_max_devices integer
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
	wanted public.licenses;
	standing jsonb;
begin
	select * into wanted from public.licenses where key = upper(p_key);
	-- The same answer for both, so that nobody finds out which codes exist.
	if wanted.key is null or (wanted.email_hash is not null and wanted.email_hash is distinct from p_email_hash) then
		return jsonb_build_object('ok', false, 'reason', 'invalid');
	end if;
	-- One at a time, so that two computers do not take the last place together.
	perform pg_advisory_xact_lock(hashtextextended(wanted.owner, 0));

	if not wanted.reversed then
		update public.licenses set expires_at = now() + make_interval(days => days)
		where key = wanted.key and days is not null and expires_at is null;
	end if;
	standing := public.license_standing(wanted.owner);
	if not (standing ->> 'ok')::boolean then
		return standing;
	end if;
	-- A computer not seen for 30 days (lost, reinstalled) no longer takes a place.
	if (
		select count(*) from public.activations a
		where a.owner = wanted.owner and a.device <> p_device and a.last_seen > now() - interval '30 days'
	) >= p_max_devices then
		return jsonb_build_object('ok', false, 'reason', 'too-many-devices');
	end if;
	insert into public.activations (owner, device, token_hash) values (wanted.owner, p_device, p_token_hash)
	on conflict (owner, device) do update set token_hash = excluded.token_hash, last_seen = now();
	return standing;
end;
$$;

create function public.check_license(p_token_hash text, p_device text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
	found_owner text;
begin
	update public.activations set last_seen = now() where token_hash = p_token_hash and device = p_device
	returning owner into found_owner;
	if found_owner is null then
		return jsonb_build_object('ok', false, 'reason', 'invalid');
	end if;
	return public.license_standing(found_owner);
end;
$$;

create function public.release_license(p_token_hash text, p_device text) returns void
language sql security invoker set search_path = '' as $$
	delete from public.activations where token_hash = p_token_hash and device = p_device;
$$;

/* For the owner, in the SQL editor: select create_key(); */
create function public.create_key(p_days integer default 14, p_kind text default 'trial') returns text
language sql security invoker set search_path = '' as $$
	insert into public.licenses (key, owner, kind, days)
	select made, made, p_kind, p_days
	from (select 'PAS-' || upper(replace(gen_random_uuid()::text, '-', '')) as made) as one
	returning key;
$$;

revoke execute on function
	public.license_standing(text),
	public.record_purchase(text, text, text, timestamptz, boolean),
	public.activate_license(text, text, text, text, integer),
	public.check_license(text, text),
	public.release_license(text, text),
	public.create_key(integer, text)
from public, anon, authenticated;
grant select, insert, update, delete on public.licenses, public.activations to service_role;
grant execute on function
	public.license_standing(text),
	public.record_purchase(text, text, text, timestamptz, boolean),
	public.activate_license(text, text, text, text, integer),
	public.check_license(text, text),
	public.release_license(text, text)
to service_role;
