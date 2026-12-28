/**
 * Whether the current text of a note passed its tests. A finished test records
 * a fingerprint of what it tested; editing the text, the cases or a linked
 * note changes the fingerprint, so an old result never counts for a new text.
 */

import type { App, TFile } from 'obsidian';
import { readLinkedNotes } from '../lab/noteContext';
import { linkedNotes } from '../prompts/variables';
import { providerName } from '../providers/profiles';
import { readModelChoice } from '../runs/modelChoice';
import type { PluginSettings } from '../settings/settingsSchema';
import { readProperty } from '../storage/properties';
import { readNote } from '../storage/readNote';
import { hashContent } from '../sync/claudeCodeSync';
import { readNoteState } from '../versions/snapshots';
import { parseEval } from './parseEval';
import type { EvalCase } from './parseEval';

export type TestState = 'passed' | 'failed' | 'untested';

export function testFingerprint(text: string, cases: EvalCase[], links: Map<string, string> = new Map()): string {
	const used = linkedNotes(text).map(({ name }) => [name, links.get(name)]);
	const tested = cases.map(({ input, variables, criteria }) => [input, [...variables], criteria]);
	return hashContent(JSON.stringify([text, tested, used])).slice(0, 16);
}

type Frontmatter = Record<string, unknown>;

/** Every test and result in the vault, gathered once from Obsidian's index. */
export class TestIndex {
	private tests = new Map<string, TFile[]>();
	private runs = new Map<string, Frontmatter[]>();

	constructor(
		private app: App,
		private settings: Pick<PluginSettings, 'providers'>
	) {
		for (const file of app.vault.getMarkdownFiles()) {
			const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
			if (frontmatter?.type === 'eval') add(this.tests, readProperty(frontmatter, 'evalTarget'), file);
			if (frontmatter?.type === 'run') add(this.runs, readProperty(frontmatter, 'runTest'), frontmatter);
		}
	}

	/** Undefined for a note without tests. */
	async stateOf(file: TFile): Promise<TestState | undefined> {
		const tests = this.tests.get(file.path);
		if (!tests) return undefined;
		const { app, settings } = this;
		const { type, text } = await readNoteState(app, file);
		const links = type === 'prompt' ? (await readLinkedNotes(app, [text], file.path)).values : undefined;
		const model = readModelChoice(readNote(await app.vault.read(file)).frontmatter, settings);

		const states: TestState[] = [];
		for (const test of tests) {
			const fingerprint = testFingerprint(text, parseEval(readNote(await app.vault.read(test)).body).cases, links);
			const runs = (this.runs.get(test.path) ?? []).filter((run) => readProperty(run, 'runFingerprint') === fingerprint);
			// The model the note uses is the one that matters. The others only count when it was not tested.
			const own = runs.filter(
				(run) =>
					readProperty(run, 'runModel') === model?.model &&
					readProperty(run, 'runProvider') === providerName(settings.providers, model?.provider ?? '')
			);
			states.push(resultOf(latestPerModel(own.length > 0 ? own : runs)));
		}
		if (states.includes('failed')) return 'failed';
		return states.includes('untested') ? 'untested' : 'passed';
	}
}

function add<T>(map: Map<string, T[]>, key: unknown, value: T): void {
	if (typeof key === 'string') map.set(key, [...(map.get(key) ?? []), value]);
}

function latestPerModel(runs: Frontmatter[]): Frontmatter[] {
	const dateOf = (run: Frontmatter) => String(readProperty(run, 'runDate'));
	const latest = new Map<string, Frontmatter>();
	for (const run of runs) {
		const key = `${String(readProperty(run, 'runProvider'))}/${String(readProperty(run, 'runModel'))}`;
		const known = latest.get(key);
		if (!known || dateOf(run) >= dateOf(known)) latest.set(key, run);
	}
	return [...latest.values()];
}

/** A test without criteria checked nothing, so it says nothing. */
function resultOf(runs: Frontmatter[]): TestState {
	const rates = runs.map((run) => readProperty(run, 'runPassRate'));
	if (runs.some((run) => Number(readProperty(run, 'runFailures')) > 0)) return 'failed';
	if (rates.some((rate) => typeof rate === 'number' && rate < 100)) return 'failed';
	return rates.length > 0 && rates.every((rate) => rate === 100) ? 'passed' : 'untested';
}
