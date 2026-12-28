import type { App as ObsidianApp, TFile as ObsidianTFile } from 'obsidian';
import type { PluginSettings } from '../../src/settings/settingsSchema';
import { FileHistory } from '../../src/sync/fileHistory';
import type { CopyStore, FileCopy } from '../../src/sync/fileHistory';
import { runSync } from '../../src/targets/applySync';
import type { SyncResult } from '../../src/targets/applySync';
import type { PlanItem } from '../../src/targets/planSync';
import type { TargetId } from '../../src/targets/types';

export function memoryStore(): CopyStore & { copies: FileCopy[] } {
	let nextId = 1;
	const store = {
		copies: [] as FileCopy[],
		add: (copy: Omit<FileCopy, 'id'>) => {
			store.copies.push({ ...copy, id: nextId });
			return Promise.resolve(nextId++);
		},
		all: () => Promise.resolve([...store.copies]),
		remove: (ids: number[]) => {
			store.copies = store.copies.filter((copy) => !ids.includes(copy.id));
			return Promise.resolve();
		},
	};
	return store;
}

export interface SyncTargetDeps {
	app: ObsidianApp;
	file: ObsidianTFile;
	targetId: TargetId;
	settings: PluginSettings;
	saveSettings: () => Promise<void>;
	history?: FileHistory;
	confirmOverwrite: (path: string, change: { current: string; next: string }) => Promise<boolean>;
	confirmRemoveOld: (oldPath: string) => Promise<boolean>;
	confirmSecret: (path: string, sample: string) => Promise<boolean>;
}

export type SyncTargetResult =
	| { ok: true; path: string; notes: string[] }
	| { ok: false; reason: string; message: string };

/** A user who answers each row of the preview: only what needs a decision is asked. */
function run(deps: Omit<SyncTargetDeps, 'targetId'>, files: ObsidianTFile[]): Promise<SyncResult> {
	const { app, settings, saveSettings, confirmOverwrite, confirmRemoveOld, confirmSecret } = deps;
	const answer = async (item: PlanItem): Promise<boolean> => {
		if (item.state === 'blocked') return false;
		if (item.state === 'remove') return confirmRemoveOld(item.path);
		if (item.secret && !(await confirmSecret(item.path, item.secret))) return false;
		return item.state !== 'disk-changed' || confirmOverwrite(item.path, { current: item.current, next: item.next });
	};
	return runSync(
		{
			app,
			settings,
			saveSettings,
			history: deps.history ?? new FileHistory(memoryStore()),
			choose: async (items) => {
				const chosen: PlanItem[] = [];
				for (const item of items) if (await answer(item)) chosen.push(item);
				return chosen;
			},
		},
		files
	);
}

export async function syncNoteToTarget({ targetId, ...deps }: SyncTargetDeps): Promise<SyncTargetResult> {
	const result = await run(deps, [deps.file]);
	const no = (reason: string, message: string) => ({ ok: false as const, reason, message });
	if (result.problem) return no(result.problem.reason, result.problem.message);
	const [stopped] = result.blocked;
	if (stopped?.problem) return no(stopped.problem.reason, stopped.problem.message);
	if (result.failed[0]) return no('write-failed', result.failed[0]);
	const done = [...result.written, ...result.synced].find((item) => item.targetId === targetId && item.state !== 'remove');
	return done ? { ok: true, path: done.path, notes: done.notes } : no('cancelled', '');
}

export async function syncInstructions(deps: Omit<SyncTargetDeps, 'targetId'>): Promise<string[]> {
	const { written, synced } = await run(deps, [deps.file]);
	return [...synced, ...written].map((item) => item.path);
}
