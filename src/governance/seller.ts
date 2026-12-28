/** What the plugin needs from the store that sells the license. One adapter per store; nothing else knows which one is used. */

export type LicenseKind = 'paid' | 'trial';

export type LicenseAnswer =
	| {
			ok: true;
			kind: LicenseKind;
			/** Milliseconds. Absent: never expires. */
			expiresAt?: number;
			/** The place this device takes in the license. */
			activation?: string;
	  }
	/** `unreachable`: no answer, or one that says nothing about the key. Never a reason to refuse it. */
	| { ok: false; reason: 'invalid' | 'expired' | 'cancelled' | 'too-many-devices' | 'unreachable' };

/**
 * Everything that is sent: the key, a random id made for this device and, only
 * to activate, a fingerprint of the purchase email. No method may throw for a
 * network failure.
 */
export interface LicenseSeller {
	/** Kept with each answer, so a license of one store, or of a test build, is worth nothing to another. */
	id: string;
	/** Where to buy or renew. */
	buyUrl?: string;
	/** Shown in the settings of a test build. */
	testKeys?: readonly string[];
	/** The key is a purchase code, which only works with the email of the purchase. */
	asksEmail?: boolean;
	activate(key: string, device: string, email?: string): Promise<LicenseAnswer>;
	check(key: string, device: string, activation?: string): Promise<LicenseAnswer>;
	/** Resolves false when the store did not confirm. */
	release(key: string, device: string, activation?: string): Promise<boolean>;
}
