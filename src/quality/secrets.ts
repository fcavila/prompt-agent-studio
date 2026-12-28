/** Formats that are almost certainly a real credential. Generic "long random text" is left out: too many false alarms. */
export const SECRET_PATTERNS = [
	/\bsk-[A-Za-z0-9_-]{20,}/,
	/\bAIza[A-Za-z0-9_-]{30,}/,
	/\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}/,
	/\bgithub_pat_[A-Za-z0-9_]{30,}/,
	/\bxox[abprs]-[A-Za-z0-9-]{20,}/,
	/\bAKIA[A-Z0-9]{16}\b/,
	/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:[\s\S]{0,8000}?-----END (?:[A-Z]+ )?PRIVATE KEY-----)?/,
];

/** The start of a credential found in `text`, enough to recognize it and never the whole value. */
export function findSecret(text: string): string | undefined {
	for (const pattern of SECRET_PATTERNS) {
		const match = text.match(pattern);
		if (match) return `${match[0].slice(0, 8)}…`;
	}
	return undefined;
}
