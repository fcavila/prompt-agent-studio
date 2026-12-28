import type { TargetField } from './types';

function toList(value: unknown): string[] {
	const parts = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
	return parts.filter((part): part is string => typeof part === 'string').map((part) => part.trim()).filter(Boolean);
}

/** The value to write for `field`, or undefined to leave the key out. An empty key would change a tool's defaults. */
export function fieldValue(field: TargetField, value: unknown): unknown {
	switch (field.type) {
		case 'list': {
			const list = toList(value);
			return list.length > 0 ? list : undefined;
		}
		case 'csv':
		case 'spaced': {
			const text = Array.isArray(value) ? toList(value).join(field.type === 'csv' ? ', ' : ' ') : value;
			return typeof text === 'string' && text.trim() ? text.trim() : undefined;
		}
		case 'number': {
			const number = typeof value === 'string' && value.trim() ? Number(value) : value;
			return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
		}
		case 'boolean':
			return typeof value === 'boolean' ? value : undefined;
		case 'string':
			return typeof value === 'string' && value.trim() ? value.trim() : undefined;
	}
}

/** Built key by key from the target's own fields, so no other Property can reach a file outside the vault. */
export function renderFields(
	fields: readonly TargetField[],
	frontmatter: Record<string, unknown>
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const field of fields) {
		const value = fieldValue(field, frontmatter[field.property]);
		if (value !== undefined) out[field.key] = value;
	}
	return out;
}

/** The opposite direction: file keys back to note Properties, values untouched. */
export function readFields(fields: readonly TargetField[], data: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const field of fields) {
		if (data[field.key] !== undefined && data[field.key] !== null) out[field.property] = data[field.key];
	}
	return out;
}
