import type { App, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { findSecret } from '../quality/secrets';
import type { PluginSettings } from '../settings/settingsSchema';
import * as externalFiles from '../sync/claudeCodeSync';
import { blockNames, findBlock, removeBlock, writeBlock } from './instructionBlock';
import type { BlockProblem } from './instructionBlock';
import type { FileState } from './locate';
import { strictName } from './names';
import { findBlockOwner } from './owner';
import { blocked } from './planSync';
import type { PlanItem } from './planSync';

interface InstructionStatus {
	state: FileState | 'broken';
	current: string;
	problem?: BlockProblem;
	/** Name the block still has in the file after the note was renamed. */
	previousName?: string;
}

export function instructionFilesOf(settings: PluginSettings, notePath: string): string[] {
	return Object.keys(settings.instructionFiles?.[notePath] ?? {});
}

/** Compares only the note's own block. */
function compareInstructions(
	settings: PluginSettings,
	file: TFile,
	path: string,
	instructions: string,
	text: string
): InstructionStatus {
	const block = findBlock(text, strictName(file.basename));
	if (!block.ok) return { state: 'broken', current: '', problem: block.problem };
	const current = block.content ?? '';
	const status = (state: FileState): InstructionStatus => ({ state, current });
	const lastWritten = settings.instructionFiles?.[file.path]?.[path];
	if (block.content === null) {
		const renamed = lastWritten ? findRenamedBlock(settings, path, text, lastWritten) : undefined;
		return renamed ? { ...status('vault-changed'), ...renamed } : status('missing');
	}
	if (current === instructions) return status('synced');
	return status(lastWritten === externalFiles.hashContent(current) ? 'vault-changed' : 'disk-changed');
}

/** A block still exactly as the plugin wrote it, under a name no linked note has any more. */
function findRenamedBlock(
	settings: PluginSettings,
	path: string,
	text: string,
	lastWritten: string
): { previousName: string; current: string } | undefined {
	const inUse = Object.entries(settings.instructionFiles ?? {})
		.filter(([, files]) => files[path] !== undefined)
		.map(([notePath]) => strictName((notePath.split('/').pop() ?? '').replace(/\.md$/, '')));
	for (const previousName of blockNames(text)) {
		if (inUse.includes(previousName)) continue;
		const block = findBlock(text, previousName);
		if (block.ok && block.content !== null && externalFiles.hashContent(block.content) === lastWritten) {
			return { previousName, current: block.content };
		}
	}
	return undefined;
}

/** The blocks a retired note still has in its files. One that was edited there is left for the user. */
export function planBlockRemoval(settings: PluginSettings, file: TFile): PlanItem[] {
	return instructionFilesOf(settings, file.path).flatMap((path): PlanItem[] => {
		const lastWritten = settings.instructionFiles?.[file.path]?.[path];
		if (!lastWritten) return [];
		const base = { file, label: path.split(/[\\/]/).slice(-2).join('/'), path };
		try {
			const before = externalFiles.readTargetFile(path).content;
			if (before === undefined) return [];
			const own = findBlock(before, strictName(file.basename));
			if (!own.ok) return [blocked(base, 'broken', t('instructions.broken', { path, problem: own.problem }))];
			const renamed = own.content === null ? findRenamedBlock(settings, path, before, lastWritten) : undefined;
			const current = own.content ?? renamed?.current;
			if (current === undefined) return [];
			if (externalFiles.hashContent(current) !== lastWritten) return [blocked(base, 'retired', t('sync.retiredEdited', { path }))];
			const after = removeBlock(before, renamed?.previousName ?? strictName(file.basename));
			return [{ ...base, state: 'remove', retired: true, current, next: '', notes: [], before, after, markHash: '' }];
		} catch (error) {
			return [blocked(base, 'write-failed', t('sync.readFailed', { path, error: errorText(error) }))];
		}
	});
}

/** One item per file the note is linked to. */
export function planInstructions(app: App, settings: PluginSettings, file: TFile, instructions: string): PlanItem[] {
	const name = strictName(file.basename);
	return instructionFilesOf(settings, file.path).map((path): PlanItem => {
		const base = { file, label: path.split(/[\\/]/).slice(-2).join('/'), path };
		if (!name) return blocked(base, 'empty-slug', t('sync.emptySlug'));
		if (!instructions) return blocked(base, 'no-system-prompt', t('sync.noSkillBody'));
		if (instructions.includes('pas:instructions ')) return blocked(base, 'broken', t('instructions.markerInside'));
		const owner = findBlockOwner(app, settings, file, path);
		if (owner) return blocked(base, 'taken', t('sync.taken', { path, note: owner }));
		try {
			const before = externalFiles.readTargetFile(path).content;
			const status = compareInstructions(settings, file, path, instructions, before ?? '');
			const { state, current, problem, previousName } = status;
			if (state === 'broken') {
				return blocked(base, 'broken', t('instructions.broken', { path, problem: problem ?? '' }));
			}
			const synced = state === 'synced';
			return {
				...base,
				state,
				current,
				next: instructions,
				secret: synced ? undefined : findSecret(instructions),
				notes: [],
				before: before ?? null,
				after: synced ? (before ?? null) : writeBlock(before ?? '', name, instructions, previousName),
				markHash: externalFiles.hashContent(instructions),
			};
		} catch (error) {
			return blocked(base, 'write-failed', t('sync.readFailed', { path, error: errorText(error) }));
		}
	});
}
