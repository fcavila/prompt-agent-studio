/** Writes what the user approved, and only that: each file is planned again right before, and anything different goes back to the user. */

import { Notice } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { gate } from '../gate';
import { errorText, t } from '../i18n';
import type { PluginSettings } from '../settings/settingsSchema';
import { changeFile } from '../sync/changeFile';
import type { FileHistory } from '../sync/fileHistory';
import { isSamePath } from '../sync/claudeCodeSync';
import { isUsedByAnother, planNote, planNotes } from './planSync';
import type { NotePlan, PlanItem } from './planSync';
import { marksOf } from './targetState';

export interface SyncDeps {
	app: App;
	settings: PluginSettings;
	saveSettings: () => Promise<void>;
	history: FileHistory;
	/** Shows the plan and resolves with the items to write; `undefined` cancels. `again`: these changed while the dialog was open. */
	choose: (items: PlanItem[], again: boolean) => Promise<PlanItem[] | undefined>;
}

export interface SyncResult {
	written: PlanItem[];
	/** Already equal on both sides. */
	synced: PlanItem[];
	blocked: PlanItem[];
	failed: string[];
	/** Why a single note could not be synced at all. */
	problem?: NotePlan['problem'];
}

const say = (message: string, duration?: number) => new Notice(`Prompt and Agent Studio: ${message}`, duration);

export async function runSync(deps: SyncDeps, files: TFile[]): Promise<SyncResult> {
	const { app, settings } = deps;
	const result: SyncResult = { written: [], synced: [], blocked: [], failed: [] };
	const [only] = files;
	if (files.length === 1 && only) {
		result.problem = (await planNote(app, settings, only)).problem;
		if (result.problem) {
			say(result.problem.message);
			return result;
		}
	}

	let items = await planNotes(app, settings, files);
	result.synced = items.filter((item) => item.state === 'synced');
	for (const item of result.synced) {
		// Until the old file is dealt with, only the old mark knows about it.
		if (!items.some((other) => other.state === 'remove' && isSameTarget(other, item))) recordMark(settings, item);
	}
	if (result.synced.length > 0) await deps.saveSettings();

	for (const { file, problem } of items) {
		if (problem?.reason === 'not-approved') await gate().recordBlock(file, problem.message);
	}

	for (let again = false; ; again = true) {
		const open = items.filter((item) => item.state !== 'synced');
		result.blocked = open.filter((item) => item.state === 'blocked');
		if (open.length === result.blocked.length) {
			// Nothing to choose from: the reasons are all there is to show.
			const reasons = result.blocked.map((item) => item.problem?.message ?? item.path);
			if (reasons.length > 0) say(reasons.join('\n'), 0);
			else if (!again) say(t(items.length > 0 ? 'sync.upToDate' : 'sync.nothing'));
			break;
		}
		const chosen = await deps.choose(open, again);
		if (!chosen || chosen.length === 0) break;
		items = await apply(deps, chosen, result);
		tellAboutOldFiles(open, chosen, result);
		if (items.length === 0) break;
	}

	const [first] = result.written;
	if (first) {
		const isRemoval = result.written.every((item) => item.retired);
		if (result.written.length > 1) say(t(isRemoval ? 'sync.removedMany' : 'sync.doneMany', { count: result.written.length }));
		else say(t(isRemoval ? 'sync.removed' : 'sync.done', { path: first.path }));
	}
	if (result.failed.length > 0) say(result.failed.join('\n'), 0);
	return result;
}

/** Returns the items that are no longer what the user saw. */
async function apply(deps: SyncDeps, chosen: PlanItem[], result: SyncResult): Promise<PlanItem[]> {
	const changed: PlanItem[] = [];
	// Removals last: only once the note's new file is there.
	for (const item of [...chosen].sort((a, b) => Number(a.state === 'remove') - Number(b.state === 'remove'))) {
		try {
			const fresh = item.state === 'remove' && !item.retired ? checkRemoval(deps.settings, item, result) : await planAgain(deps, item);
			if (!fresh) continue;
			if (fresh.state === 'synced') {
				recordMark(deps.settings, fresh);
				await deps.saveSettings();
				continue;
			}
			if (!isSameChange(fresh, item)) {
				changed.push(fresh);
				continue;
			}
			const { path, folder, before, after, file, markHash } = fresh;
			const previous = fresh.state === 'vault-changed' ? markOf(deps.settings, fresh) : undefined;
			const done = await changeFile(deps.history, {
				path, folder, before, after,
				note: file.basename,
				...(previous ? { mark: { previous, written: markHash } } : {}),
			});
			if (!done) {
				const now = await planAgain(deps, item);
				if (now) changed.push(now);
				continue;
			}
			if (item.state !== 'remove') recordMark(deps.settings, fresh, done.mtimeMs);
			result.written.push(fresh);
			// Saved after each file: closing Obsidian halfway must not leave a file that looks foreign.
			await deps.saveSettings();
		} catch (error) {
			result.failed.push(t('sync.writeFailed', { path: item.path, error: errorText(error) }));
		}
	}
	return changed;
}

async function planAgain({ app, settings }: SyncDeps, item: PlanItem): Promise<PlanItem | undefined> {
	const { items } = await planNote(app, settings, item.file);
	return items.find(
		(other) => other.targetId === item.targetId && other.path === item.path && (other.state === 'remove') === (item.state === 'remove')
	);
}

const isSameTarget = (a: PlanItem, b: PlanItem) => a.file === b.file && a.targetId === b.targetId;

/** The rest of a shared instructions file may differ: only the note's own block was shown. */
function isSameChange(a: PlanItem, b: PlanItem): boolean {
	return a.state === b.state && a.current === b.current && a.next === b.next;
}

/** The mark already points to the new file, so the plan no longer has this item. `changeFile` still checks the content. */
function checkRemoval(settings: PluginSettings, item: PlanItem, { synced }: SyncResult): PlanItem | undefined {
	const { targetId, file, path } = item;
	const newFile = synced.find((other) => isSameTarget(other, item));
	if (newFile) recordMark(settings, newFile);
	const mark = targetId && marksOf(settings, targetId)[file.path];
	if (!mark || isSamePath(mark.targetPath, path) || isUsedByAnother(settings, targetId, file.path, path)) return undefined;
	return item;
}

function tellAboutOldFiles(offered: PlanItem[], chosen: PlanItem[], result: SyncResult): void {
	for (const item of offered) {
		if (item.state !== 'remove' || item.retired || result.written.includes(item)) continue;
		const newFile = chosen.some((other) => isSameTarget(other, item) && other !== item);
		if (newFile) say(t('sync.oldKept', { path: item.path }));
	}
}

function markOf(settings: PluginSettings, { file, targetId, path }: PlanItem): string | undefined {
	return targetId ? marksOf(settings, targetId)[file.path]?.hash : settings.instructionFiles?.[file.path]?.[path];
}

function recordMark(settings: PluginSettings, { file, targetId, path, markHash }: PlanItem, mtimeMs = 0): void {
	if (targetId) {
		const syncedAt = window.moment().format('YYYY-MM-DD HH:mm');
		marksOf(settings, targetId)[file.path] = { hash: markHash, mtimeMs, targetPath: path, syncedAt };
		return;
	}
	const files = (settings.instructionFiles ??= {});
	files[file.path] = { ...files[file.path], [path]: markHash };
}
