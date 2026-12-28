/** The text of a note that reaches a model or a file: what a version stores and a test runs. */

import { AGENT_SECTION_HEADINGS, parseAgentSections, replaceSectionContent } from '../agents/agentAnchors';
import { t } from '../i18n';
import { findResponseBoundary } from '../search/noteParsing';

export const VERSIONED_TYPES = ['prompt', 'agent', 'skill', 'instructions'] as const;
export type VersionedType = (typeof VERSIONED_TYPES)[number];

export function versionedType(type: unknown): VersionedType | undefined {
	return VERSIONED_TYPES.find((known) => known === type);
}

/** `body` comes without frontmatter. Throws when an agent's sections are damaged. */
export function readInstructionText(type: VersionedType, body: string): string {
	const text = body.replace(/\r\n/g, '\n');
	if (type === 'agent') {
		const parsed = parseAgentSections(text);
		if (!parsed.ok) throw new Error(t('agent.anchorsBroken', { marker: parsed.marker, problem: parsed.problem }));
		const region = parsed.sections.find((section) => section.id === 'system-prompt');
		return (region?.content ?? '').split('\n').slice(1).join('\n').trim();
	}
	const boundary = type === 'prompt' ? findResponseBoundary(text) : null;
	return (boundary ? text.slice(0, boundary.start) : text).trim();
}

/** `original` with that text replaced and everything else (answers, examples, changelog) kept. */
export function replaceInstructionText(type: VersionedType, original: string, text: string): string {
	const body = original.replace(/\r\n/g, '\n');
	if (type === 'agent') {
		return replaceSectionContent(body, 'system-prompt', `${AGENT_SECTION_HEADINGS['system-prompt']}\n\n${text}\n`);
	}
	const boundary = type === 'prompt' ? findResponseBoundary(body) : null;
	return boundary ? `${text}\n\n${body.slice(boundary.start)}` : `${text}\n`;
}
