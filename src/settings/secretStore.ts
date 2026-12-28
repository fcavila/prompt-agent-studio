/**
 * Reads the provider keys version 1.0 saved in `data.json`, to move them to
 * Obsidian's keychain (`providerKeys.ts`). They were only obfuscated, NOT
 * encrypted: the key comes from the computer's own name and user. Nothing is
 * written this way any more.
 */

import { nodeCrypto, nodeOs } from '../platform/node';
import type { StoredKey } from './settingsSchema';

const KEY_SALT = 'prompt-agent-studio-salt';

const fromHex = (hex: string): Uint8Array =>
	Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

/** Throws when the key was saved on another computer or its data changed: the caller depends on it. */
export function deobfuscate(stored: StoredKey): string {
	const { createDecipheriv, scryptSync } = nodeCrypto();
	const { hostname, platform, userInfo } = nodeOs();
	const key = scryptSync(`${hostname()}|${platform()}|${userInfo().username}`, KEY_SALT, 32);
	const decipher = createDecipheriv('aes-256-gcm', key, fromHex(stored.iv));
	decipher.setAuthTag(fromHex(stored.tag));
	return decipher.update(stored.ciphertext, 'hex', 'utf8') + decipher.final('utf8');
}
