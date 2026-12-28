/** Chooses what to compare, shows how many calls that means, then follows the run and shows the result. */

import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, t } from '../i18n';
import type { ProviderId } from '../providers/profiles';
import { runsFolder } from '../storage/paths';
import type { OpenModelModal, ProviderModelChoice } from '../runs/modelChoice';
import { parseReport, renderComparison } from './compare';
import { countCalls, findPlanProblems } from './runEval';
import type { EvalPlan, VersionUnderTest } from './runEval';

const MAX_REPETITIONS = 10;

export interface EvalResultRow {
	version: string;
	model: string;
	passRate?: number;
	costUsd?: number;
	seconds: number;
	failures: number;
	undecided: number;
	/** The full report, answers included even when the vault only keeps numbers. */
	report: string;
	/** Undefined when the record could not be saved. */
	open?: () => void;
}

export interface EvalModalOptions {
	title: string;
	type: EvalPlan['type'];
	cases: EvalPlan['cases'];
	versions: VersionUnderTest[];
	links: EvalPlan['links'];
	model?: ProviderModelChoice;
	providerName: (id: ProviderId) => string;
	pickModel: OpenModelModal;
	/** What the plan should cost and what is left of the limits, one line each. */
	describeCost: (plan: EvalPlan) => string[];
	/** Resolves with one row per variant, or `undefined` when the user cancelled before the first call. */
	run: (
		plan: EvalPlan,
		isStopped: () => boolean,
		onProgress: (done: number, total: number) => void
	) => Promise<EvalResultRow[] | undefined>;
}


export class EvalModal extends Modal {
	private versions: Set<VersionUnderTest>;
	private models: ProviderModelChoice[];
	private judge?: ProviderModelChoice;
	private repetitions = 1;
	private stopped = false;
	private closed = false;

	constructor(
		app: App,
		private options: EvalModalOptions
	) {
		super(app);
		this.versions = new Set(options.versions.slice(0, 1));
		this.models = options.model ? [options.model] : [];
		this.judge = options.model;
		this.modalEl.addClass('studio-wide-modal');
	}

	private nameOf({ provider, model }: ProviderModelChoice): string {
		return `${this.options.providerName(provider)} / ${model}`;
	}

	onOpen(): void {
		this.renderSetup();
	}

	private plan(): EvalPlan {
		const { type, cases, versions, links } = this.options;
		return {
			type,
			cases,
			links,
			versions: versions.filter((version) => this.versions.has(version)),
			models: this.models,
			repetitions: this.repetitions,
			judge: this.needsJudge() ? this.judge : undefined,
		};
	}

	private needsJudge(): boolean {
		return this.options.cases.some((test) => test.criteria.some((criterion) => criterion.kind === 'judge'));
	}

	private renderSetup(): void {
		const { contentEl, options } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: t('eval.heading', { title: options.title }) });

		new Setting(contentEl).setName(t('eval.versions')).setHeading();
		for (const version of options.versions) {
			new Setting(contentEl).setName(version.label).addToggle((toggle) =>
				toggle.setValue(this.versions.has(version)).onChange((on) => {
					if (on) this.versions.add(version);
					else this.versions.delete(version);
					this.renderSetup();
				})
			);
		}

		new Setting(contentEl)
			.setName(t('eval.models'))
			.setHeading()
			.addButton((btn) =>
				btn.setButtonText(t('eval.addModel')).onClick(async () => {
					const choice = await options.pickModel();
					if (!choice || this.models.some((other) => this.nameOf(other) === this.nameOf(choice))) return;
					this.models.push(choice);
					this.judge ??= choice;
					this.renderSetup();
				})
			);
		for (const choice of this.models) {
			new Setting(contentEl).setName(this.nameOf(choice)).addExtraButton((btn) =>
				btn
					.setIcon('trash')
					.setTooltip(t('eval.removeModel'))
					.onClick(() => {
						this.models = this.models.filter((other) => other !== choice);
						this.renderSetup();
					})
			);
		}

		new Setting(contentEl)
			.setName(t('eval.repetitions'))
			.setDesc(t('eval.repetitionsDesc'))
			.addDropdown((dropdown) => {
				for (let n = 1; n <= MAX_REPETITIONS; n++) dropdown.addOption(String(n), String(n));
				dropdown.setValue(String(this.repetitions)).onChange((value) => {
					this.repetitions = Number(value);
					this.renderSetup();
				});
			});

		if (this.needsJudge()) {
			new Setting(contentEl)
				.setName(t('eval.judgeModel'))
				.setDesc(`${this.judge ? this.nameOf(this.judge) : t('eval.none')}. ${t('eval.judgeReceives')}`)
				.addButton((btn) =>
					btn.setButtonText(t('eval.choose')).onClick(async () => {
						this.judge = (await options.pickModel()) ?? this.judge;
						this.renderSetup();
					})
				);
		}
		this.renderConfirm();
	}

	private renderConfirm(): void {
		const { contentEl } = this;
		const plan = this.plan();
		const problems = findPlanProblems(plan);
		if (plan.versions.length === 0) problems.push(t('eval.pickVersion'));
		if (plan.models.length === 0) problems.push(t('eval.pickModel'));
		if (this.needsJudge() && !plan.judge) problems.push(t('eval.pickJudge'));
		if (problems.length > 0) {
			const list = contentEl.createEl('ul');
			for (const problem of problems) list.createEl('li', { cls: 'studio-issue is-error', text: problem });
		}
		const { answers, judge } = countCalls(plan);
		contentEl.createEl('p', {
			cls: 'studio-eval-cost',
			text: t(judge > 0 ? 'eval.callsWithJudge' : 'eval.calls', { total: answers + judge, answers, judge }),
		});
		if (answers > 0) for (const text of this.options.describeCost(plan)) contentEl.createEl('p', { cls: 'studio-hint', text });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('eval.start'))
					.setCta()
					.setDisabled(problems.length > 0)
					.onClick(async () => {
						if (problems.length === 0) await this.start(plan);
					})
			);
	}

	private async start(plan: EvalPlan): Promise<void> {
		const { contentEl } = this;
		this.stopped = false;
		contentEl.empty();
		contentEl.createEl('h2', { text: t('eval.heading', { title: this.options.title }) });
		const progress = contentEl.createEl('p');
		contentEl.createEl('p', { cls: 'studio-hint', text: t('eval.background') });
		new Setting(contentEl).addButton((btn) =>
			btn.setButtonText(t('eval.stop')).onClick(() => {
				this.stopped = true;
				btn.setDisabled(true);
			})
		);
		try {
			const rows = await this.options.run(
				plan,
				() => this.stopped,
				(done, total) => progress.setText(t('eval.progress', { done, total }))
			);
			// The user cancelled a question asked before the first call.
			if (!rows) {
				if (!this.closed) this.renderSetup();
				return;
			}
			if (this.closed) new Notice(t('eval.finished', { title: this.options.title, folder: runsFolder() }), 0);
			else this.renderResults(rows);
		} catch (error) {
			new Notice(t('eval.failed', { error: errorText(error) }), 0);
			// Back to the choices, so a missing key does not throw them away.
			if (!this.closed) this.renderSetup();
		}
	}

	private renderResults(rows: EvalResultRow[]): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: t('eval.results', { title: this.options.title }) });
		if (rows.length === 0) contentEl.createEl('p', { text: t('eval.nothingRan') });
		const table = contentEl.createEl('table', { cls: 'studio-eval-table' });
		const head = table.createEl('tr');
		for (const key of ['version', 'model', 'passRate', 'cost', 'seconds', 'failures'] as const) {
			head.createEl('th', { text: t(`eval.col.${key}`) });
		}
		head.createEl('th');
		const best = Math.max(...rows.map((row) => row.passRate ?? -1));
		for (const row of rows) {
			const line = table.createEl('tr', rows.length > 1 && row.passRate === best ? { cls: 'is-best' } : {});
			const undecided = row.undecided > 0 ? ` (${t('eval.undecided', { count: row.undecided })})` : '';
			const cells = [
				row.version,
				row.model,
				(row.passRate === undefined ? '—' : `${Math.round(row.passRate)}%`) + undecided,
				row.costUsd === undefined ? '—' : `US$ ${row.costUsd.toFixed(4)}`,
				`${row.seconds.toFixed(1)} s`,
				String(row.failures),
			];
			for (const text of cells) line.createEl('td', { text });
			const cell = line.createEl('td');
			const { open } = row;
			if (!open) continue;
			cell.createEl('button', { text: t('eval.openRun') }).addEventListener('click', () => {
				this.close();
				open();
			});
		}
		if (rows.some((row) => row.costUsd === undefined)) {
			contentEl.createEl('p', { cls: 'studio-hint', text: t('eval.noCost') });
		}
		renderComparison(contentEl, rows.map((row) => ({ ...row, attempts: parseReport(row.report) })));
	}

	/** Closing does not stop a run in progress: its answers are still saved. */
	onClose(): void {
		this.closed = true;
		this.contentEl.empty();
	}
}
