import { deobfuscate } from '../src/settings/secretStore';
import { obfuscate } from './legacyKey';
import type { StoredKey } from '../src/settings/settingsSchema';

describe('secretStore', () => {
	it('round-trips a plaintext key through obfuscate then deobfuscate on the same machine', () => {
		const plaintext = 'sk-test-1234567890abcdef';
		const stored = obfuscate(plaintext);
		expect(deobfuscate(stored)).toBe(plaintext);
	});

	it('throws on a corrupted/mismatched StoredKey instead of returning garbage', () => {
		const stored = obfuscate('sk-test-original-value');
		const corrupted: StoredKey = {
			...stored,
			// Flip the auth tag's leading hex digit so GCM's tamper-detection
			// fires — never assert on an exact hex string (non-portable across
			// machines, RESEARCH.md Pitfall 4).
			tag: (stored.tag[0] === '0' ? '1' : '0') + stored.tag.slice(1),
		};

		expect(() => deobfuscate(corrupted)).toThrow();
	});

	it('uses a fresh iv per call, so identical plaintext yields different ciphertext', () => {
		const plaintext = 'sk-test-same-value';
		const first = obfuscate(plaintext);
		const second = obfuscate(plaintext);

		expect(first.iv).not.toBe(second.iv);
		expect(first.ciphertext).not.toBe(second.ciphertext);
	});
});
