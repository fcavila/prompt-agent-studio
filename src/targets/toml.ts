/**
 * The part of TOML a Codex agent file needs: top-level keys. Strings, numbers
 * and booleans are read; anything else, tables included, is kept as raw text
 * so it can be written back exactly as it was.
 */

export interface TomlEntry {
	/** First segment of the key; empty for a comment line. */
	key: string;
	raw: string;
	/** Undefined when the value is not a string, number or boolean, or the key is dotted. */
	value?: string | number | boolean;
}

export interface TomlFile {
	entries: TomlEntry[];
	/** From the first `[table]` header to the end of the file, untouched. */
	tables: string;
	tableNames: string[];
}

const KEY = /[ \t]*(?:"([^"\\\n]*)"|'([^'\n]*)'|([A-Za-z0-9_-]+))[ \t]*(?=[.=])/y;
const TABLE_NAME = /^[ \t]*\[\[?[ \t]*["']?([A-Za-z0-9_-]+)/gm;

/** Throws on invalid syntax in the top-level part. Expects `\n` line endings. */
export function readToml(text: string): TomlFile {
	const entries: TomlEntry[] = [];
	let at = 0;
	while (at < text.length) {
		const lineEnd = endOfLine(text, at);
		const line = text.slice(at, lineEnd).trim();
		if (line.startsWith('[')) break;
		if (line === '' || line.startsWith('#')) {
			if (line) entries.push({ key: '', raw: line });
			at = lineEnd + 1;
			continue;
		}
		const { entry, end } = readEntry(text, at);
		if (entry.value !== undefined && entries.some((other) => other.key === entry.key)) {
			throw new Error(`TOML: "${entry.key}" appears twice`);
		}
		entries.push(entry);
		at = end + 1;
	}
	const tables = text.slice(at).trim();
	return { entries, tables, tableNames: [...tables.matchAll(TABLE_NAME)].map((match) => match[1] ?? '') };
}

function endOfLine(text: string, from: number): number {
	const end = text.indexOf('\n', from);
	return end === -1 ? text.length : end;
}

function readEntry(text: string, start: number): { entry: TomlEntry; end: number } {
	const invalid = () => new Error(`TOML: invalid line "${text.slice(start, endOfLine(text, start)).slice(0, 60)}"`);
	let at = start;
	let key: string | undefined;
	let dotted = false;
	for (;;) {
		KEY.lastIndex = at;
		const match = KEY.exec(text);
		if (!match) throw invalid();
		if (key === undefined) key = match[1] ?? match[2] ?? match[3] ?? '';
		else dotted = true;
		at = KEY.lastIndex;
		if (text[at++] === '=') break;
	}
	while (text[at] === ' ' || text[at] === '\t') at++;

	const valueStart = at;
	let depth = 0;
	let value: TomlEntry['value'];
	while (at < text.length) {
		const char = text[at];
		if (char === '"' || char === "'") {
			const string = readString(text, at);
			if (at === valueStart) value = string.value;
			at = string.end;
			continue;
		}
		if (char === '#') {
			at = endOfLine(text, at);
			continue;
		}
		if (char === '\n' && depth === 0) break;
		if (char === '[' || char === '{') depth++;
		if (char === ']' || char === '}') depth--;
		at++;
	}
	if (depth !== 0 || at === valueStart) throw invalid();
	const bare = text.slice(valueStart, at).replace(/#.*$/, '').trim();
	if (bare === 'true' || bare === 'false') value = bare === 'true';
	else if (/^[+-]?\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?$/.test(bare)) value = Number(bare.replace(/_/g, ''));
	const raw = text.slice(start, at).trimEnd();
	return { entry: { key, raw, ...(value === undefined || dotted ? {} : { value }) }, end: at };
}

function readString(text: string, start: number): { value: string; end: number } {
	const quote = text[start] ?? '';
	const literal = quote === "'";
	const triple = quote.repeat(3);
	const multiline = text.startsWith(triple, start);
	const close = multiline ? triple : quote;
	let at = start + close.length;
	if (multiline && text[at] === '\n') at++;
	let value = '';
	for (;;) {
		if (at >= text.length || (!multiline && text[at] === '\n')) throw new Error('TOML: a string is not closed');
		if (text.startsWith(close, at)) {
			at += close.length;
			// Up to two quotes may touch the closing ones: `""""end"""""`.
			for (let extra = 0; multiline && extra < 2 && text[at] === quote; extra++, at++) value += quote;
			return { value, end: at };
		}
		if (!literal && text[at] === '\\') {
			const escape = readEscape(text, at, multiline);
			value += escape.value;
			at = escape.end;
		} else {
			value += text[at++];
		}
	}
}

const SIMPLE_ESCAPES: Record<string, string> = {
	b: '\b',
	t: '\t',
	n: '\n',
	f: '\f',
	r: '\r',
	e: '\u001b',
	'"': '"',
	'\\': '\\',
};
const HEX_DIGITS: Record<string, number> = { x: 2, u: 4, U: 8 };

function readEscape(text: string, at: number, multiline: boolean): { value: string; end: number } {
	const letter = text[at + 1] ?? '';
	const simple = SIMPLE_ESCAPES[letter];
	if (simple !== undefined) return { value: simple, end: at + 2 };
	const digits = HEX_DIGITS[letter];
	if (digits !== undefined) {
		const hex = text.slice(at + 2, at + 2 + digits);
		if (new RegExp(`^[0-9A-Fa-f]{${digits}}$`).test(hex)) {
			return { value: String.fromCodePoint(parseInt(hex, 16)), end: at + 2 + digits };
		}
	}
	// A backslash at the end of a line joins it to the next text.
	const joined = multiline ? /^\\[ \t]*\n\s*/.exec(text.slice(at)) : null;
	if (joined) return { value: '', end: at + joined[0].length };
	throw new Error(`TOML: invalid escape "\\${letter}"`);
}

// eslint-disable-next-line no-control-regex -- TOML forbids these characters in strings.
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const escapeControls = (text: string) =>
	text.replace(CONTROL_CHARACTERS, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function tomlValue(value: string | number | boolean): string {
	return typeof value === 'string' ? escapeControls(JSON.stringify(value)) : String(value);
}

/** A block string. The reader gets `text` plus the final line break. */
export function tomlBlock(text: string): string {
	return `"""\n${escapeControls(text.replace(/\\/g, '\\\\').replace(/"""/g, '""\\"'))}\n"""`;
}
