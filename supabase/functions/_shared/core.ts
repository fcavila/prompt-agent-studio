/**
 * The license server: what the store tells it, and what the plugin asks. It has
 * no imports, so the same file runs in Supabase and in the tests.
 */

export interface Env {
	/** Secret code of the Hotmart account, sent with every notice. */
	HOTMART_HOTTOK?: string;
	/** One or more, separated by commas. Notices about any other product are ignored. */
	HOTMART_PRODUCT_ID?: string;
	/** Keys the fingerprints of the emails. Changing it makes the old purchases impossible to activate again. */
	LICENSE_SECRET?: string;
	/** Computers per license. */
	MAX_DEVICES?: string;
}

/** Calls a function of the database. Throws when it fails. */
export type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

const DAY = 24 * 60 * 60 * 1000;
/** For a renewal that is paid late. */
const GRACE_DAYS = 5;
const YEAR_DAYS = 365;
const DEFAULT_DEVICES = 3;

type Json = Record<string, unknown>;

const reply = (status: number, body: Json): Response =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const objectOf = (value: unknown): Json =>
	typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};

function textOf(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

export async function sha256(text: string): Promise<string> {
	const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Compares fingerprints, so the time it takes says nothing about the secret. */
async function isSame(received: string, expected: string): Promise<boolean> {
	return (await sha256(received)) === (await sha256(expected));
}

/** The plugin sends the fingerprint of the email; what is kept needs the secret of the server too. */
const keyed = (secret: string, emailPrint: string): Promise<string> => sha256(`${secret}:${emailPrint}`);

async function readBody(request: Request, limit: number): Promise<Json | undefined> {
	if (Number(request.headers.get('content-length')) > limit) return undefined;
	const text = await request.text();
	if (text.length > limit) return undefined;
	try {
		return objectOf(JSON.parse(text));
	} catch {
		return undefined;
	}
}

function dateOf(value: unknown): number | undefined {
	const text = textOf(value);
	const at = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
	return Number.isFinite(at) && at > 0 ? at : undefined;
}

/** A subscription is worth until its next charge. Anything else never expires. */
function expiryOf(purchase: Json, data: Json, subscriber: string): string | null {
	if (!subscriber) return null;
	const paidAt = dateOf(purchase.approved_date) ?? Date.now();
	const next = dateOf(purchase.date_next_charge) ?? dateOf(objectOf(data.subscription).date_next_charge);
	const until = next !== undefined && next > paidAt ? next : paidAt + YEAR_DAYS * DAY;
	return new Date(until + GRACE_DAYS * DAY).toISOString();
}

const PAID = ['PURCHASE_APPROVED', 'PURCHASE_COMPLETE'];
const REVERSED = ['PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK'];

/**
 * A notice from Hotmart (webhook 2.0.0). A cancelled subscription needs nothing:
 * it is worth until the end of what was paid. An answer other than 200 asks
 * Hotmart to send the notice again.
 */
export async function handleHotmart(request: Request, env: Env, rpc: Rpc): Promise<Response> {
	const { HOTMART_HOTTOK: hottok, HOTMART_PRODUCT_ID: productId, LICENSE_SECRET: secret } = env;
	if (!hottok || !productId || !secret) return reply(500, { error: 'not configured' });
	if (request.method !== 'POST') return reply(405, { error: 'method' });
	if (!(await isSame(request.headers.get('x-hotmart-hottok') ?? '', hottok))) return reply(401, { error: 'hottok' });
	const body = await readBody(request, 200_000);
	if (!body) return reply(400, { error: 'body' });

	const event = textOf(body.event);
	const isReversed = REVERSED.includes(event);
	if (!PAID.includes(event) && !isReversed) return reply(200, { ignored: 'event' });
	const data = objectOf(body.data);
	const products = productId.split(',').map((id) => id.trim());
	const product = textOf(objectOf(data.product).id);
	if (!product || !products.includes(product)) return reply(200, { ignored: 'product' });
	const purchase = objectOf(data.purchase);
	// Part of the money back is a discount, not a return.
	if (isReversed && textOf(purchase.status).toUpperCase() === 'PARTIALLY_REFUNDED') return reply(200, { ignored: 'partial' });

	const key = textOf(purchase.transaction);
	const email = textOf(objectOf(data.buyer).email).toLowerCase();
	// Without the email anyone with the code could use it. Refusing shows up in Hotmart.
	if (!key || (!email && !isReversed)) return reply(422, { error: 'purchase' });
	const subscriber = textOf(objectOf(objectOf(data.subscription).subscriber).code);
	// Paid in several charges, each with its own code: together they are one license, not one each.
	const firstCharge = textOf(objectOf(purchase.flexPayPlan).signupTransactionReference);
	try {
		await rpc('record_purchase', {
			p_key: key,
			p_subscriber: subscriber || firstCharge || null,
			p_email_hash: email ? await keyed(secret, await sha256(email)) : null,
			p_expires_at: isReversed ? null : expiryOf(purchase, data, subscriber),
			p_reversed: isReversed,
		});
	} catch {
		console.error('record_purchase failed');
		return reply(500, { error: 'database' });
	}
	return reply(200, { ok: true });
}

const isShort = (text: string, max: number): boolean => text.length > 0 && text.length <= max;

function newToken(): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** What the plugin asks: `activate`, `check` or `release`. After the activation only its token is used. */
export async function handleLicense(request: Request, env: Env, rpc: Rpc): Promise<Response> {
	const secret = env.LICENSE_SECRET;
	if (!secret) return reply(500, { error: 'not configured' });
	if (request.method !== 'POST') return reply(405, { error: 'method' });
	const body = await readBody(request, 2_000);
	const [action, device] = [textOf(body?.action), textOf(body?.device)];
	if (!body || !isShort(device, 64)) return reply(400, { error: 'body' });
	try {
		if (action === 'activate') {
			const key = textOf(body.key);
			if (!isShort(key, 100)) return reply(200, { ok: false, reason: 'invalid' });
			const token = newToken();
			const emailPrint = textOf(body.email);
			const devices = Number(env.MAX_DEVICES);
			const answer = await rpc('activate_license', {
				p_key: key,
				p_email_hash: emailPrint ? await keyed(secret, emailPrint) : null,
				p_device: device,
				p_token_hash: await sha256(token),
				p_max_devices: Number.isInteger(devices) && devices > 0 ? devices : DEFAULT_DEVICES,
			});
			const standing = objectOf(answer);
			return reply(200, standing.ok === true ? { ...standing, activation: token } : standing);
		}
		const token = textOf(body.activation);
		if (!isShort(token, 100)) return reply(400, { error: 'body' });
		const args = { p_token_hash: await sha256(token), p_device: device };
		if (action === 'check') return reply(200, objectOf(await rpc('check_license', args)));
		if (action === 'release') {
			await rpc('release_license', args);
			return reply(200, { ok: true });
		}
		return reply(400, { error: 'action' });
	} catch {
		console.error(`${action} failed`);
		return reply(500, { error: 'database' });
	}
}
