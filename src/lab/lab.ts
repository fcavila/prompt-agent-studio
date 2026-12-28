/** Ties versions, tests and the run log to the vault, the dialogs and the providers. */

import { Notice, TFile } from 'obsidian';
import type { App } from 'obsidian';
import type { FinishedRun } from '../commands/runPrompt';
import { ItemFormModal } from '../commands/ItemFormModal';
import { EvalModal } from '../evals/EvalModal';
import type { EvalResultRow } from '../evals/EvalModal';
import { CompareModal } from '../evals/CompareModal';
import type { RecordedRun } from '../evals/CompareModal';
import { parseReport } from '../evals/compare';
import { evalTemplate, parseEval } from '../evals/parseEval';
import { fenced, reportBody } from '../evals/report';
import { ASSUMED_ANSWER_TOKENS, estimateCost, judgeCost, findPlanProblems, plannedTexts, runEval, summarize } from '../evals/runEval';
import type { Attempt, Call, EvalPlan, VariantResult } from '../evals/runEval';
import { testFingerprint } from '../evals/testState';
import { errorText, t } from '../i18n';
import { detectVariables } from '../prompts/variables';
import { openRun } from '../privacy/outgoing';
import type { Destination, Permit } from '../privacy/outgoing';
import { destinationFor } from '../runs/destination';
import { readModelChoice } from '../runs/modelChoice';
import type { OpenModelModal, ProviderModelChoice } from '../runs/modelChoice';
import { costOf, priceLookup } from '../runs/pricing';
import { limitReached, money } from '../runs/spending';
import { generateRunsBase, saveRunRecord } from '../runs/runLog';
import type { RunRecord } from '../runs/runLog';
import { providerName } from '../providers/profiles';
import type { PluginSettings } from '../settings/settingsSchema';
import { buildEvalFrontmatter } from '../storage/frontmatterSchema';
import { noteLanguage, rootFolder, runsBasePath, runsFolder, studioFolder } from '../storage/paths';
import { readProperty } from '../storage/properties';
import { readNote } from '../storage/readNote';
import type { VaultStorage } from '../storage/vaultStorage';
import { versionedType } from '../versions/instructionText';
import { listSnapshots, readNoteState, replaceNoteText, restoreSnapshot, sameState, saveSnapshot, versionLabel } from '../versions/snapshots';
import type { NoteState } from '../versions/snapshots';
import { askChoice } from '../views/ChoiceModal';
import { VersionsModal } from '../versions/VersionsModal';
import { casesRequest, comparePlaceholders, improveRequest, readCases, readImproved } from './assistant';
import type { Request } from './assistant';
import { ImproveModal } from './ImproveModal';
import { readLinkedNotes } from './noteContext';
import { SuggestedCasesModal } from './SuggestedCasesModal';

/** Older versions can still be compared through "View versions". */
const VERSIONS_OFFERED = 10;
const RUNS_OFFERED = 30;
/** The results of one test are recorded one right after the other. */
const SAME_TEST_MS = 60_000;

export interface LabDeps {
	app: App;
	vaultStorage: VaultStorage;
	getSettings: () => PluginSettings;
	saveSettings: () => Promise<void>;
	pickModel: OpenModelModal;
	openNote: (file: TFile) => Promise<void>;
}

export class Lab {
	constructor(private deps: LabDeps) {}

	private nameOf(provider: string): string {
		return providerName(this.deps.getSettings().providers, provider);
	}

	async saveVersion(file: TFile): Promise<void> {
		// Checked before the dialog, so nobody writes a reason for a note without versions.
		await readNoteState(this.deps.app, file);
		const options = {
			heading: t('cmd.saveVersion'),
			confirm: t('ui.save'),
			description: { name: t('version.reason'), hint: t('version.reasonHint') },
		};
		new ItemFormModal(this.deps.app, options, ({ description }) => {
			saveSnapshot(this.deps, file, description.replace(/\s+/g, ' ')).then(
				({ created, number }) => new Notice(t(created ? 'version.saved' : 'version.unchanged', { number })),
				(error) => new Notice(t('version.failed', { error: errorText(error) }))
			);
		}).open();
	}

	async showVersions(file: TFile): Promise<void> {
		const { app } = this.deps;
		const current = await readNoteState(app, file);
		const snapshots = await listSnapshots(app, file.path);
		if (snapshots.length === 0) {
			new Notice(t('version.none'));
			return;
		}
		new VersionsModal(app, file.basename, current, snapshots, {
			open: (snapshot) => void this.deps.openNote(snapshot.file),
			restore: async (snapshot) => {
				const saved = await restoreSnapshot(this.deps, file, snapshot);
				new Notice(t('version.restored', { number: snapshot.number, saved: saved.number }));
			},
		}).open();
	}

	async createEval(file: TFile): Promise<void> {
		const { type, text } = await readNoteState(this.deps.app, file);
		const isPrompt = type === 'prompt';
		await this.createEvalNote(file, evalTemplate(!isPrompt, isPrompt ? detectVariables(text) : []));
	}

	private async createEvalNote(file: TFile, body: string): Promise<void> {
		const { app, vaultStorage, openNote } = this.deps;
		const folder = studioFolder();
		const base = `${file.basename}-${noteLanguage() === 'pt' ? 'teste' : 'test'}`;
		let name = base;
		for (let n = 2; app.vault.getAbstractFileByPath(`${folder}/${name}.md`); n++) name = `${base}-${n}`;
		await openNote(await vaultStorage.createNote(folder, name, body, () => buildEvalFrontmatter(file.path)));
	}

	/** `file` is a test, or a note to test: then its test opens, or the user picks one or makes the first. */
	async testNote(file: TFile): Promise<void> {
		const { app } = this.deps;
		if (readNote(await app.vault.read(file)).frontmatter.type === 'eval') return this.openEval(file);
		await readNoteState(app, file);
		const tests = app.vault.getMarkdownFiles().filter((test) => {
			const frontmatter = app.metadataCache.getFileCache(test)?.frontmatter;
			return frontmatter?.type === 'eval' && readProperty(frontmatter, 'evalTarget') === file.path;
		});
		const [first] = tests;
		if (!first) {
			const answer = await askChoice(app, { heading: t('test.none'), body: t('test.noneBody', { note: file.basename }) }, [
				{ id: 'write', label: t('test.write') },
				{ id: 'suggest', label: t('cmd.suggestCases'), main: true },
			]);
			if (answer === 'write') await this.createEval(file);
			if (answer === 'suggest') await this.suggestCases(file);
			return;
		}
		if (tests.length === 1) return this.openEval(first);
		const path = await askChoice(
			app,
			{ heading: t('test.which'), body: t('test.whichBody', { note: file.basename }) },
			tests.map((test) => ({ id: test.path, label: test.basename }))
		);
		const chosen = tests.find((test) => test.path === path);
		if (chosen) await this.openEval(chosen);
	}

	private async readEval(file: TFile): Promise<{ target: TFile; body: string }> {
		const { app } = this.deps;
		const { frontmatter, body } = readNote(await app.vault.read(file));
		if (frontmatter.type !== 'eval') throw new Error(t('eval.notEval'));
		const written = readProperty(frontmatter, 'evalTarget');
		const targetPath = typeof written === 'string' ? written : '';
		const target = app.vault.getAbstractFileByPath(targetPath);
		if (!(target instanceof TFile)) throw new Error(t('eval.noTarget', { path: targetPath }));
		return { target, body };
	}

	/** Opens the dialog. Nothing is sent until the user confirms the number of calls. */
	async openEval(file: TFile): Promise<void> {
		const { app, pickModel } = this.deps;
		const { target, body } = await this.readEval(file);
		const { cases, problems } = parseEval(body);
		if (problems.length > 0) throw new Error(problems.join('\n'));

		const targetFrontmatter = readNote(await app.vault.read(target)).frontmatter;
		const type = versionedType(targetFrontmatter.type);
		if (!type) throw new Error(t('version.wrongType'));
		const current = await readNoteState(app, target);
		if (!current.text) throw new Error(t('version.empty'));
		const snapshots = await listSnapshots(app, target.path);
		// The note itself comes first; when it is exactly the latest version it is listed once, under its number.
		const [latest] = snapshots;
		const isLatest = latest !== undefined && sameState(latest, current);
		const versions = [
			{ label: isLatest ? `v${latest.number}` : t('version.current'), text: current.text },
			...snapshots.slice(isLatest ? 1 : 0, VERSIONS_OFFERED).map(({ number, text }) => ({ label: `v${number}`, text })),
		];
		new EvalModal(app, {
			title: target.basename,
			type,
			cases,
			versions,
			links: (await this.linksOf({ type, versions }, target)).values,
			model: readModelChoice(targetFrontmatter, this.deps.getSettings()),
			providerName: (id) => this.nameOf(id),
			pickModel,
			describeCost: (plan) => this.describeCost(plan),
			run: (plan, isStopped, onProgress) => this.runPlan(plan, file, target, isStopped, onProgress),
		}).open();
	}

	/** Only a prompt has links to fill in; in the other notes they are plain text. */
	private linksOf({ type, versions }: Pick<EvalPlan, 'type' | 'versions'>, target: TFile) {
		return readLinkedNotes(this.deps.app, type === 'prompt' ? versions.map(({ text }) => text) : [], target.path);
	}

	private describeCost(plan: EvalPlan): string[] {
		const { app } = this.deps;
		const settings = this.deps.getSettings();
		const cost = estimateCost(plan, priceLookup(app, settings));
		if (cost === undefined) return [t('eval.estimateUnknown')];
		const lines = [t('eval.estimate', { cost: money(cost), tokens: ASSUMED_ANSWER_TOKENS })];
		const limit = cost > 0 ? limitReached(app, settings, cost) : undefined;
		if (limit) lines.push(t('eval.overLimit', { limit }));
		return lines;
	}

	private async runPlan(
		chosen: EvalPlan,
		evalFile: TFile,
		target: TFile,
		isStopped: () => boolean,
		onProgress: (done: number, total: number) => void
	): Promise<EvalResultRow[] | undefined> {
		const { app } = this.deps;
		const settings = { ...this.deps.getSettings() };
		// Read again: what is sent, and which private notes it comes from, must match what the notes say now.
		const linked = await this.linksOf(chosen, target);
		if (linked.problems.length > 0) throw new Error(linked.problems.join('\n'));
		const plan = { ...chosen, links: linked.values };
		const destinations = new Map<ProviderModelChoice, Destination>();
		for (const choice of [...plan.models, ...(plan.judge ? [plan.judge] : [])]) {
			destinations.set(choice, destinationFor(app, settings, choice));
		}
		const permit = await openRun({
			app,
			settings,
			purpose: 'test',
			sources: [evalFile, target, ...linked.sources],
			destinations: [...destinations.values()],
			texts: plannedTexts(plan),
		});
		if (!permit) return undefined;
		const call: Call = (choice, prompt, systemPrompt) => {
			const destination = destinations.get(choice);
			if (!destination) throw new Error(t('run.noProfile'));
			return permit.send(destination, prompt, systemPrompt);
		};

		const results = await runEval(plan, {
			call,
			isStopped: () => isStopped() || permit.limitMessage !== undefined,
			onProgress,
		});
		if (permit.limitMessage) new Notice(`Prompt and Agent Studio: ${permit.limitMessage}`, 0);
		const rows: EvalResultRow[] = [];
		for (const result of results) rows.push(await this.recordVariant(result, plan, evalFile, target, permit));
		return rows;
	}

	private async recordVariant(
		result: VariantResult,
		plan: EvalPlan,
		evalFile: TFile,
		target: TFile,
		permit: Permit
	): Promise<EvalResultRow> {
		const settings = this.deps.getSettings();
		const priceOf = priceLookup(this.deps.app, settings);
		const summary = summarize(result, priceOf);
		const notes: string[] = [];
		if (result.judgeCalls > 0 && plan.judge) {
			const cost = judgeCost(result, plan.judge, priceOf);
			notes.push(
				t('eval.judgeNote', {
					calls: result.judgeCalls,
					model: plan.judge.model,
					cost: cost === undefined ? t('eval.unknownCost') : `US$ ${cost.toFixed(4)}`,
				})
			);
		}
		if (summary.undecided > 0) notes.push(t('eval.undecided', { count: summary.undecided }));
		const provider = this.nameOf(result.choice.provider);
		const costOfAttempt = ({ outcome }: Attempt) => (outcome.ok ? costOf(priceOf(result.choice), outcome.usage) : undefined);
		const report = (metricsOnly?: boolean) => reportBody(result, notes, { metricsOnly, costOf: costOfAttempt });
		// A test that was stopped, or that has nothing but passes and doubts, must not count as passed.
		const decided = summary.undecided === 0 || (summary.passRate ?? 100) < 100;
		const complete = result.attempts.length === plan.cases.length * plan.repetitions && decided;
		const tested = plan.versions.find(({ label }) => label === result.version)?.text;
		const record: RunRecord = {
			...summary,
			notePath: target.path,
			noteName: target.basename,
			version: result.version,
			provider,
			model: result.choice.model,
			evalPath: evalFile.path,
			calls: result.attempts.length,
			fingerprint: complete && tested !== undefined ? testFingerprint(tested, plan.cases, plan.links) : undefined,
			isPrivate: permit.isPrivate,
			body: permit.forRecord(report(settings.metricsOnly)),
		};
		let saved: TFile | undefined;
		try {
			saved = await this.record(record);
		} catch (error) {
			// The calls were already paid for: the result still has to reach the screen.
			new Notice(t('eval.resultNotSaved', { error: errorText(error) }), 0);
		}
		return {
			...summary,
			version: result.version,
			model: `${provider} / ${result.choice.model}`,
			report: report(),
			open: saved && (() => void this.deps.openNote(saved)),
		};
	}

	/** `file` is a test, or a note that has tests. */
	async openComparison(file: TFile): Promise<void> {
		const { app } = this.deps;
		const found = app.vault.getMarkdownFiles().flatMap((run) => {
			const frontmatter = (app.metadataCache.getFileCache(run)?.frontmatter ?? {}) as Record<string, unknown>;
			const test = readProperty(frontmatter, 'runTest');
			const isMine = test === file.path || (test !== undefined && readProperty(frontmatter, 'runTarget') === file.path);
			return frontmatter.type === 'run' && isMine ? [{ run, frontmatter, test, date: String(readProperty(frontmatter, 'runDate')) }] : [];
		});
		found.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.run.path.localeCompare(b.run.path)));
		const [newest] = found;
		if (!newest) throw new Error(t('compare.none'));
		const chosen = new Set<RecordedRun>();
		const runs = found.slice(0, RUNS_OFFERED).map(({ run, frontmatter, test, date }) => {
			const text = (key: 'runVersion' | 'runProvider' | 'runModel') => {
				const value = readProperty(frontmatter, key);
				return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
			};
			const number = (key: 'runPassRate' | 'runCost') => {
				const value = readProperty(frontmatter, key);
				return typeof value === 'number' ? value : undefined;
			};
			const model = `${text('runProvider')} / ${text('runModel')}`;
			const when = date.replace('T', ' ').slice(0, 16);
			const recorded: RecordedRun = {
				date: when,
				version: text('runVersion'),
				model,
				load: async () => ({
					version: `${text('runVersion')} · ${when}`,
					model,
					passRate: number('runPassRate'),
					costUsd: number('runCost'),
					attempts: parseReport(readNote(await app.vault.read(run)).body),
				}),
			};
			if (test === newest.test && Date.parse(newest.date) - Date.parse(date) <= SAME_TEST_MS) chosen.add(recorded);
			return recorded;
		});
		new CompareModal(app, file.basename, runs, chosen).open();
	}

	/** `file` is a note to test, or a test to add cases to. Nothing is saved or run before the user reads the cases. */
	async suggestCases(file: TFile): Promise<void> {
		const { app, vaultStorage, openNote } = this.deps;
		const isEval = readNote(await app.vault.read(file)).frontmatter.type === 'eval';
		const { target, body } = isEval ? await this.readEval(file) : { target: file, body: '' };
		const state = await readNoteState(app, target);
		if (!state.text) throw new Error(t('version.empty'));
		const known = parseEval(body).cases.map(({ name }) => name);
		const reply = await this.ask([file, target], casesRequest(state, known));
		if (!reply) return;

		const { type, text } = state;
		const versions = [{ label: t('version.current'), text }];
		const links = (await this.linksOf({ type, versions }, target)).values;
		const findProblems = (written: string) => {
			const { cases, problems } = parseEval(written);
			return [...problems, ...findPlanProblems({ type, cases, versions, links })];
		};
		new SuggestedCasesModal(app, readCases(reply.text), findProblems, async (cases) => {
			if (!isEval) return this.createEvalNote(target, `${t('eval.templateIntro')}\n\n${cases}\n`);
			await vaultStorage.editContent(file, (raw) => `${raw.trimEnd()}\n\n${cases}\n`);
			await openNote(file);
		}).open();
	}

	async improve(file: TFile): Promise<void> {
		const { app } = this.deps;
		const before = await readNoteState(app, file);
		if (!before.text) throw new Error(t('version.empty'));
		const options = {
			heading: t('cmd.improve'),
			confirm: t('vars.Continue'),
			description: { name: t('improve.goal'), hint: t('improve.goalHint') },
		};
		new ItemFormModal(app, options, ({ description }) => {
			this.proposeText(file, before, description).catch(
				(error) => new Notice(t('action.failed', { error: errorText(error) }), 0)
			);
		}).open();
	}

	private async proposeText(file: TFile, before: NoteState, goal: string): Promise<void> {
		const reply = await this.ask([file], improveRequest(before, goal));
		if (!reply) return;
		const after = reply.truncated ? undefined : readImproved(reply.text);
		if (!after) throw new Error(t('improve.incomplete'));
		if (after === before.text) {
			new Notice(t('improve.same'));
			return;
		}
		const { lost, added } = before.type === 'prompt' ? comparePlaceholders(before.text, after) : { lost: [], added: [] };
		const warnings = [
			...(lost.length > 0 ? [t('improve.lost', { names: lost.join(', ') })] : []),
			...(added.length > 0 ? [t('improve.added', { names: added.join(', ') })] : []),
		];
		new ImproveModal(this.deps.app, { title: file.basename, before: before.text, after, warnings }, () => {
			replaceNoteText(this.deps, file, before, after, t('improve.reason')).then(
				({ number }) => new Notice(t('improve.done', { number })),
				(error) => new Notice(t('action.failed', { error: errorText(error) }), 0)
			);
		}).open();
	}

	/** One call to the model of the note, or to one the user picks. Undefined when the user cancels. */
	private async ask(sources: TFile[], { system, prompt }: Request): Promise<{ text: string; truncated: boolean } | undefined> {
		const { app, getSettings, pickModel } = this.deps;
		const settings = getSettings();
		// The last source is the note whose text is being worked on.
		const note = sources[sources.length - 1];
		const saved = note && readModelChoice(readNote(await app.vault.read(note)).frontmatter, settings);
		const choice = saved ?? (await pickModel());
		if (!choice) return undefined;
		const destination = destinationFor(app, settings, choice);
		const permit = await openRun({ app, settings, purpose: 'test', sources, destinations: [destination], texts: [prompt] });
		if (!permit) return undefined;
		const waiting = new Notice(t('assistant.waiting', { model: `${this.nameOf(choice.provider)} / ${choice.model}` }), 0);
		const outcome = await permit.send(destination, prompt, system).finally(() => waiting.hide());
		if (!outcome.ok) throw new Error(outcome.error);
		return outcome;
	}

	/** Called after "Run prompt" when the user asked to keep every run. The answer is already in the note, so a failure here only warns. */
	async recordPromptRun(file: TFile, { choice, outcome, text, seconds, permit }: FinishedRun): Promise<void> {
		const settings = this.deps.getSettings();
		if (!settings.recordRuns) return;
		try {
			const usage = outcome.ok ? outcome.usage : {};
			await this.record({
				notePath: file.path,
				noteName: file.basename,
				version: await versionLabel(this.deps.app, file),
				provider: this.nameOf(choice.provider),
				model: choice.model,
				calls: 1,
				failures: outcome.ok ? 0 : 1,
				...usage,
				costUsd: costOf(priceLookup(this.deps.app, settings)(choice), usage),
				seconds,
				isPrivate: permit.isPrivate,
				body: settings.metricsOnly ? '' : permit.forRecord(`${outcome.ok ? fenced(text) : text}\n`),
			});
		} catch (error) {
			new Notice(t('eval.recordFailed', { error: errorText(error) }));
		}
	}

	private async record(record: RunRecord): Promise<TFile> {
		const { app, vaultStorage } = this.deps;
		await this.shipRunsBase();
		return saveRunRecord(vaultStorage, (path) => app.vault.getAbstractFileByPath(path) !== null, record);
	}

	/** Once per vault: a Base the user deleted stays deleted. */
	private async shipRunsBase(): Promise<void> {
		const { app, vaultStorage } = this.deps;
		const settings = this.deps.getSettings();
		if (settings.runsBaseShipped) return;
		await vaultStorage.ensureFolder(runsFolder());
		if (!app.vault.getAbstractFileByPath(runsBasePath())) {
			await vaultStorage.createFile(rootFolder(), runsBasePath().slice(rootFolder().length + 1), generateRunsBase());
		}
		settings.runsBaseShipped = true;
		await this.deps.saveSettings();
	}
}
