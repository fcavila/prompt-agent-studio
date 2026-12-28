/** Moves the plugin's folder inside the vault, together with everything that refers to it by path. */

import { TFolder } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { movePathReferences } from '../versions/snapshots';
import { movedPath } from './paths';
import type { VaultStorage } from './vaultStorage';

/** Undefined when the folder can be moved; otherwise the reason it cannot. */
export function moveProblem(app: App, from: string, to: string): string | undefined {
	if (movedPath(to, from, '') !== undefined) return t('folder.inside');
	if (app.vault.getAbstractFileByPath(to)) return t('folder.taken', { folder: to });
	return undefined;
}

export async function moveRootFolder(app: App, vaultStorage: VaultStorage, from: string, to: string): Promise<void> {
	const problem = moveProblem(app, from, to);
	if (problem) throw new Error(problem);
	const folder = app.vault.getAbstractFileByPath(from);
	if (!(folder instanceof TFolder)) return;
	const parent = to.split('/').slice(0, -1).join('/');
	if (parent) await vaultStorage.ensureFolder(parent);
	// Unlike `vault.rename`, this also updates the links that point to the moved notes.
	await app.fileManager.renameFile(folder, to);
	await movePathReferences({ app, vaultStorage }, (path) => movedPath(path, from, to));
	await updateBases(app, from, to);
}

/** The Bases filter by folder. Only quoted paths inside the old folder change; the rest of the file is the user's. */
async function updateBases(app: App, from: string, to: string): Promise<void> {
	for (const file of app.vault.getFiles()) {
		if (file.extension !== 'base' || movedPath(file.path, to, to) === undefined) continue;
		await app.vault.process(file, (text) => text.split(`"${from}/`).join(`"${to}/`).split(`"${from}"`).join(`"${to}"`));
	}
}
