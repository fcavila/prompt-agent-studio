/** Asks the license server, whose code is in `supabase/`. The server learns about the sales from the store. */

import { requestUrl } from 'obsidian';
import { hashContent } from '../sync/claudeCodeSync';
import type { LicenseAnswer, LicenseSeller } from './seller';

export interface Store {
	/** Address of the `license` function. Empty: the module is not on sale, and does not appear. */
	server: string;
	buyUrl: string;
}

export const STORE: Store = {
	server: 'https://dodwqsyxjbvniylebqxh.supabase.co/functions/v1/license',
	buyUrl: 'https://go.hotmart.com/L109250921N',
};

const REASONS = ['invalid', 'expired', 'cancelled', 'too-many-devices'] as const;
const UNREACHABLE: LicenseAnswer = { ok: false, reason: 'unreachable' };

/** Anything unexpected says nothing about the key, so it is never a refusal. */
function readAnswer(json: unknown): LicenseAnswer {
	if (typeof json !== 'object' || json === null) return UNREACHABLE;
	const { ok, kind, expiresAt, activation, reason } = json as Record<string, unknown>;
	if (ok === false) {
		const known = REASONS.find((one) => one === reason);
		return known ? { ok, reason: known } : UNREACHABLE;
	}
	if (ok !== true || (kind !== 'paid' && kind !== 'trial')) return UNREACHABLE;
	if (expiresAt !== undefined && typeof expiresAt !== 'number') return UNREACHABLE;
	return { ok, kind, expiresAt, activation: typeof activation === 'string' ? activation : undefined };
}

export function createServerSeller({ server, buyUrl }: Store): LicenseSeller | undefined {
	if (!server) return undefined;
	const ask = async (body: Record<string, string | undefined>): Promise<unknown> => {
		try {
			const response = await requestUrl({
				url: server,
				method: 'POST',
				contentType: 'application/json',
				body: JSON.stringify(body),
				throw: false,
			});
			return response.status === 200 ? (response.json as unknown) : undefined;
		} catch {
			return undefined;
		}
	};
	return {
		id: 'server',
		buyUrl: buyUrl || undefined,
		asksEmail: true,
		activate: async (key, device, email) =>
			readAnswer(await ask({ action: 'activate', key, device, email: email && hashContent(email.trim().toLowerCase()) })),
		// What the activation gave is enough, so the purchase code is not sent again.
		check: async (_key, device, activation) => readAnswer(await ask({ action: 'check', device, activation })),
		release: async (_key, device, activation) => {
			const answer = await ask({ action: 'release', device, activation });
			return typeof answer === 'object' && answer !== null && (answer as { ok?: unknown }).ok === true;
		},
	};
}
