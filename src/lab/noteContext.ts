/** Values taken from notes: `{{selection}}`, `{{note}}` and `{{[[Linked note]]}}`. */

import { getLinkpath } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { t } from '../i18n';
import { CONTEXT_VARIABLES, linkedNotes } from '../prompts/variables';
import { extractPromptBody } from '../search/noteParsing';
import { readNote } from '../storage/readNote';

export type Prefill = Map<string, { value: string; hint: string }>;

function selectionIn(app: App, file: TFile): string {
	for (const { view } of app.workspace.getLeavesOfType('markdown')) {
		const { file: open, editor } = view as { file?: TFile | null; editor?: { getSelection(): string } };
		const selected = open?.path === file.path ? editor?.getSelection() : '';
		if (selected) return selected;
	}
	return '';
}

/** Shown in the form, with the note's name, before anything is sent. */
export async function contextValues(app: App, source: TFile | null, names: string[]): Promise<Prefill> {
	const values: Prefill = new Map();
	for (const name of CONTEXT_VARIABLES) {
		if (!names.includes(name)) continue;
		if (!source) {
			values.set(name, { value: '', hint: t('vars.noNote') });
			continue;
		}
		const value =
			name === 'selection' ? selectionIn(app, source) : readNote(await app.vault.cachedRead(source)).body.trim();
		const key = value ? 'vars.fromNote' : name === 'selection' ? 'vars.noSelection' : 'vars.emptyNote';
		values.set(name, { value, hint: t(key, { note: source.basename }) });
	}
	return values;
}

export interface LinkedText {
	/** By variable name, brackets included. */
	values: Map<string, string>;
	sources: TFile[];
	/** One sentence for each link that cannot be used. */
	problems: string[];
}

/** The text of every note linked with `{{[[Note]]}}`. One level only: a link inside that text stays as written. */
export async function readLinkedNotes(app: App, texts: string[], sourcePath: string): Promise<LinkedText> {
	const result: LinkedText = { values: new Map(), sources: [], problems: [] };
	for (const { name, link } of texts.flatMap(linkedNotes)) {
		if (result.values.has(name)) continue;
		if (link.includes('#')) {
			result.problems.push(t('vars.linkWhole', { name }));
			continue;
		}
		const file = app.metadataCache.getFirstLinkpathDest(getLinkpath(link), sourcePath);
		if (file?.extension !== 'md') {
			result.problems.push(t('vars.linkMissing', { name }));
			continue;
		}
		// Saved answers of a prompt note are not part of its text.
		result.values.set(name, extractPromptBody(await app.vault.read(file)));
		result.sources.push(file);
	}
	return result;
}
