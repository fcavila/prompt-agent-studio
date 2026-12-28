/** Runs a prompt on the text selected in any note. That note changes only when the user says so, in the result window. */

import { Notice } from 'obsidian';
import type { App, Editor, MarkdownFileInfo, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { openRun } from '../privacy/outgoing';
import { parseVariables, substituteVariables } from '../prompts/variables';
import type { OpenFillModal } from '../prompts/variables';
import { providerName } from '../providers/profiles';
import { destinationFor } from '../runs/destination';
import { readModelChoice, writeModelChoice } from '../runs/modelChoice';
import type { OpenModelModal } from '../runs/modelChoice';
import { extractPromptBody } from '../search/noteParsing';
import type { PluginSettings } from '../settings/settingsSchema';
import { readNote } from '../storage/readNote';
import type { VaultStorage } from '../storage/vaultStorage';
import type { FinishedRun } from './runPrompt';
import { SelectionResultModal } from './SelectionResultModal';

export interface TextSelection {
	text: string;
	file: TFile;
	/** Puts `text` in place of the selection, or below it. False when the selected text is no longer there. */
	write: (text: string, where: 'replace' | 'below') => boolean;
}

/** Undefined when nothing is selected. */
export function readSelection(editor: Editor, view: MarkdownFileInfo): TextSelection | undefined {
	const { file } = view;
	const text = editor.getSelection();
	if (!file || !text.trim()) return undefined;
	const from = editor.getCursor('from');
	const to = editor.getCursor('to');
	return {
		text,
		file,
		write: (next, where) => {
			// The same editor may be showing another note by now, or the text may have moved.
			if (view.file !== file || editor.getRange(from, to) !== text) return false;
			if (where === 'replace') editor.replaceRange(next, from, to);
			else editor.replaceRange(`\n\n${next}`, to);
			return true;
		},
	};
}

export interface RunOnSelectionDeps {
	app: App;
	vaultStorage: VaultStorage;
	settings: PluginSettings;
	/** The prompt note. */
	file: TFile;
	selection: TextSelection;
	openModal: OpenModelModal;
	openFillModal: OpenFillModal;
	onFinished: (run: FinishedRun) => Promise<void>;
}

/** Without `{{selection}}`, the selected text goes at the end of the prompt. */
export function withSelection(promptBody: string): string {
	return parseVariables(promptBody).some(({ name }) => name === 'selection') ? promptBody : `${promptBody}\n\n{{selection}}`;
}

export async function runOnSelection(deps: RunOnSelectionDeps): Promise<void> {
	const { app, settings, file, selection } = deps;
	const raw = await app.vault.read(file);
	const written = extractPromptBody(raw);
	if (!written) {
		new Notice(t('run.empty'));
		return;
	}
	const promptBody = withSelection(written);
	const names = parseVariables(promptBody).filter(({ link }) => !link).map(({ name }) => name);
	const values = await deps.openFillModal(names, promptBody, 'Continue');
	if (!values) return;

	const saved = readModelChoice(readNote(raw).frontmatter, settings);
	const choice = saved ?? (await deps.openModal());
	if (!choice) return;
	if (!saved) await deps.vaultStorage.updateFrontMatter(file, (fm) => writeModelChoice(fm, choice));

	const destination = destinationFor(app, settings, choice);
	const prompt = substituteVariables(promptBody, values);
	const sources = [file, selection.file, ...(values.sources ?? [])];
	const permit = await openRun({ app, settings, purpose: 'use', sources, destinations: [destination], texts: [prompt] });
	if (!permit) return;

	const running = new Notice(t('run.running'), 0);
	const startedAt = Date.now();
	const outcome = await permit.send(destination, prompt).finally(() => running.hide());
	const seconds = (Date.now() - startedAt) / 1000;
	const provider = providerName(settings.providers, choice.provider);
	const text = outcome.ok ? outcome.text : t('run.failedInline', { error: outcome.error });
	if (outcome.ok) {
		new SelectionResultModal(app, {
			title: file.basename,
			model: `${provider} / ${choice.model}`,
			selection,
			answer: outcome.text,
			truncated: outcome.truncated,
		}).open();
	} else {
		new Notice(t('run.failedNotice', { provider, error: outcome.error }), 0);
	}
	await deps.onFinished({ choice, outcome, text, seconds, permit }).catch((error) => {
		new Notice(t('action.failed', { error: errorText(error) }));
	});
}
