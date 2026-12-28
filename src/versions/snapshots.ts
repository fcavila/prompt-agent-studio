/**
 * Saved versions of a note, each one a `type: version` note in its own folder.
 * A version holds the text that reaches the model and the Properties that
 * change how it runs; answers, examples and tags are not part of it.
 */

import { TFile } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { versionsFolder } from '../storage/paths';
import { propertyName, propertyNames, readProperty } from '../storage/properties';
import { readNote } from '../storage/readNote';
import type { VaultStorage } from '../storage/vaultStorage';
import { TARGETS } from '../targets/registry';
import { readInstructionText, replaceInstructionText, versionedType } from './instructionText';
import type { VersionedType } from './instructionText';

/** Not `platform` nor the destinations: going back to an old text must not change where the note is written. */
const CONFIG_PROPERTIES = new Set([
	...propertyNames('description'),
	'llm_provider',
	'llm_model',
	...TARGETS.flatMap((target) => target.fields.map((field) => field.property)),
]);

export interface NoteState {
	type: VersionedType;
	text: string;
	config: Record<string, unknown>;
}

export interface Snapshot extends NoteState {
	number: number;
	savedAt: string;
	reason: string;
	file: TFile;
}

export interface VersionDeps {
	app: App;
	vaultStorage: VaultStorage;
}

function configOf(frontmatter: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(frontmatter).filter(([key]) => CONFIG_PROPERTIES.has(key)));
}

/** Throws for a note type without versions. */
export async function readNoteState(app: App, file: TFile): Promise<NoteState> {
	const { frontmatter, body } = readNote(await app.vault.read(file));
	const type = versionedType(frontmatter.type);
	if (!type) throw new Error(t('version.wrongType'));
	return { type, text: readInstructionText(type, body), config: configOf(frontmatter) };
}

/** Text form used to compare and to show differences: settings first, then the text. */
export function describeState({ text, config }: Pick<NoteState, 'text' | 'config'>): string {
	const lines = Object.keys(config)
		.sort()
		.map((key) => `${key}: ${JSON.stringify(config[key])}`);
	return [...lines, ...(lines.length > 0 ? [''] : []), text].join('\n');
}

export function sameState(a: NoteState, b: NoteState): boolean {
	return describeState(a) === describeState(b);
}

/** Newest first. An unreadable version note is skipped, never a reason to hide the others. */
export async function listSnapshots(app: App, notePath: string): Promise<Snapshot[]> {
	const found: Snapshot[] = [];
	for (const file of snapshotFiles(app)) {
		try {
			const { frontmatter, body } = readNote(await app.vault.read(file));
			const type = versionedType(readProperty(frontmatter, 'versionType'));
			const number = Number(readProperty(frontmatter, 'versionNumber'));
			if (readProperty(frontmatter, 'versionOf') !== notePath || !type || !Number.isInteger(number)) continue;
			found.push({
				type,
				number,
				text: body.replace(/\r\n/g, '\n').trim(),
				config: configOf(frontmatter),
				savedAt: textOf(readProperty(frontmatter, 'versionSavedAt')),
				reason: textOf(readProperty(frontmatter, 'versionReason')),
				file,
			});
		} catch (error) {
			console.error(`Prompt and Agent Studio: could not read the version ${file.path}`, error);
		}
	}
	return found.sort((a, b) => b.number - a.number);
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

/** By type too, so versions saved under a previous folder still count. */
function snapshotFiles(app: App): TFile[] {
	return app.vault
		.getMarkdownFiles()
		.filter(
			(file) =>
				file.path.startsWith(`${versionsFolder()}/`) ||
				app.metadataCache.getFileCache(file)?.frontmatter?.type === 'version'
		);
}

export type SaveResult = { created: true; number: number } | { created: false; number: number };

/** Saves the note as it is now. When nothing changed since the latest version, returns that one instead. */
export async function saveSnapshot({ app, vaultStorage }: VersionDeps, file: TFile, reason: string): Promise<SaveResult> {
	const state = await readNoteState(app, file);
	if (!state.text) throw new Error(t('version.empty'));
	const [latest] = await listSnapshots(app, file.path);
	if (latest && sameState(latest, state)) return { created: false, number: latest.number };

	const number = (latest?.number ?? 0) + 1;
	const base = `${file.basename}-v${number}`;
	let name = base;
	// Another note with the same title may already have a version with this number.
	for (let n = 2; app.vault.getAbstractFileByPath(`${versionsFolder()}/${name}.md`); n++) name = `${base}-${n}`;
	// The blank line keeps a text that starts with `---` from being taken for Properties.
	await vaultStorage.createNote(versionsFolder(), name, `\n${state.text}\n`, () => ({
		type: 'version',
		[propertyName('versionOf')]: file.path,
		[propertyName('versionType')]: state.type,
		[propertyName('versionNumber')]: number,
		[propertyName('versionSavedAt')]: window.moment().format('YYYY-MM-DD HH:mm'),
		[propertyName('versionReason')]: reason,
		...state.config,
	}));
	return { created: true, number };
}

/** Puts a version back in the note, saving the current state first so nothing is lost. */
export async function restoreSnapshot(deps: VersionDeps, file: TFile, snapshot: Snapshot): Promise<SaveResult> {
	const before = await readNoteState(deps.app, file);
	const saved = await saveSnapshot(deps, file, t('version.beforeRestore', { number: snapshot.number }));
	/** Inside the write itself, so an edit made since the copy was saved stops the restore instead of being lost. */
	const requireUnchanged = (unchanged: boolean): void => {
		if (!unchanged) throw new Error(t('version.changedMeanwhile'));
	};
	await deps.vaultStorage.editBodyAndFrontMatter(
		file,
		(body) => {
			requireUnchanged(readInstructionText(before.type, body) === before.text);
			return replaceInstructionText(snapshot.type, body, snapshot.text);
		},
		(frontmatter) => {
			const { type } = before;
			requireUnchanged(sameState({ type, text: '', config: configOf(frontmatter) }, { ...before, text: '' }));
			for (const key of Object.keys(configOf(frontmatter))) {
				if (!(key in snapshot.config)) delete frontmatter[key];
			}
			Object.assign(frontmatter, snapshot.config);
		}
	);
	return saved;
}

/**
 * Puts a new text in the note, saving the current one as a version first.
 * `before` is what the new text was made from: if the note is no longer that,
 * nothing is replaced.
 */
export async function replaceNoteText(
	deps: VersionDeps,
	file: TFile,
	before: NoteState,
	text: string,
	reason: string
): Promise<SaveResult> {
	if (!sameState(await readNoteState(deps.app, file), before)) throw new Error(t('improve.changed'));
	const saved = await saveSnapshot(deps, file, reason);
	await deps.vaultStorage.editContent(file, (raw) => {
		const { body, bodyStart } = readNote(raw);
		if (readInstructionText(before.type, body) !== before.text) throw new Error(t('improve.changed'));
		const next = replaceInstructionText(before.type, body, text);
		// A text with one of the plugin's own marks would break the note or lose its end.
		if (readInstructionText(before.type, next) !== text) throw new Error(t('improve.marks'));
		return raw.slice(0, bodyStart) + next;
	});
	return saved;
}

/** `v3` when the note is exactly its latest version, otherwise the word for "current". */
export async function versionLabel(app: App, file: TFile): Promise<string> {
	const [latest] = await listSnapshots(app, file.path);
	const isLatest = latest !== undefined && sameState(latest, await readNoteState(app, file));
	return isLatest ? `v${latest.number}` : t('version.current');
}

/** Properties that hold the path of another note, so a rename has to update them. */
const PATH_PROPERTIES = [...propertyNames('versionOf'), ...propertyNames('evalTarget'), ...propertyNames('runTarget'), ...propertyNames('runTest'), ...propertyNames('govNote')];

export async function updateNoteReferences(deps: VersionDeps, oldPath: string, newPath: string): Promise<void> {
	await movePathReferences(deps, (path) => (path === oldPath ? newPath : undefined));
}

/** `moved` returns the new path, or undefined for a path that did not change. */
export async function movePathReferences(
	{ app, vaultStorage }: VersionDeps,
	moved: (path: string) => string | undefined
): Promise<void> {
	const newValue = (frontmatter: Record<string, unknown>, property: string): string | undefined => {
		const path = frontmatter[property];
		return typeof path === 'string' ? moved(path) : undefined;
	};
	for (const file of app.vault.getMarkdownFiles()) {
		const cached: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
		const frontmatter = (cached ?? {}) as Record<string, unknown>;
		if (!PATH_PROPERTIES.some((property) => newValue(frontmatter, property) !== undefined)) continue;
		await vaultStorage.updateFrontMatter(file, (current) => {
			for (const property of PATH_PROPERTIES) {
				const path = newValue(current, property);
				if (path !== undefined) current[property] = path;
			}
		});
	}
}
