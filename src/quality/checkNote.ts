/** Checks a note against the rules of the places it is written to. Pure: reports, never blocks and never edits. */

import { t } from '../i18n';
import type { MessageKey } from '../i18n';
import { fieldValue } from '../targets/fields';
import { strictName } from '../targets/names';
import { propertyName } from '../storage/properties';
import { destinationsOf, getTarget } from '../targets/registry';
import type { NoteSource } from '../targets/types';
import { findSecret } from './secrets';

export interface QualityIssue {
	level: 'error' | 'warning';
	message: string;
}

const MAX_SKILL_DESCRIPTION = 1024;
const MAX_SKILL_COMPATIBILITY = 500;
const MAX_SKILL_LINES = 500;
/** Shorter than this, a description rarely says both what the item does and when to use it. */
const SHORT_DESCRIPTION = 40;

export function checkNote(source: NoteSource): QualityIssue[] {
	const issues: QualityIssue[] = [];
	const report = (level: QualityIssue['level'], key: MessageKey, params: Record<string, string | number> = {}) =>
		issues.push({ level, message: t(key, params) });
	const { kind, description, instructions, frontmatter, baseName } = source;
	const isSkill = kind === 'skill';
	const destinations = destinationsOf(kind, frontmatter);

	const required = isSkill || destinations.some((id) => getTarget(id).needsDescription);
	if (!description) report(required ? 'error' : 'warning', 'quality.noDescription', { property: propertyName('description') });
	else if (description.length < SHORT_DESCRIPTION) report('warning', 'quality.shortDescription');

	if (isSkill) {
		if (description.length > MAX_SKILL_DESCRIPTION) {
			report('error', 'quality.longDescription', { length: description.length, max: MAX_SKILL_DESCRIPTION });
		}
		const compatibility = frontmatter.skill_compatibility;
		if (typeof compatibility === 'string' && compatibility.length > MAX_SKILL_COMPATIBILITY) {
			report('error', 'quality.longCompatibility', { max: MAX_SKILL_COMPATIBILITY });
		}
		const lines = instructions.split('\n').length;
		if (lines > MAX_SKILL_LINES) report('warning', 'quality.longSkill', { lines, max: MAX_SKILL_LINES });
	}

	const name = strictName(baseName);
	if (!name) report('error', 'quality.noName');
	else if (isSkill && name !== baseName) report('warning', 'quality.renamed', { name });

	const secret = findSecret(`${description}\n${instructions}`);
	if (secret) report('error', 'quality.secret', { sample: secret });

	if (destinations.length === 0) report('warning', 'quality.noDestination');
	if (destinations.includes('cursor') && destinations.includes('claude-code')) report('warning', 'quality.cursorTwice');

	const checked = new Set<string>();
	for (const id of destinations) {
		const target = getTarget(id);
		if (target.maxInstructions !== undefined && instructions.length > target.maxInstructions) {
			report('error', 'sync.tooLong', { target: target.label, max: target.maxInstructions });
		}
		for (const field of target.fields) {
			const raw = frontmatter[field.property];
			if (raw === undefined || raw === null || raw === '' || checked.has(field.property)) continue;
			checked.add(field.property);
			const value = fieldValue(field, raw);
			if (value === undefined) {
				report('warning', 'quality.wrongType', { property: field.property, type: field.type });
			} else if (typeof value === 'string' && field.values && !field.values.includes(value)) {
				report('warning', 'quality.unknownValue', {
					property: field.property,
					value,
					values: field.values.join(', '),
				});
			}
		}
	}
	return issues;
}
