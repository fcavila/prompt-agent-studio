import { Notice, Platform } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { findSecret } from '../quality/secrets';
import type { PluginSettings } from '../settings/settingsSchema';
import { readNote } from '../storage/readNote';
import * as externalFiles from '../sync/claudeCodeSync';
import { blockNames, findBlock, writeBlock } from './instructionBlock';
import type { BlockProblem } from './instructionBlock';
import type { FileState } from './locate';
import { strictName } from './names';
import { findBlockOwner } from './owner';
import type { SyncTargetDeps } from './syncTarget';

export interface InstructionStatus {
	path: string;
	state: FileState | 'broken';
	current: string;
	next: string;
	problem?: BlockProblem;
	/** Name the block still has in the file after the note was renamed. */
	previousName?: string;
}

export function instructionFilesOf(settings: PluginSettings, notePath: string): string[] {
	return Object.keys(settings.instructionFiles?.[notePath] ?? {});
}

export async function readInstructions(app: App, file: TFile): Promise<string> {
	return readNote(await app.vault.read(file)).body.replace(/\r\n/g, '\n').trim();
}

/** Compares only the note's own block. Throws when the file exists but cannot be read. */
export function compareInstructions(
	settings: PluginSettings,
	file: TFile,
	path: string,
	instructions: string
): InstructionStatus {
	const text = externalFiles.readTargetFile(path).content ?? '';
	const block = findBlock(text, strictName(file.basename));
	if (!block.ok) return { path, state: 'broken', current: '', next: instructions, problem: block.problem };
	const current = block.content ?? '';
	const status = (state: FileState): InstructionStatus => ({ path, state, current, next: instructions });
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

export type SyncInstructionsDeps = Pick<
	SyncTargetDeps,
	'app' | 'file' | 'settings' | 'saveSettings' | 'confirmOverwrite' | 'confirmSecret'
>;

/** Writes the note's block to every file it is linked to. Returns the paths written. */
export async function syncInstructions(deps: SyncInstructionsDeps): Promise<string[]> {
	const { app, file, settings } = deps;
	const notify = (message: string) => new Notice(`Prompt and Agent Studio: ${message}`);
	const stop = (message: string): string[] => {
		notify(message);
		return [];
	};

	if (!Platform.isDesktopApp) return stop(t('sync.desktopOnly'));
	const paths = instructionFilesOf(settings, file.path);
	if (paths.length === 0) return stop(t('instructions.noFiles'));
	const name = strictName(file.basename);
	if (!name) return stop(t('sync.emptySlug'));
	const instructions = await readInstructions(app, file);
	if (!instructions) return stop(t('sync.noSkillBody'));
	if (instructions.includes('pas:instructions ')) return stop(t('instructions.markerInside'));

	const secret = findSecret(instructions);
	if (secret && !(await deps.confirmSecret(paths.join(', '), secret))) {
		return stop(t('sync.cancelled', { path: paths.join(', ') }));
	}

	const written: string[] = [];
	for (const path of paths) {
		try {
			const owner = findBlockOwner(app, settings, file, path);
			if (owner) {
				notify(t('sync.taken', { path, note: owner }));
				continue;
			}
			let status = compareInstructions(settings, file, path, instructions);
			let cancelled = false;
			// Compared again after every dialog, so only a block the user has seen is replaced.
			while (status.state === 'disk-changed') {
				const seen = status.current;
				cancelled = !(await deps.confirmOverwrite(path, status));
				if (cancelled) break;
				status = compareInstructions(settings, file, path, instructions);
				if (status.current === seen) break;
			}
			if (cancelled) {
				notify(t('sync.cancelled', { path }));
				continue;
			}
			if (status.state === 'broken') {
				notify(t('instructions.broken', { path, problem: status.problem ?? '' }));
				continue;
			}
			if (status.state !== 'synced') {
				// The rest of the file may have been edited while the dialog was open.
				const content = externalFiles.readTargetFile(path).content ?? '';
				externalFiles.writeTargetFileAtomically(path, writeBlock(content, name, instructions, status.previousName));
			}
			const marks = (settings.instructionFiles ??= {});
			marks[file.path] = { ...marks[file.path], [path]: externalFiles.hashContent(instructions) };
			written.push(path);
			notify(t('sync.done', { path }));
		} catch (error) {
			notify(t('sync.writeFailed', { path, error: errorText(error) }));
		}
	}
	if (written.length > 0) await deps.saveSettings();
	return written;
}
