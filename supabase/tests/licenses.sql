-- Run on an empty database: psql -v ON_ERROR_STOP=1 -f supabase/tests/licenses.sql
-- (after the roles and the migration). Everything is undone at the end.
begin;
create function pg_temp.same(name text, got anyelement, wanted anyelement) returns void language plpgsql as $$
begin
	if got is distinct from wanted then raise exception '%: got %, wanted %', name, got, wanted; end if;
end $$;
create function pg_temp.act(k text, e text, d text, max integer default 2) returns text language sql as
	$$ select coalesce(r ->> 'reason', r ->> 'kind') from (select public.activate_license(k, e, d, k || d, max) as r) x $$;
create function pg_temp.chk(k text, d text) returns text language sql as
	$$ select coalesce(r ->> 'reason', r ->> 'kind') from (select public.check_license(k || d, d) as r) x $$;

set local role service_role;
-- One purchase, for ever.
select public.record_purchase('hp1', null, 'mail', null, false);
select pg_temp.same('wrong email', pg_temp.act('HP1', 'other', 'a'), 'invalid');
select pg_temp.same('no email', pg_temp.act('HP1', null, 'a'), 'invalid');
select pg_temp.same('unknown', pg_temp.act('HP9', 'mail', 'a'), 'invalid');
select pg_temp.same('activates', pg_temp.act('HP1', 'mail', 'a'), 'paid');
select pg_temp.same('no end date', public.check_license('HP1a', 'a') ? 'expiresAt', false);
select pg_temp.same('same computer again', pg_temp.act('HP1', 'mail', 'a'), 'paid');
select pg_temp.same('second', pg_temp.act('HP1', 'mail', 'b'), 'paid');
select pg_temp.same('third', pg_temp.act('HP1', 'mail', 'c'), 'too-many-devices');
select public.release_license('HP1b', 'b');
select pg_temp.same('released', pg_temp.chk('HP1', 'b'), 'invalid');
select pg_temp.same('place is free', pg_temp.act('HP1', 'mail', 'c'), 'paid');
update public.activations set last_seen = now() - interval '31 days' where device = 'a';
select pg_temp.same('lost computer', pg_temp.act('HP1', 'mail', 'd'), 'paid');
select pg_temp.same('token of another computer', public.check_license('HP1c', 'd') ->> 'reason', 'invalid');
-- Refund; a late repeat of the approval does not bring it back.
select public.record_purchase('HP1', null, 'mail', null, true);
select public.record_purchase('HP1', null, 'mail', null, false);
select pg_temp.same('refunded', pg_temp.chk('HP1', 'c'), 'cancelled');
-- The refund came first.
select public.record_purchase('HP2', null, null, null, true);
select public.record_purchase('HP2', null, 'mail', null, false);
select pg_temp.same('refund first', pg_temp.act('HP2', 'mail', 'a'), 'cancelled');
-- Subscription: ends, is renewed with another code, and the renewal is refunded.
select public.record_purchase('HP3', 'S', 'mail', now() + interval '1 day', false);
select pg_temp.same('subscription', pg_temp.act('HP3', 'mail', 'a'), 'paid');
update public.licenses set expires_at = now() - interval '1 day' where key = 'HP3';
select pg_temp.same('ended', pg_temp.chk('HP3', 'a'), 'expired');
select public.record_purchase('HP4', 'S', 'mail', now() + interval '1 year', false);
select pg_temp.same('renewed by itself', pg_temp.chk('HP3', 'a'), 'paid');
select public.record_purchase('HP4', 'S', 'mail', now() + interval '1 day', false);
select pg_temp.same('a repeat never shortens', (select expires_at > now() + interval '300 days' from public.licenses where key = 'HP4'), true);
select public.record_purchase('HP4', null, 'mail', null, true);
select pg_temp.same('renewal refunded', pg_temp.chk('HP3', 'a'), 'expired');
-- An activated computer keeps its license when the subscriber arrives later.
select public.record_purchase('HP5', 'S5', null, null, true);
select pg_temp.same('owner', (select owner from public.licenses where key = 'HP5'), 'sub:S5');

-- Trial: counted from the first use.
reset role;
create temp table k as select public.create_key() as trial, public.create_key(null, 'paid') as gift;
grant select on k to service_role;
set local role service_role;
select pg_temp.same('trial', pg_temp.act((select trial from k), null, 'a'), 'trial');
select pg_temp.same('14 days', (select expires_at from public.licenses where key = (select trial from k)), now() + interval '14 days');
select pg_temp.same('gift', pg_temp.act((select gift from k), null, 'a'), 'paid');
update public.licenses set expires_at = now() where key = (select trial from k);
select pg_temp.same('trial over', pg_temp.act((select trial from k), null, 'b'), 'expired');

-- The public keys of the project reach nothing.
reset role;
do $$
declare who text; what text;
begin
	foreach who in array array['anon', 'authenticated'] loop
		foreach what in array array['select * from public.licenses', 'select * from public.activations', 'select public.create_key()',
			'select public.license_standing(''x'')', 'select public.check_license(''x'', ''x'')', 'select public.release_license(''x'', ''x'')',
			'select public.record_purchase(''x'', null, null, null, false)', 'select public.activate_license(''x'', null, ''x'', ''x'', 1)'] loop
			begin
				execute format('set local role %I', who);
				execute what;
				raise exception using errcode = 'ZZZZZ', message = who || ' can: ' || what;
			exception when insufficient_privilege then null;
			end;
			reset role;
		end loop;
	end loop;
end $$;
rollback;
\echo ok
