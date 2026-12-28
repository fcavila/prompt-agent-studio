/** What a sync would do, file by file. Reads the notes and the disk, and never writes. */

import { Platform } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { findSecret } from '../quality/secrets';
import type { PluginSettings } from '../settings/settingsSchema';
import { propertyName } from '../storage/properties';
import { readNote } from '../storage/readNote';
import * as externalFiles from '../sync/claudeCodeSync';
import { planInstructions } from './planInstructions';
import { compareWithDisk, locateTargetFile } from './locate';
import type { FileState, LocateProblem } from './locate';
import { noteKind, toNoteSource } from './noteSource';
import type { NoteSourceProblem, NoteSourceResult } from './noteSource';
import { findOwner } from './owner';
import { destinationsOf, getTarget } from './registry';
import { marksOf } from './targetState';
import type { NoteKind, TargetId } from './types';

export type BlockReason = LocateProblem | NoteSourceProblem | 'no-description' | 'too-long' | 'taken' | 'broken';

export interface PlanItem {
	file: TFile;
	/** Absent for a block in a shared instructions file. */
	targetId?: TargetId;
	/** Name of the destination. */
	label: string;
	path: string;
	/** `blocked`: cannot be written until the user fixes what `problem` says. `remove`: the file of the note's previous name. */
	state: FileState | 'blocked' | 'remove';
	problem?: { reason: BlockReason; message: string };
	/** What the user compares: the whole file, or only the note's own block. */
	current: string;
	next: string;
	/** The start of what looks like a key in the text. */
	secret?: string;
	notes: string[];
	/** The whole file, exactly as read and as it would be written. `null`: no file. */
	before: string | null;
	after: string | null;
	/** Hash the sync mark gets. */
	markHash: string;
	/** Folder of the target. */
	folder?: string;
}

export type NotePlan =
	| { items: PlanItem[]; problem?: undefined }
	/** The note as a whole cannot be synced. */
	| { items: []; problem: { reason: 'not-syncable' | 'no-destination' | 'desktop-only'; message: string } };

export function blocked(
	base: Pick<PlanItem, 'file' | 'targetId' | 'label' | 'path'>,
	reason: BlockReason,
	message: string
): PlanItem {
	const problem = { reason, message };
	return { ...base, state: 'blocked', problem, current: '', next: '', notes: [], before: null, after: null, markHash: '' };
}

/** Throws only when the note itself cannot be read. */
export async function planNote(app: App, settings: PluginSettings, file: TFile): Promise<NotePlan> {
	const { frontmatter, body } = readNote(await app.vault.read(file));
	const kind = noteKind(frontmatter.type);
	const isInstructions = frontmatter.type === 'instructions';
	if (!kind && !isInstructions) return { items: [], problem: { reason: 'not-syncable', message: t('sync.notSyncable') } };
	if (!Platform.isDesktopApp) return { items: [], problem: { reason: 'desktop-only', message: t('sync.desktopOnly') } };

	const items = kind
		? planTargets(app, settings, file, kind, frontmatter, body)
		: planInstructions(app, settings, file, body.replace(/\r\n/g, '\n').trim());
	if (items.length > 0) return { items };
	const message = kind ? noDestinationMessage(frontmatter) : t('instructions.noFiles');
	return { items: [], problem: { reason: 'no-destination', message } };
}

/** The plan of many notes. A note without destinations is skipped, and one that cannot be read becomes a blocked item. */
export async function planNotes(app: App, settings: PluginSettings, files: TFile[]): Promise<PlanItem[]> {
	const items: PlanItem[] = [];
	const takenBy = new Map<string, string>();
	for (const file of files) {
		let planned: PlanItem[];
		try {
			planned = (await planNote(app, settings, file)).items;
		} catch (error) {
			const message = t('sync.readFailed', { path: file.path, error: errorText(error) });
			planned = [blocked({ file, label: file.basename, path: file.path }, 'write-failed', message)];
		}
		for (const item of planned) {
			const key = item.path.toLowerCase();
			const other = takenBy.get(key);
			// Two notes that were never synced can want the same file. Blocks share one, so they are left out.
			if (item.targetId && item.state !== 'blocked' && item.state !== 'remove') {
				if (other && other !== file.path) {
					items.push(blocked(item, 'taken', t('sync.taken', { path: item.path, note: other })));
					continue;
				}
				takenBy.set(key, file.path);
			}
			items.push(item);
		}
	}
	return items;
}

function planTargets(
	app: App,
	settings: PluginSettings,
	file: TFile,
	kind: NoteKind,
	frontmatter: Record<string, unknown>,
	body: string
): PlanItem[] {
	const read = toNoteSource(kind, file.basename, frontmatter, body);
	return destinationsOf(kind, frontmatter).flatMap((id) => planTarget(app, settings, file, id, read));
}

function planTarget(
	app: App,
	settings: PluginSettings,
	file: TFile,
	targetId: TargetId,
	read: NoteSourceResult
): PlanItem[] {
	const target = getTarget(targetId);
	const base = { file, targetId, label: target.label, path: '' };
	const located = locateTargetFile(settings, targetId, file.basename);
	if (!located.ok) return [blocked(base, located.reason, located.message)];
	const { path, folder } = located;
	base.path = path;

	const owner = findOwner(app, settings, targetId, file.path, file.basename, path);
	if (owner) return [blocked(base, 'taken', t('sync.taken', { path, note: owner }))];
	if (!read.ok) return [blocked(base, read.reason, read.message)];
	const { source } = read;
	const property = propertyName('description');
	if (target.needsDescription && !source.description) {
		return [blocked(base, 'no-description', t('sync.noDescription', { target: target.label, property }))];
	}
	if (target.maxInstructions !== undefined && source.instructions.length > target.maxInstructions) {
		return [blocked(base, 'too-long', t('sync.tooLong', { target: target.label, max: target.maxInstructions }))];
	}

	try {
		const { state, current, next } = compareWithDisk(settings, targetId, file.path, path, source);
		// Same content, maybe formatted by hand: rewriting it would only create noise.
		const written = state === 'synced' && current !== undefined ? current : next;
		const old = planRemoval(settings, base, folder);
		const notes = source.description ? [] : [t('sync.emptyDescription', { property })];
		if (old.note) notes.push(old.note);
		const item: PlanItem = {
			...base,
			state,
			current: current ?? '',
			next,
			secret: state === 'synced' ? undefined : findSecret(next),
			notes,
			before: current ?? null,
			after: written,
			markHash: externalFiles.hashContent(written),
			folder,
		};
		return old.item ? [item, old.item] : [item];
	} catch (error) {
		return [blocked(base, 'write-failed', t('sync.readFailed', { path, error: errorText(error) }))];
	}
}

/**
 * After a rename the note syncs to a new file, and the tool would load the old
 * one as a second item. Offered for removal only if its content is still what
 * the plugin wrote. A file outside the current folder means the configured
 * folder changed, not the note's name, so it is left alone.
 */
function planRemoval(
	settings: PluginSettings,
	{ file, targetId, label, path }: { file: TFile; targetId: TargetId; label: string; path: string },
	folder: string
): { item?: PlanItem; note?: string } {
	const mark = marksOf(settings, targetId)[file.path];
	if (!mark || externalFiles.isSamePath(mark.targetPath, path)) return {};
	const oldPath = mark.targetPath;
	const relative = externalFiles.relativeTo(folder, oldPath);
	if (relative === null || getTarget(targetId).baseNameOf(relative) === null) return {};
	if (isUsedByAnother(settings, targetId, file.path, oldPath)) return {};
	const before = externalFiles.readTargetFile(oldPath).content;
	if (before === undefined) return {};
	if (externalFiles.hashContent(before) !== mark.hash) return { note: t('sync.oldKept', { path: oldPath }) };
	return {
		item: {
			file, targetId, label, path: oldPath, state: 'remove',
			current: before, next: '', notes: [], before, after: null, markHash: '', folder,
		},
	};
}

export function isUsedByAnother(settings: PluginSettings, targetId: TargetId, notePath: string, path: string): boolean {
	return Object.entries(marksOf(settings, targetId)).some(
		([otherPath, mark]) => otherPath !== notePath && externalFiles.isSamePath(mark.targetPath, path)
	);
}

/** Why a note has nowhere to be written. */
function noDestinationMessage(frontmatter: Record<string, unknown>): string {
	const { platform } = frontmatter;
	if (frontmatter.type === 'agent' && typeof platform === 'string' && platform) {
		return t('sync.wrongPlatform', { platform });
	}
	return t('sync.noDestination');
}
