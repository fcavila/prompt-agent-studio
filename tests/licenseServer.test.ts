import { createServerSeller } from '../src/governance/serverSeller';
import { License } from '../src/governance/licenseKey';
import { handleHotmart, handleLicense, sha256 } from '../supabase/functions/_shared/core';
import type { Env } from '../supabase/functions/_shared/core';
import { App, requestUrl } from './__mocks__/obsidian';
import { asApp } from './helpers/vault';

const DAY = 24 * 60 * 60 * 1000;
const PAID_AT = Date.parse('2026-12-28T12:00:00Z');
const ENV: Env = { HOTMART_HOTTOK: 'segredo', HOTMART_PRODUCT_ID: '123', LICENSE_SECRET: 's' };

beforeEach(() => requestUrl.mockReset());

const notice = (event: string, purchase: object = {}, data: object = {}) => ({
	id: 'e1', event, version: '2.0.0',
	data: {
		product: { id: 123, name: 'x' }, buyer: { email: ' Ana@Example.com', name: 'Ana' },
		purchase: { transaction: 'HP1', status: 'APPROVED', approved_date: PAID_AT, ...purchase }, ...data,
	},
});
const post = (body: unknown, headers: Record<string, string> = {}) =>
	new Request('https://server.test/', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });

async function hotmart(body: unknown, env = ENV, headers: Record<string, string> = { 'X-HOTMART-HOTTOK': 'segredo' }) {
	const rpc = jest.fn((_name: string, _args: Record<string, unknown>) => Promise.resolve<unknown>(undefined));
	const response = await handleHotmart(post(body, headers), env, rpc);
	return { status: response.status, args: rpc.mock.calls[0]?.[1], calls: rpc.mock.calls.length };
}

describe('notices from Hotmart', () => {
	it('a single purchase never expires, and no readable email is kept', async () => {
		const { status, args } = await hotmart(notice('PURCHASE_APPROVED'));
		expect(status).toBe(200);
		expect(args).toEqual({
			p_key: 'HP1', p_subscriber: null, p_expires_at: null, p_reversed: false,
			p_email_hash: await sha256(`s:${await sha256('ana@example.com')}`),
		});
	});

	it.each([
		['until the next charge', { date_next_charge: PAID_AT + 365 * DAY }, 370],
		['a year when the date is missing', {}, 370],
		['a year when the date makes no sense', { date_next_charge: PAID_AT - DAY }, 370],
		['a month when that is the plan', { date_next_charge: String(PAID_AT + 30 * DAY) }, 35],
	])('a subscription is worth %s, with 5 days to pay late', async (_name, purchase, days) => {
		const { args } = await hotmart(notice('PURCHASE_APPROVED', purchase, { subscription: { subscriber: { code: 'SUB1' } } }));
		expect(args).toMatchObject({ p_subscriber: 'SUB1', p_expires_at: new Date(PAID_AT + days * DAY).toISOString() });
	});

	it('there may be more than one product, such as the yearly and the single payment', async () => {
		const env = { ...ENV, HOTMART_PRODUCT_ID: '7, 123,' };
		expect((await hotmart(notice('PURCHASE_APPROVED'), env)).calls).toBe(1);
		expect((await hotmart(notice('PURCHASE_APPROVED', {}, { product: { id: 12 } }), env)).calls).toBe(0);
		expect((await hotmart(notice('PURCHASE_APPROVED', {}, { product: {} }), env)).calls).toBe(0);
	});

	it('the charges of one purchase are one license', async () => {
		const { args } = await hotmart(notice('PURCHASE_APPROVED', { transaction: 'HP2', flexPayPlan: { signupTransactionReference: 'HP1' } }));
		expect(args).toMatchObject({ p_key: 'HP2', p_subscriber: 'HP1', p_expires_at: null });
	});

	it.each(['PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK'])('%s takes the license back', async (event) => {
		expect((await hotmart(notice(event))).args).toMatchObject({ p_key: 'HP1', p_reversed: true });
	});

	it.each([
		['another product', notice('PURCHASE_APPROVED', {}, { product: { id: 9 } })],
		['a partial refund', notice('PURCHASE_REFUNDED', { status: 'PARTIALLY_REFUNDED' })],
		['a dispute', notice('PURCHASE_PROTEST')],
		['an unpaid slip', notice('PURCHASE_BILLET_PRINTED')],
		['a cancelled subscription, which is worth until the end of what was paid', notice('SUBSCRIPTION_CANCELLATION')],
	])('%s changes nothing', async (_name, body) => {
		expect(await hotmart(body)).toMatchObject({ status: 200, calls: 0 });
	});

	it.each([
		[401, notice('PURCHASE_APPROVED'), ENV, { 'X-HOTMART-HOTTOK': 'outro' }],
		[401, notice('PURCHASE_APPROVED'), ENV, {}],
		[500, notice('PURCHASE_APPROVED'), { ...ENV, HOTMART_HOTTOK: '' }, { 'X-HOTMART-HOTTOK': '' }],
		[400, 'nada', ENV, undefined],
		[422, notice('PURCHASE_APPROVED', {}, { buyer: {} }), ENV, undefined],
		[422, notice('PURCHASE_APPROVED', { transaction: '' }), ENV, undefined],
	])('answers %d and keeps nothing', async (status, body, env, headers) => {
		expect(await hotmart(body, env, headers)).toMatchObject({ status, calls: 0 });
	});

	it('asks for the notice again when the database fails', async () => {
		jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
		const response = await handleHotmart(post(notice('PURCHASE_APPROVED'), { 'x-hotmart-hottok': 'segredo' }), ENV, () => Promise.reject(new Error('x')));
		expect(response.status).toBe(500);
	});
});

describe('the plugin and the server', () => {
	/** The real server code answers the real plugin code; only the database is played by `answer`. */
	function start(answer: (name: string) => unknown) {
		const calls: Array<[string, Record<string, unknown>]> = [];
		const bodies: string[] = [];
		requestUrl.mockImplementation(async (request) => {
			const { body } = request as unknown as { body: string };
			bodies.push(body);
			const response = await handleLicense(post(body), ENV, (name, args) => {
				calls.push([name, args]);
				return Promise.resolve(answer(name));
			});
			return { status: response.status, json: (await response.json()) as unknown };
		});
		const app = new App();
		const seller = createServerSeller({ server: 'https://server.test/', buyUrl: '' });
		return { app, calls, bodies, license: new License(asApp(app), seller!) };
	}

	it('activates with the code and the email, then uses only what it got', async () => {
		const { license, calls, bodies } = start((name) => (name === 'release_license' ? undefined : { ok: true, kind: 'paid', expiresAt: Date.now() + DAY }));
		expect(await license.activate(' hp1 ', ' ANA@example.com ')).toBeUndefined();
		expect(license.status()).toBe('active');
		expect(await license.refresh(true)).toBe(true);
		expect(await license.remove()).toBe(true);
		expect(calls.map(([name]) => name)).toEqual(['activate_license', 'check_license', 'release_license']);
		// The same fingerprint that the notice of the store leaves.
		expect(calls[0]![1].p_email_hash).toBe((await hotmart(notice('PURCHASE_APPROVED'))).args?.p_email_hash);
		expect(calls[0]![1].p_max_devices).toBe(3);
		expect(calls[1]![1].p_token_hash).toBe(calls[0]![1].p_token_hash);
		expect(bodies.join().toLowerCase()).not.toContain('example.com');
		expect(bodies[1]).not.toContain('hp1');
		const { activation } = JSON.parse(bodies[1]!) as { activation: string };
		expect(JSON.stringify(calls)).not.toContain(activation);
	});

	it.each(['invalid', 'expired', 'cancelled', 'too-many-devices'])('passes on "%s"', async (reason) => {
		expect(await start(() => ({ ok: false, reason })).license.activate('K')).toBe(reason);
	});

	it('a failure or a strange answer never counts as a refusal', async () => {
		const { license } = start(() => ({ ok: true, kind: 'paid' }));
		await license.activate('K');
		for (const answer of [{ status: 500, json: {} }, { status: 200, json: { ok: false, reason: '?' } }, { status: 200, json: null }, { status: 200, json: { ok: true } }]) {
			requestUrl.mockResolvedValueOnce(answer);
			expect(await license.refresh(true)).toBe(false);
			expect(license.status()).toBe('active');
		}
		requestUrl.mockRejectedValueOnce(new Error('offline'));
		expect(await license.refresh(true)).toBe(false);
	});

	it('refuses what is not a question', async () => {
		const ask = async (body: unknown) => (await handleLicense(post(body), ENV, () => Promise.resolve({}))).status;
		expect(await ask({ action: 'activate' })).toBe(400);
		expect(await ask({ action: 'check', device: 'd' })).toBe(400);
		expect(await ask({ action: 'other', device: 'd', activation: 'a' })).toBe(400);
		expect(await ask('x'.repeat(3000))).toBe(400);
	});

	it('there is no store without an address', () => {
		expect(createServerSeller({ server: '', buyUrl: 'https://x.test' })).toBeUndefined();
	});
});
