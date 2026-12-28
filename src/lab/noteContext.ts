/** Values for `{{selection}}` and `{{note}}`: what the user has open besides the prompt itself. */

import type { App, TFile } from 'obsidian';
import { t } from '../i18n';
import { CONTEXT_VARIABLES } from '../prompts/variables';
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
