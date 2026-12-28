/** Two notes with the same name would write over each other. Finds the other one, so both can be named to the user. */

import { TFile } from 'obsidian';
import type { App } from 'obsidian';
import { retirementOf } from '../gate';
import type { PluginSettings } from '../settings/settingsSchema';
import { isSamePath } from '../sync/claudeCodeSync';
import { strictName } from './names';
import { noteKind } from './noteSource';
import { destinationsOf, getTarget } from './registry';
import { marksOf } from './targetState';
import type { TargetId } from './types';

function noteAt(app: App, path: string): TFile | undefined {
	const file = app.vault.getAbstractFileByPath(path);
	return file instanceof TFile ? file : undefined;
}

/**
 * The note that already writes to `targetPath`. One that was deleted, renamed
 * since, or no longer sent to this target does not count: its mark is only a
 * leftover.
 */
export function findOwner(
	app: App,
	settings: PluginSettings,
	targetId: TargetId,
	notePath: string,
	baseName: string,
	targetPath: string
): string | undefined {
	const target = getTarget(targetId);
	const fileName = target.fileFor(baseName);
	for (const [otherPath, mark] of Object.entries(marksOf(settings, targetId))) {
		if (otherPath === notePath || !isSamePath(mark.targetPath, targetPath)) continue;
		const other = noteAt(app, otherPath);
		if (!other || target.fileFor(other.basename) !== fileName) continue;
		const frontmatter = app.metadataCache.getFileCache(other)?.frontmatter;
		const kind = noteKind(frontmatter?.type);
		// While the cache is cold, assume the note still writes there.
		if (frontmatter && (retirementOf(frontmatter) === 'block' || !(kind && destinationsOf(kind, frontmatter).includes(targetId)))) continue;
		return otherPath;
	}
	return undefined;
}

/** Same question for a block of a shared instructions file. Only a note that already wrote its block owns it. */
export function findBlockOwner(app: App, settings: PluginSettings, file: TFile, filePath: string): string | undefined {
	const name = strictName(file.basename);
	return Object.entries(settings.instructionFiles ?? {}).find(([otherPath, files]) => {
		if (otherPath === file.path || !files[filePath]) return false;
		const other = noteAt(app, otherPath);
		const frontmatter = other && app.metadataCache.getFileCache(other)?.frontmatter;
		return other !== undefined && strictName(other.basename) === name && !(frontmatter && retirementOf(frontmatter) === 'block');
	})?.[0];
}
