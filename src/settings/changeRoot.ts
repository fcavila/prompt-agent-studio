/** Changing the plugin's folder, from the settings or from the setup guide. */

import { Notice } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, t } from '../i18n';
import { FolderBusyError, moveProblem, moveRootFolder } from '../storage/moveRoot';
import { movedPath } from '../storage/paths';
import type { NoteLanguage } from '../storage/paths';
import type { VaultStorage } from '../storage/vaultStorage';
import { ChoiceModal } from '../views/ChoiceModal';
import type { PluginSettings } from './settingsSchema';

/** The part of the plugin these screens need. */
export interface SettingsHost {
	app: App;
	settings: PluginSettings;
	vaultStorage: VaultStorage;
	saveSettings(): Promise<void>;
	applyNoteFormat(format: { rootFolder: string; noteLanguage: NoteLanguage }): void;
}

/** `to` is already clean. Asks what to do with the notes of the current folder, when there is one. */
export function changeRootFolder(host: SettingsHost, to: string, onChanged: () => void): void {
	const { app, settings } = host;
	const from = settings.rootFolder;
	const use = async (): Promise<void> => {
		settings.rootFolder = to;
		settings.changelogFolder = movedPath(settings.changelogFolder, from, to) ?? settings.changelogFolder;
		host.applyNoteFormat(settings);
		await host.saveSettings();
		onChanged();
	};
	const move = async (): Promise<void> => {
		await moveRootFolder(app, host.vaultStorage, from, to);
		await use();
		new Notice(t('folder.moved', { folder: to }));
	};
	const report = (error: unknown) =>
		new Notice(
			error instanceof FolderBusyError
				? `Prompt and Agent Studio: ${error.message}`
				: t('folder.failed', { error: errorText(error) }),
			0
		);
	if (!app.vault.getAbstractFileByPath(from)) {
		use().catch(report);
		return;
	}
	const problem = moveProblem(app, from, to);
	const body = t('folder.body', { from, to });
	new ChoiceModal(app, { heading: t('folder.heading'), body: problem ? `${body} ${problem}` : body }, [
		{ label: t('folder.keep'), run: () => void use().catch(report) },
		...(problem ? [] : [{ label: t('folder.move'), main: true, run: () => void move().catch(report) }]),
	]).open();
}
