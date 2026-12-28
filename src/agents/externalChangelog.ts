/**
 * External changelog note (`changelogTarget: 'external'`). When the vault keeps
 * an agent note's history outside the note itself, the recorder writes each
 * stamp line into `<changelogFolder>/<basename>-changelog.md`, inside a
 * machine-owned block delimited by `<!-- pas:carimbos -->` /
 * `<!-- /pas:carimbos -->`. Everything outside that block (the human-written
 * `## Histórico`, the frontmatter) belongs to people and is never touched.
 *
 * The caller passes `today` and the already-normalized folder.
 *
 * Marker matching mirrors `agentAnchors.ts` (D-08): a marker is recognized
 * only when a line's full trimmed content equals it exactly, and a malformed
 * block is never repaired by inference — duplicate or out-of-order markers
 * throw, so the recorder surfaces a Notice and writes nothing.
 */

import { noteLanguage } from '../storage/paths';
import { propertyName } from '../storage/properties';
import { insertEntryAtTop } from './changelogEntry';

/** Both spellings are read; a new block is written in the language of the notes. */
const OPEN_MARKERS = ['<!-- pas:carimbos -->', '<!-- pas:stamps -->'];
const CLOSE_MARKERS = ['<!-- /pas:carimbos -->', '<!-- /pas:stamps -->'];

/** Heading, opening marker and closing marker of a new stamp block. */
function newBlock(): [string, string, string] {
	return noteLanguage() === 'pt'
		? ['## Carimbos automáticos', '<!-- pas:carimbos -->', '<!-- /pas:carimbos -->']
		: ['## Automatic entries', '<!-- pas:stamps -->', '<!-- /pas:stamps -->'];
}

/** `<folder>/<basename>-changelog.md`. The caller normalizes `folder` (needs `obsidian.normalizePath`). */
export function externalChangelogPath(folder: string, basename: string): string {
	return `${folder}/${basename}-changelog.md`;
}

export interface ExternalChangelogSkeletonInput {
	/** Basename of the agent note (no `.md`). */
	basename: string;
	/** Vault-relative path of the agent note WITHOUT `.md`, used for the wikilinks. */
	sourcePathNoExt: string;
	/** `YYYY-MM-DD`. */
	today: string;
}

/** Escapes a value for a double-quoted YAML scalar. */
function yamlQuote(value: string): string {
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * A new changelog note: Properties with a link to the agent, a heading for
 * what people write, and the stamp block. The block holds one blank line, the
 * shape `insertEntryAtTop()` converges to, so the first stamp does not reshape
 * the file.
 */
export function buildExternalChangelogSkeleton(input: ExternalChangelogSkeletonInput): string {
	const { basename, sourcePathNoExt, today } = input;
	const link = `[[${sourcePathNoExt}|${basename}]]`;
	const block = [newBlock()[0], '', newBlock()[1], '', newBlock()[2], ''];
	if (noteLanguage() === 'en') {
		return [
			'---',
			`title: ${yamlQuote(`${basename} — changelog`)}`,
			'type: changelog',
			`${propertyName('changelogOf')}: ${yamlQuote(link)}`,
			`created: ${today}`,
			`updated: ${today}`,
			'---',
			'',
			`# ${basename} — changelog`,
			'',
			`History of ${link}.`,
			'',
			'## History',
			'',
			...block,
		].join('\n');
	}
	return [
		'---',
		`title: ${yamlQuote(`${basename} — changelog`)}`,
		'type: changelog',
		'tags:',
		'  - agente-ia',
		'  - gestao-do-cofre',
		`${propertyName('changelogOf')}: ${yamlQuote(link)}`,
		`criado: ${today}`,
		`atualizado: ${today}`,
		'status: ativo',
		'---',
		'',
		`# ${basename} — changelog`,
		'',
		`Histórico de ${link}.`,
		'',
		'## Histórico',
		'',
		...block,
	].join('\n');
}

export type ParseCarimbosResult =
	| { ok: true; openLine: number; closeLine: number }
	| { ok: false; problem: 'missing' | 'duplicate' | 'out-of-order' };

/** Locates the stamp block by exact trimmed-line match. */
export function parseCarimbosRegion(content: string): ParseCarimbosResult {
	const lines = content.split('\n');
	const opens: number[] = [];
	const closes: number[] = [];
	lines.forEach((line, index) => {
		const trimmed = line.trim();
		if (OPEN_MARKERS.includes(trimmed)) opens.push(index);
		else if (CLOSE_MARKERS.includes(trimmed)) closes.push(index);
	});
	if (opens.length === 0 && closes.length === 0) return { ok: false, problem: 'missing' };
	if (opens.length !== 1 || closes.length !== 1) {
		return { ok: false, problem: opens.length > 1 || closes.length > 1 ? 'duplicate' : 'out-of-order' };
	}
	const openLine = opens[0] as number;
	const closeLine = closes[0] as number;
	if (closeLine < openLine) return { ok: false, problem: 'out-of-order' };
	return { ok: true, openLine, closeLine };
}

/**
 * Inserts `entryLine` at the top of the stamp block.
 * - Block present: newest on top, same shape rules as the in-note changelog.
 * - Block absent (a changelog created by hand without it): appends the
 *   heading and the block at the end of the file — purely additive, every
 *   existing byte above stays as it was.
 * - Duplicate / out-of-order markers: throws. Never repaired by inference.
 */
export function insertExternalChangelogEntry(content: string, entryLine: string): string {
	const parsed = parseCarimbosRegion(content);
	if (!parsed.ok) {
		if (parsed.problem === 'missing') {
			const base = content.replace(/\s+$/, '');
			const [heading, open, close] = newBlock();
			return [base, '', heading, '', open, entryLine, '', close, ''].join('\n');
		}
		throw new Error(`Cannot insert changelog stamp: the stamp block is ${parsed.problem} in this changelog note.`);
	}
	const lines = content.split('\n');
	const before = lines.slice(0, parsed.openLine + 1);
	const after = lines.slice(parsed.closeLine);
	const region = lines.slice(parsed.openLine + 1, parsed.closeLine).join('\n');
	const newRegion = insertEntryAtTop(region, entryLine);
	const newLines = newRegion === '' ? [] : newRegion.split('\n');
	return [...before, ...newLines, ...after].join('\n');
}
