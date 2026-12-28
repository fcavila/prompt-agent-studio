/** Finds personal and secret data in a text about to be sent, and swaps it for codes such as `[EMAIL_1]`. Pure. */

import { SECRET_PATTERNS } from '../quality/secrets';

export type SensitiveKind = 'SECRET' | 'PASSWORD' | 'EMAIL' | 'CPF' | 'CNPJ';

export interface SensitiveItem {
	kind: SensitiveKind;
	value: string;
	start: number;
}

/**
 * Every quantifier is bounded or cannot overlap its neighbour, so a long text
 * stays linear. When a pattern has a group, only the group is the value. No
 * lookbehind: iOS before 16.4 cannot load a file that has one.
 */
const PATTERNS: ReadonlyArray<{ kind: SensitiveKind; pattern: RegExp; valid?: (value: string) => boolean }> = [
	...SECRET_PATTERNS.map((pattern) => ({ kind: 'SECRET' as const, pattern })),
	// scheme://user:password@host
	{ kind: 'PASSWORD', pattern: /[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]{1,100}:([^\s/@]{1,200})@/i },
	{ kind: 'PASSWORD', pattern: /(?:password|passwd|passphrase|pwd|senha)["']?[ \t]{0,5}[:=][ \t]{0,5}["']?([^\s"'`]{4,200})/i },
	{ kind: 'EMAIL', pattern: /[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,8}/i },
	{ kind: 'CPF', pattern: /(?:^|[^\d.-])(\d{3}\.?\d{3}\.?\d{3}-?\d{2})(?!\d)/, valid: isCpf },
	// Since 2026 a CNPJ may have letters. Those are only recognized with punctuation: 14 loose characters are too common.
	{
		kind: 'CNPJ',
		pattern: /(?:^|[^A-Z\d.-])(\d{14}|[A-Z\d]{2}\.[A-Z\d]{3}\.[A-Z\d]{3}\/[A-Z\d]{4}-\d{2})(?!\d)/i,
		valid: isCnpj,
	},
];

/** Digits 0-9 are worth 0-9 and letters continue from 17, as the CNPJ rule defines. */
const worth = (character: string) => character.charCodeAt(0) - 48;

function checkDigit(values: number[], maxWeight: number): number {
	let weight = 2;
	let total = 0;
	for (const value of [...values].reverse()) {
		total += value * weight;
		weight = weight === maxWeight ? 2 : weight + 1;
	}
	const rest = total % 11;
	return rest < 2 ? 0 : 11 - rest;
}

function hasValidDigits(text: string, maxWeight: number): boolean {
	const values = [...text.toUpperCase().replace(/[^A-Z\d]/g, '')].map(worth);
	if (values.every((value) => value === values[0])) return false;
	const base = values.slice(0, -2);
	const first = checkDigit(base, maxWeight);
	const [firstGiven, secondGiven] = values.slice(-2);
	return first === firstGiven && checkDigit([...base, first], maxWeight) === secondGiven;
}

function isCpf(text: string): boolean {
	return hasValidDigits(text, 11);
}

function isCnpj(text: string): boolean {
	return hasValidDigits(text, 9);
}

/** In order, without overlaps: where two patterns meet, the one that starts first wins. */
export function findSensitive(text: string): SensitiveItem[] {
	const found: SensitiveItem[] = [];
	for (const { kind, pattern, valid } of PATTERNS) {
		for (const match of text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))) {
			const value = match[1] ?? match[0];
			if (valid && !valid(value)) continue;
			found.push({ kind, value, start: match.index + (match[1] ? match[0].lastIndexOf(value) : 0) });
		}
	}
	found.sort((a, b) => a.start - b.start || b.value.length - a.value.length);
	let end = 0;
	return found.filter((item) => {
		if (item.start < end) return false;
		end = item.start + item.value.length;
		return true;
	});
}

/** Enough to recognize the value on screen, never the whole of it. */
export function preview({ value }: SensitiveItem): string {
	return `${value.slice(0, Math.min(4, Math.floor(value.length / 3)))}…`;
}

/** The table that turns codes back into values. It lives only in memory, for one run. */
export class Codes {
	private byValue = new Map<string, string>();
	private byCode = new Map<string, string>();
	private counts = new Map<SensitiveKind, number>();

	/** True once some value was swapped. */
	get used(): boolean {
		return this.byCode.size > 0;
	}

	hide(text: string): string {
		let result = '';
		let end = 0;
		for (const { kind, value, start } of findSensitive(text)) {
			result += text.slice(end, start) + this.codeFor(kind, value, text);
			end = start + value.length;
		}
		return result + text.slice(end);
	}

	/** One pass, so a value that looks like a code is not replaced again. */
	restore(text: string): string {
		return text.replace(/\[[A-Z]+_\d+\]/g, (code) => this.byCode.get(code) ?? code);
	}

	private codeFor(kind: SensitiveKind, value: string, text: string): string {
		const known = this.byValue.get(value);
		if (known) return known;
		let count = this.counts.get(kind) ?? 0;
		let code: string;
		// The text may already have something written exactly like a code.
		do code = `[${kind}_${++count}]`;
		while (text.includes(code));
		this.counts.set(kind, count);
		this.byValue.set(value, code);
		this.byCode.set(code, value);
		return code;
	}
}
