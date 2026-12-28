/**
 * Copy Prompt orchestrator (PROMPT-04, D-18) — the single shared code path
 * behind both Copy entry points this phase wires: the new ribbon+command
 * over the active note, and the Phase 4 search modal's Copy action. Detects
 * variables, opens the injected fill modal (D-10, always — no guard on
 * `names.length`, D-19/D-20), substitutes, syncs the `variaveis` Property
 * from the SAME snapshot of the body that built the form (D-05/D-07/D-09),
 * and writes the substituted text to the system clipboard (D-21).
 *
 * `openFillModal` is injected (rather than this module constructing a
 * `Modal` itself) so this orchestrator stays obsidian-`Modal`-free and
 * unit-testable without a real Obsidian renderer — `main.ts` supplies the
 * real `VariableFillModal`-backed implementation, mirroring how
 * `runPrompt.ts` already receives `openModal`.
 */

import { Notice } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { writeProperty } from '../storage/properties';
import type { VaultStorage } from '../storage/vaultStorage';
import type { OpenFillModal } from '../prompts/variables';
import { detectVariables, substituteVariables } from '../prompts/variables';
import { warnAboutUse } from '../gate';
import { t } from '../i18n';
import { extractPromptBody, isResponseHeadingAmbiguous } from '../search/noteParsing';

export interface CopyPromptDeps {
	app: App;
	vaultStorage: VaultStorage;
	file: TFile;
	openFillModal: OpenFillModal;
}

/**
 * WR-04 (05-REVIEW.md): same-note concurrency backstop, same shape as
 * `runPrompt.ts`'s `inFlight` Set — without it, two rapid Copy invocations on
 * the same note (ribbon + command palette, or two rapid ribbon clicks before
 * the first modal renders) can race on the `variaveis` frontmatter write and
 * the clipboard write, with whichever confirms last silently overwriting the
 * other's write.
 */
const inFlight = new Set<string>();

export async function copyPrompt(deps: CopyPromptDeps): Promise<void> {
	const { app, vaultStorage, file } = deps;

	// Snapshot the path ONCE — mirrors runPrompt.ts's WR-03 (04-REVIEW.md)
	// guard: Obsidian mutates `TFile.path` in place on rename, so reading it
	// again in `finally` could delete a different key than the one added,
	// leaking the original entry in `inFlight` forever.
	const filePath = file.path;

	// Type guard via metadataCache (a pure read) rather than
	// processFrontMatter — processFrontMatter re-serializes the YAML block
	// even on a read, which would break the D-17 "nota byte-idêntica on
	// cancel" guarantee.
	const noteType = app.metadataCache.getFileCache(file)?.frontmatter?.type as string | undefined;
	if (noteType !== 'prompt') {
		new Notice(t('copy.notPrompt'));
		return;
	}

	if (inFlight.has(filePath)) {
		new Notice(t('copy.busy'));
		return;
	}
	inFlight.add(filePath);

	try {
		// Read ONCE; never re-read below — avoids a time-of-check/time-of-use
		// window between building the form and writing the variables Property (D-04).
		const raw = await app.vault.cachedRead(file);
		const promptBody = extractPromptBody(raw);
		if (isResponseHeadingAmbiguous(raw)) new Notice(t('run.headingKept'));
		const names = detectVariables(promptBody);

		// Unconditional call — no guard on names.length (D-19/D-20): the form
		// always opens, even for a zero-variable prompt.
		const values = await deps.openFillModal(names, promptBody, 'Copy');
		if (values === undefined) {
			// Cancelled (D-17): no frontmatter write, no clipboard write.
			return;
		}

		const filled = substituteVariables(promptBody, values);

		await vaultStorage.updateFrontMatter(file, (fm) => {
			writeProperty(fm, 'variables', names);
		});

		try {
			await navigator.clipboard.writeText(filled);
			new Notice(t('copy.done'));
			await warnAboutUse(file);
		} catch {
			new Notice(t('copy.failed'));
		}
	} finally {
		inFlight.delete(filePath);
	}
}
