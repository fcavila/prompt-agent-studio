/** Everything the Studio panel shows, read fresh from the vault and the disk. Never writes. */

import { Platform } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { errorText } from '../i18n';
import { checkNote } from '../quality/checkNote';
import type { QualityIssue } from '../quality/checkNote';
import { TestIndex } from '../evals/testState';
import type { TestState } from '../evals/testState';
import type { PluginSettings } from '../settings/settingsSchema';
import { NOTE_TYPES } from '../storage/frontmatterSchema';
import type { NoteType } from '../storage/frontmatterSchema';
import { readNote } from '../storage/readNote';
import type { FileState } from '../targets/locate';
import { noteKind, toNoteSource } from '../targets/noteSource';
import { planNote } from '../targets/planSync';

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
	/** Absent when the note has no test. */
	test?: TestState;
	/** Added by the governance module when it is on. */
	record?: RecordSummary;
}

export interface RecordSummary {
	label: string;
	hint: string;
	/** `outdated`: it was approved, and changed or expired since. */
	state: 'incomplete' | 'recorded' | 'approved' | 'outdated' | 'retired';
	/** The approval ended or is about to. */
	isExpiring: boolean;
}

export function noteTypeOf(app: App, file: TFile): NoteType | undefined {
	const type: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.type;
	return NOTE_TYPES.find((known) => known === type);
}

export async function loadLibrary(app: App, settings: PluginSettings): Promise<LibraryItem[]> {
	const items: Promise<LibraryItem>[] = [];
	const tests = new TestIndex(app, settings);
	for (const file of app.vault.getMarkdownFiles()) {
		const type = noteTypeOf(app, file);
		if (type) items.push(loadItem(app, settings, file, type, tests));
	}
	return (await Promise.all(items)).sort((a, b) => a.file.basename.localeCompare(b.file.basename));
}

/** One unreadable note becomes one item with an error, never an empty panel. */
async function loadItem(
	app: App,
	settings: PluginSettings,
	file: TFile,
	type: NoteType,
	tests: TestIndex
): Promise<LibraryItem> {
	const item: LibraryItem = { file, type, destinations: [], issues: [] };
	if (type === 'eval') return item;
	try {
		item.test = await tests.stateOf(file);
		if (type === 'prompt') return item;
		if (Platform.isDesktopApp) item.destinations = await statusesOf(app, settings, file);
		if (type === 'instructions') return item;
		const { frontmatter, body } = readNote(await app.vault.read(file));
		const kind = noteKind(type);
		if (!kind) return item;
		const read = toNoteSource(kind, file.basename, frontmatter, body);
		if (!read.ok) {
			item.issues = [{ level: 'error', message: read.message }];
			return item;
		}
		item.issues = checkNote(read.source);
	} catch (error) {
		item.issues = [{ level: 'error', message: errorText(error) }];
	}
	return item;
}

async function statusesOf(app: App, settings: PluginSettings, file: TFile): Promise<DestinationStatus[]> {
	const { items } = await planNote(app, settings, file);
	return items
		.filter((item) => item.state !== 'remove')
		.map(({ label, state, path, problem, current, next }) => ({
			label,
			state: state as DestinationStatus['state'],
			detail: problem?.message ?? path,
			...(state === 'synced' || state === 'blocked' ? {} : { change: { current, next } }),
		}));
}
