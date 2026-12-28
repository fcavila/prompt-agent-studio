/** Everything the Studio panel shows, read fresh from the vault and the disk. Never writes. */

import { Platform } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { checkNote } from '../quality/checkNote';
import type { QualityIssue } from '../quality/checkNote';
import type { PluginSettings } from '../settings/settingsSchema';
import { NOTE_TYPES } from '../storage/frontmatterSchema';
import type { NoteType } from '../storage/frontmatterSchema';
import { readNote } from '../storage/readNote';
import { compareWithDisk, locateTargetFile } from '../targets/locate';
import type { FileState } from '../targets/locate';
import { findBlockOwner, findOwner } from '../targets/owner';
import { noteKind, toNoteSource } from '../targets/noteSource';
import { destinationsOf, getTarget } from '../targets/registry';
import { compareInstructions, instructionFilesOf, readInstructions } from '../targets/syncInstructions';
import type { NoteSource } from '../targets/types';

export interface DestinationStatus {
	label: string;
	/** `blocked`: cannot be written until the user fixes what `detail` says. */
	state: FileState | 'blocked';
	/** The file's path, or the reason it is blocked. */
	detail: string;
	/** Present when note and file differ. */
	change?: { current: string; next: string };
}

export interface LibraryItem {
	file: TFile;
	type: NoteType;
	destinations: DestinationStatus[];
	issues: QualityIssue[];
}

export function noteTypeOf(app: App, file: TFile): NoteType | undefined {
	const type: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.type;
	return NOTE_TYPES.find((known) => known === type);
}

export async function loadLibrary(app: App, settings: PluginSettings): Promise<LibraryItem[]> {
	const items: Promise<LibraryItem>[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		const type = noteTypeOf(app, file);
		if (type) items.push(loadItem(app, settings, file, type));
	}
	return (await Promise.all(items)).sort((a, b) => a.file.basename.localeCompare(b.file.basename));
}

/** One unreadable note becomes one item with an error, never an empty panel. */
async function loadItem(app: App, settings: PluginSettings, file: TFile, type: NoteType): Promise<LibraryItem> {
	const item: LibraryItem = { file, type, destinations: [], issues: [] };
	if (type === 'prompt' || type === 'eval') return item;
	try {
		if (type === 'instructions') {
			if (Platform.isDesktopApp) item.destinations = await instructionStatuses(app, settings, file);
			return item;
		}
		const { frontmatter, body } = readNote(await app.vault.read(file));
		const kind = noteKind(type);
		if (!kind) return item;
		const read = toNoteSource(kind, file.basename, frontmatter, body);
		if (!read.ok) {
			item.issues = [{ level: 'error', message: read.message }];
			return item;
		}
		item.issues = checkNote(read.source);
		if (Platform.isDesktopApp) item.destinations = statusesOf(app, settings, file.path, read.source);
	} catch (error) {
		item.issues = [{ level: 'error', message: errorText(error) }];
	}
	return item;
}

function statusesOf(app: App, settings: PluginSettings, notePath: string, source: NoteSource): DestinationStatus[] {
	return destinationsOf(source.kind, source.frontmatter).map((id): DestinationStatus => {
		const { label } = getTarget(id);
		const located = locateTargetFile(settings, id, source.baseName);
		if (!located.ok) return { label, state: 'blocked', detail: located.message };
		const owner = findOwner(app, settings, id, notePath, source.baseName, located.path);
		if (owner) return { label, state: 'blocked', detail: t('sync.taken', { path: located.path, note: owner }) };
		try {
			const { state, current, next } = compareWithDisk(settings, id, notePath, located.path, source);
			return {
				label,
				state,
				detail: located.path,
				...(state === 'synced' ? {} : { change: { current: current ?? '', next } }),
			};
		} catch (error) {
			return { label, state: 'blocked', detail: errorText(error) };
		}
	});
}

async function instructionStatuses(app: App, settings: PluginSettings, file: TFile): Promise<DestinationStatus[]> {
	const instructions = await readInstructions(app, file);
	return instructionFilesOf(settings, file.path).map((path): DestinationStatus => {
		const label = path.split(/[\\/]/).slice(-2).join('/');
		const owner = findBlockOwner(app, settings, file, path);
		if (owner) return { label, state: 'blocked', detail: t('sync.taken', { path, note: owner }) };
		try {
			const { state, current, next, problem } = compareInstructions(settings, file, path, instructions);
			if (state === 'broken') {
				return { label, state: 'blocked', detail: t('instructions.broken', { path, problem: problem ?? '' }) };
			}
			return { label, state, detail: path, ...(state === 'synced' ? {} : { change: { current, next } }) };
		} catch (error) {
			return { label, state: 'blocked', detail: errorText(error) };
		}
	});
}
