/**
 * Run Prompt orchestrator: collects the variables and the model, then records
 * the outcome in the note's Response section. Transport and errors live in
 * `runs/executeRun.ts`, the note text format in `runs/responseSection.ts`.
 *
 * Both modals are injected, so this stays testable without a renderer. Until
 * both are answered nothing is written: cancelling either one leaves the note
 * byte-identical.
 */

import { Notice } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { t } from '../i18n';
import type { OpenFillModal } from '../prompts/variables';
import { detectVariables, substituteVariables } from '../prompts/variables';
import { BlockedError, openRun } from '../privacy/outgoing';
import type { Permit } from '../privacy/outgoing';
import { answerText } from '../runs/executeRun';
import type { RunOutcome } from '../runs/executeRun';
import { readModelChoice, writeModelChoice } from '../runs/modelChoice';
import type { OpenModelModal, ProviderModelChoice } from '../runs/modelChoice';
import { appendRun, insertPlaceholder, newRunId, replacePlaceholder } from '../runs/responseSection';
import type { RunLabel } from '../runs/responseSection';
import { extractPromptBody, isResponseHeadingAmbiguous } from '../search/noteParsing';
import { addressProblem, getProviderAccess } from '../settings/providerKeys';
import { providerName } from '../providers/profiles';
import type { PluginSettings } from '../settings/settingsSchema';
import { readNote } from '../storage/readNote';
import { writeProperty } from '../storage/properties';
import type { VaultStorage } from '../storage/vaultStorage';

/** File paths with a run in flight, so one note never has two at once. */
const inFlight = new Set<string>();

export interface RunPromptDeps {
	app: App;
	vaultStorage: VaultStorage;
	settings: PluginSettings;
	file: TFile;
	openModal: OpenModelModal;
	openFillModal: OpenFillModal;
	/** Called once per answered or failed call, after the note was written. */
	onFinished?: (run: FinishedRun) => Promise<void>;
}

export interface FinishedRun {
	choice: ProviderModelChoice;
	outcome: RunOutcome;
	text: string;
	seconds: number;
	permit: Permit;
}

export async function runPrompt(deps: RunPromptDeps): Promise<void> {
	const { app, file } = deps;
	// Snapshot: Obsidian mutates `TFile.path` on rename, and `finally` must
	// release the same key that was added.
	const filePath = file.path;

	if (app.metadataCache.getFileCache(file)?.frontmatter?.type !== 'prompt') {
		new Notice(t('run.notPrompt'));
		return;
	}
	if (inFlight.has(filePath)) {
		new Notice(t('run.busy'));
		return;
	}
	inFlight.add(filePath);
	try {
		await runOnce(deps);
	} finally {
		inFlight.delete(filePath);
	}
}

async function runOnce(deps: RunPromptDeps): Promise<void> {
	const { app, vaultStorage, settings, file, openModal, openFillModal } = deps;

	const raw = await app.vault.read(file);
	const promptBody = extractPromptBody(raw);
	if (!promptBody) {
		new Notice(t('run.empty'));
		return;
	}
	if (isResponseHeadingAmbiguous(raw)) new Notice(t('run.headingKept'));

	const names = detectVariables(promptBody);
	// The form opens even with no variables: it is also the confirmation step.
	const values = await openFillModal(names, promptBody, 'Continue');
	if (values === undefined) return;

	const saved = readModelChoice(readNote(raw).frontmatter, settings);
	const choice = saved ?? (await openModal());
	if (!choice) return;

	await vaultStorage.updateFrontMatter(file, (fm) => {
		writeProperty(fm, 'variables', names);
		if (!saved) writeModelChoice(fm, choice);
	});

	const provider = providerName(settings.providers, choice.provider);
	const label: RunLabel = {
		runId: newRunId(),
		provider,
		model: choice.model,
		timestamp: window.moment().format('YYYY-MM-DD HH:mm'),
	};

	const access = getProviderAccess(app, settings, choice.provider);
	if (!access.ok) {
		const problem = addressProblem(access.missing);
		new Notice(problem ?? t('run.noKey', { provider }));
		const inline = problem ? `_${problem}_` : t('run.noKeyInline', { provider });
		await vaultStorage.editContent(file, (data) => appendRun(data, label, inline));
		return;
	}

	const prompt = substituteVariables(promptBody, values);
	const destination = { ...access, model: choice.model };
	let permit: Permit | undefined;
	try {
		const sources = [file, ...(values.sources ?? [])];
		permit = await openRun({ app, settings, purpose: 'use', sources, destinations: [destination], texts: [prompt] });
	} catch (error) {
		if (!(error instanceof BlockedError)) throw error;
		new Notice(`Prompt and Agent Studio: ${error.message}`, 0);
		return;
	}
	if (!permit) return;

	new Notice(t('run.running'));
	await vaultStorage.editContent(file, (data) => insertPlaceholder(data, label));

	const startedAt = Date.now();
	const outcome = await permit.send(destination, prompt);
	let text: string;
	if (outcome.ok) {
		text = answerText(outcome, access.profile);
	} else {
		new Notice(t('run.failedNotice', { provider, error: outcome.error }));
		text = t('run.failedInline', { error: outcome.error });
	}
	const seconds = (Date.now() - startedAt) / 1000;
	await vaultStorage.editContent(file, (data) => replacePlaceholder(data, label, text));
	await deps.onFinished?.({ choice, outcome, text, seconds, permit });
}
