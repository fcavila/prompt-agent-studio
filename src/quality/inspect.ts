/** Looks in a file from outside for what a quick read would miss. A help, not a guarantee. Pure. */

/**
 * Characters that show nothing or reorder what is shown: zero-width ones,
 * direction controls, and the "tags" that can spell out a whole hidden text.
 * The joiners U+200C and U+200D are left out, because emoji and several languages need them.
 */
const INVISIBLE =
	// eslint-disable-next-line no-misleading-character-class -- each one is looked for by itself, on purpose
	/[\u00AD\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
/** The flags of England, Scotland and Wales are written with tags. */
const TAG_FLAG = /\u{1F3F4}[\u{E0020}-\u{E007E}]{1,8}\u{E007F}/gu;

/** The characters found, as `U+200B`, without repetition. */
export function invisibleCharacters(text: string): string[] {
	const visible = text.replace(/^\uFEFF/, '').replace(TAG_FLAG, '');
	const codes = (visible.match(INVISIBLE) ?? []).map((found) => found.codePointAt(0) ?? 0);
	return [...new Set(codes)].map((code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
}

/** The servers a text points to, without repetition. */
export function linkedHosts(text: string): string[] {
	const found = [...text.matchAll(/\bhttps?:\/\/(?:[^\s/@"'<>)\]]{1,200}@)?([a-z0-9.-]{1,253}|\[[0-9a-f:.]{2,45}\])/gi)];
	return [...new Set(found.map((match) => (match[1] ?? '').toLowerCase().replace(/\.+$/, '')).filter(Boolean))];
}

const PROGRAM =
	/\.(?:sh|bash|zsh|fish|command|ps1|psm1|bat|cmd|vbs|wsf|hta|exe|msi|com|scr|dll|so|dylib|app|jar|py|pyw|rb|pl|php|lua|js|mjs|cjs|ts|mts|cts|applescript|scpt|lnk)$/i;

export function isProgram(path: string): boolean {
	return PROGRAM.test(path);
}
