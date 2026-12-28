/**
 * Desktop-only obfuscation for stored provider keys (D-02). NOT a security
 * boundary — see the naming convention below (`obfuscate`/`deobfuscate`, never
 * `encrypt`/`decrypt`): the derivation key lives alongside the obfuscated
 * data (machine identity, not a secret held elsewhere), so this only
 * deters casual shoulder-surfing/screen-share, not a determined attacker.
 *
 * `crypto`/`os` imports MUST stay lazy (inside function bodies), never
 * top-level, so Node is only touched when a feature needs it. Callers own the `Platform.isDesktopApp` gate — this module
 * has no `obsidian` import and is independently unit-testable, mirroring
 * src/storage/slugify.ts.
 */

import type { StoredKey } from './settingsSchema';

const ALGO = 'aes-256-gcm';
const KEY_SALT = 'prompt-agent-studio-salt';

function deriveKey(): Buffer {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const { scryptSync } = require('crypto') as typeof import('crypto');
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const { hostname, platform, userInfo } = require('os') as typeof import('os');
	const material = `${hostname()}|${platform()}|${userInfo().username}`;
	return scryptSync(material, KEY_SALT, 32);
}

/** 1.0's writer. Nothing in the plugin calls it any more; tests use it to build 1.0 data for the migration. */
export function obfuscate(plaintext: string): StoredKey {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const { createCipheriv, randomBytes } = require('crypto') as typeof import('crypto');
	const key = deriveKey();
	const iv = randomBytes(12);
	const cipher = createCipheriv(ALGO, key, iv);
	const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	return {
		iv: iv.toString('hex'),
		tag: cipher.getAuthTag().toString('hex'),
		ciphertext: ciphertext.toString('hex'),
	};
}

export function deobfuscate(stored: StoredKey): string {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const { createDecipheriv } = require('crypto') as typeof import('crypto');
	const key = deriveKey();
	const decipher = createDecipheriv(ALGO, key, Buffer.from(stored.iv, 'hex'));
	decipher.setAuthTag(Buffer.from(stored.tag, 'hex'));
	// Throws if the key is wrong (machine changed) or the data is tampered
	// with — this throw is what the caller's D-03 error-Notice path depends
	// on; never swallow it here.
	const plaintext = Buffer.concat([
		decipher.update(Buffer.from(stored.ciphertext, 'hex')),
		decipher.final(),
	]);
	return plaintext.toString('utf8');
}
