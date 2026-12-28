/**
 * Stands in for the store in test builds (`npm run build:test`), so the module
 * can be tried before there is one. A normal build leaves this file out and
 * fails when it finds it: see `esbuild.config.mjs`.
 */

import type { LicenseAnswer, LicenseSeller } from './seller';

const DAY = 24 * 60 * 60 * 1000;

/** `TEST-MINUTE` counts from the activation, which is written in the answer because nothing else remembers it. */
const KEYS: Record<string, (since: number) => LicenseAnswer> = {
	'TEST-YEAR': (since) => ({ ok: true, kind: 'paid', expiresAt: since + 365 * DAY }),
	'TEST-PURCHASE': (since) => ({ ok: true, kind: 'paid', expiresAt: since + 365 * DAY }),
	'TEST-FOREVER': () => ({ ok: true, kind: 'paid' }),
	'TEST-TRIAL': (since) => ({ ok: true, kind: 'trial', expiresAt: since + 14 * DAY }),
	'TEST-MINUTE': (since) => ({ ok: true, kind: 'trial', expiresAt: since + 60 * 1000 }),
	'TEST-EXPIRED': () => ({ ok: false, reason: 'expired' }),
	'TEST-DEVICES': () => ({ ok: false, reason: 'too-many-devices' }),
	'TEST-OFFLINE': () => ({ ok: false, reason: 'unreachable' }),
};

function answer(key: string, since: number): LicenseAnswer {
	const found = KEYS[key.toUpperCase()]?.(since) ?? { ok: false, reason: 'invalid' };
	if (!found.ok) return found;
	if (found.expiresAt !== undefined && found.expiresAt <= Date.now()) return { ok: false, reason: 'expired' };
	return { ...found, activation: String(since) };
}

export const simulatedSeller: LicenseSeller = {
	id: 'simulated',
	// Marked so that a normal build can leave the whole file out.
	testKeys: /* @__PURE__ */ Object.keys(KEYS),
	asksEmail: true,
	// `TEST-PURCHASE` stands for the code of a purchase: any email will do, but it needs one.
	activate: (key, _device, email) =>
		Promise.resolve(key.toUpperCase() === 'TEST-PURCHASE' && !email ? { ok: false, reason: 'invalid' } : answer(key, Date.now())),
	check: (key, _device, activation) => Promise.resolve(answer(key, Number(activation))),
	release: () => Promise.resolve(true),
};
