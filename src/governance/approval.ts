/**
 * An approval is about one exact content. It holds a fingerprint of everything
 * that changes what the item does or why it was accepted, and stops being
 * valid when any of that changes. Undoing the change makes it valid again.
 */

import type { App, TFile } from 'obsidian';
import { readLinkedNotes } from '../lab/noteContext';
import { readNote } from '../storage/readNote';
import { hashContent } from '../sync/claudeCodeSync';
import { describeState, readNoteState } from '../versions/snapshots';
import { dateText, daysFromNow } from './dates';
import type { Decision } from './decisions';
import { detectTraits } from './detect';
import { readRecord } from './record';
import type { GovernanceRecord, Status, Trait } from './record';

/** `changed` and `expired`: it was approved, and that no longer counts. */
export type Standing = Status | 'changed' | 'expired';

export const EXPIRING_DAYS = 15;

export interface Subject {
	frontmatter: Record<string, unknown>;
	record: GovernanceRecord;
	detected: Trait[];
}

export async function readSubject(app: App, file: TFile): Promise<Subject> {
	const { frontmatter, body } = readNote(await app.vault.read(file));
	const detected = detectTraits(frontmatter, body);
	return { frontmatter, detected, record: readRecord(frontmatter, detected) };
}

export interface ApprovedContent {
	fingerprint: string;
	/** Settings first, then the text: what a version also shows. */
	text: string;
	/** Names of the linked notes whose text is part of the prompt. */
	linked: string[];
	problems: string[];
}

export async function readContent(app: App, file: TFile, { purpose, data, risk }: GovernanceRecord): Promise<ApprovedContent> {
	const state = await readNoteState(app, file);
	const { type, text } = state;
	const config = { ...state.config };
	if (type !== 'prompt') {
		// Only says which model the plugin tests it with; the tools have a model of their own.
		delete config.llm_provider;
		delete config.llm_model;
	}
	const links = type === 'prompt' ? await readLinkedNotes(app, [text], file.path) : undefined;
	const linked = [...(links?.values ?? [])].sort(([a], [b]) => (a < b ? -1 : 1));
	const parts = [describeState({ text, config }), linked, purpose, data, risk];
	return {
		fingerprint: hashContent(JSON.stringify(parts)).slice(0, 32),
		text: text && describeState(state),
		linked: (links?.sources ?? []).map(({ basename }) => basename),
		problems: links?.problems ?? [],
	};
}

/** The Property alone proves nothing: `last`, from the history, has to confirm it. */
export async function standingOf(app: App, file: TFile, record: GovernanceRecord, last: Decision | undefined): Promise<Standing> {
	if (record.status !== 'approved') return record.status;
	if (!last || last.kind === 'status') return 'review';
	const { fingerprint } = await readContent(app, file, record);
	if (fingerprint !== last.fingerprint) return 'changed';
	return last.validUntil < dateText(new Date()) ? 'expired' : 'approved';
}

export const isExpiring = (standing: Standing, last: Decision | undefined): boolean =>
	standing === 'expired' || (standing === 'approved' && last !== undefined && last.validUntil <= daysFromNow(EXPIRING_DAYS));
