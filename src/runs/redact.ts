/** Removes the key, raw and percent-encoded, from text about to be shown or saved. */
export function redact(text: string, secret: string): string {
	// Splitting by nothing would put the mark between every character.
	if (!secret) return text;
	return text.split(secret).join('[REDACTED]').split(encodeURIComponent(secret)).join('[REDACTED]');
}
