import type { App, TFile } from 'obsidian';
import { parseAgentSections } from '../agents/agentAnchors';
import { t } from '../i18n';
import { readProperty } from '../storage/properties';
import { readNote } from '../storage/readNote';
import type { NoteKind, NoteSource } from './types';

export type NoteSourceProblem = 'anchors-broken' | 'no-system-prompt';

export type NoteSourceResult =
	| { ok: true; source: NoteSource }
	| { ok: false; reason: NoteSourceProblem; message: string };

export function noteKind(type: unknown): NoteKind | undefined {
	return type === 'agent' || type === 'skill' ? type : undefined;
}

/** Agent notes contribute only their System Prompt section; a skill note is its instructions, start to end. */
export function toNoteSource(
	kind: NoteKind,
	baseName: string,
	frontmatter: Record<string, unknown>,
	rawBody: string
): NoteSourceResult {
	const body = rawBody.replace(/\r\n/g, '\n');
	let instructions = body.trim();
	if (kind === 'agent') {
		const parsed = parseAgentSections(body);
		if (!parsed.ok) {
			const message = t('agent.anchorsBroken', { marker: parsed.marker, problem: parsed.problem });
			return { ok: false, reason: 'anchors-broken', message };
		}
		const region = parsed.sections.find((section) => section.id === 'system-prompt');
		instructions = (region?.content ?? '').split('\n').slice(1).join('\n').trim();
	}
	if (!instructions) {
		return {
			ok: false,
			reason: 'no-system-prompt',
			message: t(kind === 'agent' ? 'sync.noSystemPrompt' : 'sync.noSkillBody'),
		};
	}
	const written = readProperty(frontmatter, 'description');
	const description = typeof written === 'string' ? written.trim() : '';
	return { ok: true, source: { kind, baseName, description, instructions, frontmatter } };
}

export async function readNoteSource(app: App, file: TFile, kind: NoteKind): Promise<NoteSourceResult> {
	const { frontmatter, body } = readNote(await app.vault.read(file));
	return toNoteSource(kind, file.basename, frontmatter, body);
}
