/**
 * The license of the governance module on this device. The key stays in
 * Obsidian's keychain; what the store last said about it stays in local
 * storage, never in the synced `data.json`.
 *
 * The code is readable, so this keeps honest people honest and nothing more.
 */

import type { App } from 'obsidian';
import { hashContent } from '../sync/claudeCodeSync';
import type { LicenseAnswer, LicenseKind, LicenseSeller } from './seller';

export const LICENSE_SECRET = 'prompt-agent-studio-license';
const RECORD_KEY = 'prompt-agent-studio-license';
const DEVICE_KEY = 'prompt-agent-studio-license-device';

const DAY = 24 * 60 * 60 * 1000;
/** How long the last good answer is worth without reaching the store. */
export const OFFLINE_DAYS = 14;

/** `unverified`: nothing wrong with the key, but the store was not reached for too long. */
export type LicenseStatus = 'none' | 'active' | 'expired' | 'cancelled' | 'unverified';

interface LicenseRecord {
	seller: string;
	/** Fingerprint of the key it is about. */
	key: string;
	kind: LicenseKind;
	expiresAt?: number;
	activation?: string;
	/** Last answer from the store. */
	checkedAt: number;
	/** Last attempt, answered or not. */
	triedAt: number;
	ended?: 'expired' | 'cancelled';
}

export type ActivationProblem = Extract<LicenseAnswer, { ok: false }>['reason'] | 'empty' | 'keychain';

export class License {
	constructor(
		private app: App,
		private seller: LicenseSeller,
		private onChange: () => void = () => undefined
	) {}

	private key(): string {
		return this.app.secretStorage.getSecret(LICENSE_SECRET) ?? '';
	}

	/** Undefined when it is about another key, or was given by another store. */
	private record(): LicenseRecord | undefined {
		const saved = this.app.loadLocalStorage(RECORD_KEY) as LicenseRecord | null;
		const key = this.key();
		return saved && key && saved.seller === this.seller.id && saved.key === hashContent(key) ? saved : undefined;
	}

	private save(record: LicenseRecord | null): void {
		this.app.saveLocalStorage(RECORD_KEY, record);
		this.onChange();
	}

	private device(): string {
		const saved: unknown = this.app.loadLocalStorage(DEVICE_KEY);
		if (typeof saved === 'string' && saved) return saved;
		const device = crypto.randomUUID();
		this.app.saveLocalStorage(DEVICE_KEY, device);
		return device;
	}

	status(): LicenseStatus {
		const record = this.record();
		if (!record) return 'none';
		if (record.ended) return record.ended;
		const now = Date.now();
		if (record.expiresAt !== undefined && record.expiresAt <= now) return 'expired';
		// A clock set back would otherwise stretch the time without a check.
		if (now - record.checkedAt > OFFLINE_DAYS * DAY || record.checkedAt - now > DAY) return 'unverified';
		return 'active';
	}

	get kind(): LicenseKind | undefined {
		return this.record()?.kind;
	}

	get expiresAt(): number | undefined {
		return this.record()?.expiresAt;
	}

	/** Undefined when it worked. The license in use, if any, is only replaced by one that works. */
	async activate(typed: string, email = ''): Promise<ActivationProblem | undefined> {
		const key = typed.trim();
		if (!key) return 'empty';
		const device = this.device();
		const answer = await this.seller.activate(key, device, email.trim() || undefined);
		if (!answer.ok) return answer.reason;

		const [oldKey, old] = [this.key(), this.record()];
		this.app.secretStorage.setSecret(LICENSE_SECRET, key);
		if (this.key() !== key) {
			await this.seller.release(key, device, answer.activation);
			return 'keychain';
		}
		this.save(this.recordOf(key, answer));
		if (old && oldKey !== key) await this.seller.release(oldKey, device, old.activation);
		return undefined;
	}

	/** Asks the store again, at most once a day unless `now`. Resolves false when it could not be reached. */
	async refresh(now = false): Promise<boolean> {
		const before = this.record();
		if (!before) return true;
		const sinceLast = Date.now() - before.triedAt;
		if (!now && sinceLast >= 0 && sinceLast < DAY) return true;

		const key = this.key();
		const answer = await this.seller.check(key, this.device(), before.activation);
		// Removed or replaced while waiting: the answer is about something else.
		if (JSON.stringify(this.record()) !== JSON.stringify(before)) return true;
		if (answer.ok) {
			this.save({ ...this.recordOf(key, answer), activation: answer.activation ?? before.activation });
			return true;
		}
		const at = Date.now();
		if (answer.reason === 'unreachable') {
			this.save({ ...before, triedAt: at });
			return false;
		}
		const ended = answer.reason === 'expired' ? 'expired' : 'cancelled';
		this.save({ ...before, checkedAt: at, triedAt: at, ended });
		return true;
	}

	/** Takes the key off this device. Resolves false when the store did not confirm that the place is free. */
	async remove(): Promise<boolean> {
		const [key, record] = [this.key(), this.record()];
		// The keychain has no delete.
		this.app.secretStorage.setSecret(LICENSE_SECRET, '');
		this.save(null);
		return record ? this.seller.release(key, this.device(), record.activation) : true;
	}

	private recordOf(key: string, { kind, expiresAt, activation }: Extract<LicenseAnswer, { ok: true }>): LicenseRecord {
		const at = Date.now();
		return { seller: this.seller.id, key: hashContent(key), kind, expiresAt, activation, checkedAt: at, triedAt: at };
	}
}
