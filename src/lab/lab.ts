/** Ties versions, tests and the run log to the vault, the dialogs and the providers. */

import { Notice, TFile } from 'obsidian';
import type { App } from 'obsidian';
import type { FinishedRun } from '../commands/runPrompt';
import { ItemFormModal } from '../commands/ItemFormModal';
import { EvalModal } from '../evals/EvalModal';
import type { EvalResultRow } from '../evals/EvalModal';
import { evalTemplate, parseEval } from '../evals/parseEval';
import { fenced, reportBody } from '../evals/report';
import { ASSUMED_ANSWER_TOKENS, estimateCost, judgeCost, plannedTexts, runEval, summarize } from '../evals/runEval';
import type { Call, EvalPlan, VariantResult } from '../evals/runEval';
import { errorText, t } from '../i18n';
import { detectVariables } from '../prompts/variables';
import { openRun } from '../privacy/outgoing';
import type { Permit } from '../privacy/outgoing';
import { readModelChoice } from '../runs/modelChoice';
import type { OpenModelModal, ProviderModelChoice } from '../runs/modelChoice';
import { costOf, priceLookup } from '../runs/pricing';
import { limitReached, money } from '../runs/spending';
import { generateRunsBase, saveRunRecord } from '../runs/runLog';
import type { RunRecord } from '../runs/runLog';
import { addressProblem, getProviderAccess } from '../settings/providerKeys';
import type { ProviderAccess } from '../settings/providerKeys';
import { providerName } from '../providers/profiles';
import type { PluginSettings } from '../settings/settingsSchema';
import { buildEvalFrontmatter } from '../storage/frontmatterSchema';
import { noteLanguage, rootFolder, runsBasePath, runsFolder, studioFolder } from '../storage/paths';
import { readProperty } from '../storage/properties';
import { readNote } from '../storage/readNote';
import type { VaultStorage } from '../storage/vaultStorage';
import { versionedType } from '../versions/instructionText';
import { listSnapshots, readNoteState, restoreSnapshot, sameState, saveSnapshot, versionLabel } from '../versions/snapshots';
import { VersionsModal } from '../versions/VersionsModal';

/** Older versions can still be compared through "View versions". */
const VERSIONS_OFFERED = 10;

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
		const { app, vaultStorage, openNote } = this.deps;
		const folder = studioFolder();
		const { type, text } = await readNoteState(app, file);
		const base = `${file.basename}-${noteLanguage() === 'pt' ? 'teste' : 'test'}`;
		let name = base;
		for (let n = 2; app.vault.getAbstractFileByPath(`${folder}/${name}.md`); n++) name = `${base}-${n}`;
		const isPrompt = type === 'prompt';
		const body = evalTemplate(!isPrompt, isPrompt ? detectVariables(text) : []);
		await openNote(await vaultStorage.createNote(folder, name, body, () => buildEvalFrontmatter(file.path)));
	}

	/** Opens the dialog. Nothing is sent until the user confirms the number of calls. */
	async openEval(file: TFile): Promise<void> {
		const { app, pickModel } = this.deps;
		const { frontmatter, body } = readNote(await app.vault.read(file));
		if (frontmatter.type !== 'eval') throw new Error(t('eval.notEval'));
		const written = readProperty(frontmatter, 'evalTarget');
		const targetPath = typeof written === 'string' ? written : '';
		const target = app.vault.getAbstractFileByPath(targetPath);
		if (!(target instanceof TFile)) throw new Error(t('eval.noTarget', { path: targetPath }));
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
			model: readModelChoice(targetFrontmatter, this.deps.getSettings()),
			providerName: (id) => this.nameOf(id),
			pickModel,
			describeCost: (plan) => this.describeCost(plan),
			run: (plan, isStopped, onProgress) => this.runPlan(plan, file, target, isStopped, onProgress),
		}).open();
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
		plan: EvalPlan,
		evalFile: TFile,
		target: TFile,
		isStopped: () => boolean,
		onProgress: (done: number, total: number) => void
	): Promise<EvalResultRow[] | undefined> {
		const { app } = this.deps;
		const settings = { ...this.deps.getSettings() };
		const access = new Map<string, ProviderAccess & { ok: true }>();
		for (const { provider } of [...plan.models, ...(plan.judge ? [plan.judge] : [])]) {
			const found = getProviderAccess(app, settings, provider);
			if (!found.ok) {
				throw new Error(addressProblem(found.missing) ?? t('run.noKey', { provider: this.nameOf(provider) }));
			}
			access.set(provider, found);
		}
		const destinationOf = ({ provider, model }: ProviderModelChoice) => {
			const allowed = access.get(provider);
			if (!allowed) throw new Error(t('run.noProfile'));
			return { ...allowed, model };
		};
		const permit = await openRun({
			app,
			settings,
			sources: [evalFile, target],
			destinations: [...plan.models, ...(plan.judge ? [plan.judge] : [])].map(destinationOf),
			texts: plannedTexts(plan),
		});
		if (!permit) return undefined;
		const call: Call = (choice, prompt, systemPrompt) => permit.send(destinationOf(choice), prompt, systemPrompt);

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
		const record: RunRecord = {
			...summary,
			notePath: target.path,
			noteName: target.basename,
			version: result.version,
			provider,
			model: result.choice.model,
			evalPath: evalFile.path,
			calls: result.attempts.length,
			body: permit.forRecord(reportBody(result, notes, settings.metricsOnly)),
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
			open: saved && (() => void this.deps.openNote(saved)),
		};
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
