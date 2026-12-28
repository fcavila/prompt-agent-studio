import { createCipheriv, randomBytes, scryptSync } from 'crypto';
import { hostname, platform, userInfo } from 'os';
import type { StoredKey } from '../src/settings/settingsSchema';

/** How 1.0 saved a key. The plugin only reads them now, to move them to the keychain. */
export function obfuscate(plaintext: string): StoredKey {
	const key = scryptSync(`${hostname()}|${platform()}|${userInfo().username}`, 'prompt-agent-studio-salt', 32);
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	return { iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: ciphertext.toString('hex') };
}
