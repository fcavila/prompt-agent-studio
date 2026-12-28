/**
 * Playground Run orchestrator: tests an agent's System Prompt against one
 * input. Unlike `runPrompt.ts`, the RESPONSE never touches the note; it is
 * returned to the widget. The test INPUT is saved in the playground fence,
 * once per run.
 *
 * Every refusal comes before the save, and the save comes before anything
 * that can cost money. The save callback re-derives the note's structure from
 * its own argument, never from the earlier read, which may be stale by then.
 */

import { Notice } from 'obsidian';
import type { App, TFile } from 'obsidian';
import type { VaultStorage } from '../storage/vaultStorage';
import type { PluginSettings } from '../settings/settingsSchema';
import { providerName } from '../providers/profiles';
import { addressProblem, getProviderAccess } from '../settings/providerKeys';
import { parseAgentSections, replaceSectionContent } from '../agents/agentAnchors';
import { errorText, t } from '../i18n';
import { BlockedError, openRun } from '../privacy/outgoing';
import type { Permit } from '../privacy/outgoing';
import { answerText } from '../runs/executeRun';
import { readModelChoice, writeModelChoice } from '../runs/modelChoice';
import type { OpenModelModal, ProviderModelChoice } from '../runs/modelChoice';
import { readNote } from '../storage/readNote';
import { findPlaygroundFence, inputCollidesWithFence, replaceFenceContent } from './playgroundFence';

/** Sentinel thrown from inside the D-08 write callback when the playground section itself doesn't exist yet — distinguishes "no section" from a malformed fence inside an existing section. */
class PlaygroundSectionMissingError extends Error {}

/** Sentinel thrown from inside the D-08 write callback when the fence exists but is missing/duplicated/unclosed — carries `findPlaygroundFence()`'s own problem-naming message. */
class PlaygroundFenceMalformedError extends Error {}

/** Same-note concurrency backstop (D-11) — file paths with a test currently in flight. */
const inFlight = new Set<string>();

/**
 * CR-01 fix (07-REVIEW.md, this pass): keyed by file path, holds the SHARED
 * promise for whichever run is currently in flight for that path. Exists so
 * a `PlaygroundWidget` that mounts AFTER a run has already started — e.g. a
 * fresh instance created because the D-08 write-back below made Obsidian
 * re-render the `pas-playground` block mid-run, tearing down the widget that
 * started the run — can adopt the SAME promise instead of starting fresh in
 * `idle`, so the eventual response still reaches a live widget instead of
 * being silently discarded by the torn-down instance's `destroyed`/stale-
 * generation guard (D-09/D-12).
 *
 * WR-01 fix (07-REVIEW.md, re-review): `onDiscardClick()` now also calls
 * `discardRunningPlaygroundRun()` below to remove this file's entry — a
 * genuine user cancellation must never be "resurrected" by a later remount,
 * so a remount after a real cancellation finds nothing here and starts
 * idle. (Earlier revision of this comment claimed this map was
 * "deliberately untouched" by discard; that left exactly this gap open —
 * see WR-01 in `07-REVIEW.md` for the reported scenario.)
 */
const runningByPath = new Map<string, Promise<PlaygroundRunResult>>();

/** Lets a freshly-mounted widget check for (and adopt) an in-flight run for its file — see `runningByPath` above. */
export function getRunningPlaygroundRun(filePath: string): Promise<PlaygroundRunResult> | undefined {
	return runningByPath.get(filePath);
}

/**
 * WR-01 fix (07-REVIEW.md, this pass): called from `onDiscardClick()` so a
 * genuine "Stop waiting" click invalidates the in-flight entry for THIS
 * file, not just the clicking widget's own generation token. Without this,
 * a widget remounted AFTER the discard (for any reason — not just the D-08
 * write-back that motivated the original `runningByPath` map; switching
 * Reading View/Live Preview or a note reload can remount the same block
 * too) would still find the entry alive, adopt it, and could end up
 * rendering a response the user already cancelled — violating D-09/D-12.
 * Deleting the map entry doesn't touch the underlying promise or the HTTP
 * call itself (both keep running to completion) — it only stops a LATER
 * remount from adopting it. `playgroundRun()`'s own `finally` block already
 * guards its matching delete with `runningByPath.get(filePath) === promise`,
 * so finding the entry already gone here is a no-op there, not a bug. A
 * second panel (UI-SPEC #7) watching the same promise directly, rather than
 * through this map, is unaffected either way.
 */
export function discardRunningPlaygroundRun(filePath: string): void {
	runningByPath.delete(filePath);
}

export interface PlaygroundRunDeps {
	app: App;
	vaultStorage: VaultStorage;
	settings: PluginSettings;
	file: TFile;
	input: string;
	openModal: OpenModelModal;
}

export type PlaygroundRunResult =
	| { ok: true; text: string }
	| {
			ok: false;
			reason:
				| 'not-agent'
				| 'anchors-broken'
				| 'no-system-prompt'
				| 'empty-input'
				| 'input-fence-conflict'
				| 'busy'
				| 'no-playground-section'
				| 'fence-malformed'
				| 'write-failed'
				| 'no-provider'
				| 'cancelled'
				| 'no-key'
				| 'blocked'
				| 'limit'
				| 'request-failed'
				| 'timeout'
				| 'http-error'
				| 'parse-failed';
			message: string;
	  };

type FailureReason = Extract<PlaygroundRunResult, { ok: false }>['reason'];

function refuse(reason: FailureReason, message: string, notice = `Prompt and Agent Studio: ${message}`): PlaygroundRunResult {
	new Notice(notice);
	return { ok: false, reason, message };
}

export async function playgroundRun(deps: PlaygroundRunDeps): Promise<PlaygroundRunResult> {
	// D-11 (WR-03 lesson, Fase 4): snapshot the path ONCE, before any await —
	// Obsidian mutates TFile.path in place on rename, so reading it again in
	// `finally` could delete a different key than the one this call added.
	const filePath = deps.file.path;

	if (inFlight.has(filePath)) {
		return refuse('busy', t('play.busy'));
	}
	inFlight.add(filePath);

	// CR-01 fix: register the promise in `runningByPath` BEFORE awaiting it,
	// so a widget that mounts while this call is still running (see the
	// comment on `runningByPath` above) can find and adopt it.
	const promise = runPlaygroundRunBody(deps);
	runningByPath.set(filePath, promise);

	try {
		return await promise;
	} finally {
		inFlight.delete(filePath);
		if (runningByPath.get(filePath) === promise) {
			runningByPath.delete(filePath);
		}
	}
}

/**
 * The actual work of a Run — extracted out of `playgroundRun()` above so that
 * function can register this call's promise in `runningByPath` before
 * awaiting it (CR-01 fix, 07-REVIEW.md). Guard order below is unchanged from
 * before the extraction — see the file header comment.
 */
async function runPlaygroundRunBody(deps: PlaygroundRunDeps): Promise<PlaygroundRunResult> {
	const { app, vaultStorage, settings, file, input, openModal } = deps;

	const trimmedInput = input.trim();
	if (!trimmedInput) return refuse('empty-input', t('play.empty'));
	// An input that contains the fence delimiter would corrupt the note when saved.
	if (inputCollidesWithFence(trimmedInput)) return refuse('input-fence-conflict', t('play.fenceConflict'));

	const { frontmatter, body } = readNote(await app.vault.read(file));

	// The cache is authoritative when it knows the file; on a miss, the note itself decides.
	const cache = app.metadataCache.getFileCache(file);
	const noteType: unknown = cache === null ? frontmatter.type : cache.frontmatter?.type;
	if (noteType !== 'agent') return refuse('not-agent', t('play.notAgent'));

	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		return refuse('anchors-broken', t('agent.anchorsBroken', { marker: parsed.marker, problem: parsed.problem }));
	}
	const systemPromptRegion = parsed.sections.find((section) => section.id === 'system-prompt');
	const systemPrompt = (systemPromptRegion?.content ?? '').split('\n').slice(1).join('\n').trim();
	if (!systemPrompt) return refuse('no-system-prompt', t('play.noSystemPrompt'));

	try {
		await vaultStorage.editContent(file, (current) => {
			const note = readNote(current);
			const sections = parseAgentSections(note.body);
			if (!sections.ok) {
				throw new Error(t('agent.anchorsBroken', { marker: sections.marker, problem: sections.problem }));
			}
			const playground = sections.sections.find((section) => section.id === 'playground');
			if (!playground) throw new PlaygroundSectionMissingError();
			const fence = findPlaygroundFence(playground.content);
			if (!fence.ok) throw new PlaygroundFenceMalformedError(fence.problem);
			const saved = replaceFenceContent(playground.content, trimmedInput);
			return current.slice(0, note.bodyStart) + replaceSectionContent(note.body, 'playground', saved);
		});
	} catch (error) {
		if (error instanceof PlaygroundSectionMissingError) {
			return refuse('no-playground-section', t('play.noSection'));
		}
		if (error instanceof PlaygroundFenceMalformedError) {
			return refuse('fence-malformed', t('play.fenceMalformed', { problem: error.message }));
		}
		return refuse('write-failed', t('play.saveFailed', { error: errorText(error) }));
	}

	let choice: ProviderModelChoice | undefined = readModelChoice(frontmatter, settings);
	if (!choice) {
		try {
			const picked = await openModal();
			if (!picked) return { ok: false, reason: 'cancelled', message: t('play.cancelled') };
			await vaultStorage.updateFrontMatter(file, (fm) => writeModelChoice(fm, picked));
			choice = picked;
		} catch (error) {
			return refuse('no-provider', t('play.modelFailed', { error: errorText(error) }));
		}
	}

	const provider = providerName(settings.providers, choice.provider);
	const access = getProviderAccess(app, settings, choice.provider);
	if (!access.ok) return refuse('no-key', addressProblem(access.missing) ?? t('play.noKey', { provider }));
	const destination = { ...access, model: choice.model };
	let permit: Permit | undefined;
	try {
		const texts = [systemPrompt, trimmedInput];
		permit = await openRun({ app, settings, sources: [file], destinations: [destination], texts });
	} catch (error) {
		if (!(error instanceof BlockedError)) throw error;
		return refuse('blocked', error.message);
	}
	if (!permit) return { ok: false, reason: 'cancelled', message: t('play.cancelled') };

	const outcome = await permit.send(destination, trimmedInput, systemPrompt);
	if (!outcome.ok) {
		const { reason, error } = outcome;
		return refuse(reason, t('play.failed', { error }), t('play.failedNotice', { provider, error }));
	}
	return { ok: true, text: answerText(outcome, access.profile) };
}
