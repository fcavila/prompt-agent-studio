/** Lists every file a sync would touch, with its difference. Only what is left on is written. */

import { Modal, Setting } from 'obsidian';
import type { App, ButtonComponent, TFile } from 'obsidian';
import type { TestState } from '../evals/testState';
import { t } from '../i18n';
import type { PlanItem } from '../targets/planSync';
import { renderDiff } from '../views/renderDiff';

const GROUPS = ['disk-changed', 'retired', 'remove', 'missing', 'vault-changed', 'blocked'] as const;

/** Off until the user decides: what could lose an outside edit, leak a key or delete a file. */
export function needsDecision(item: PlanItem): boolean {
	return item.state === 'disk-changed' || item.state === 'remove' || item.secret !== undefined || item.undecided === true;
}

export class SyncPreviewModal extends Modal {
	private chosen: Set<PlanItem>;
	private answered = false;
	private button?: ButtonComponent;

	constructor(
		app: App,
		private items: PlanItem[],
		private again: boolean,
		private onAnswer: (chosen: PlanItem[] | undefined) => void,
		/** Only for notes that have a test. Never a reason to hold a file back. */
		private tests: Map<TFile, TestState> = new Map()
	) {
		super(app);
		this.chosen = new Set(items.filter((item) => item.state !== 'blocked' && !needsDecision(item)));
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('preview.heading') });
		contentEl.createEl('p', { text: t(this.again ? 'preview.again' : 'preview.explain') });
		for (const group of GROUPS) {
			const items = this.items.filter((item) => (item.retired ? 'retired' : item.state) === group);
			if (items.length === 0) continue;
			new Setting(contentEl)
				.setName(`${t(`preview.${group}`)} (${items.length})`)
				.setDesc(t(`preview.${group}Desc`))
				.setHeading();
			for (const item of items) this.renderItem(contentEl, item);
		}
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) => {
				this.button = btn;
				btn.setCta().onClick(() => {
					this.answered = true;
					this.close();
					this.onAnswer(this.items.filter((item) => this.chosen.has(item)));
				});
			});
		this.updateButton();
	}

	private renderItem(parent: HTMLElement, item: PlanItem): void {
		const row = new Setting(parent)
			.setName(`${item.file.basename} → ${item.label}`)
			.setDesc(item.problem?.message ?? item.path);
		if (item.state === 'blocked') return;

		row.addToggle((toggle) => {
			toggle.toggleEl.setAttribute('aria-label', item.path);
			toggle.setValue(this.chosen.has(item)).onChange((on) => {
				if (on) this.chosen.add(item);
				else this.chosen.delete(item);
				this.updateButton();
			});
		});
		const warnings = [...item.notes];
		if (item.secret) warnings.unshift(t('sync.secretBody', { path: item.path, sample: item.secret }));
		const test = item.state === 'remove' ? undefined : this.tests.get(item.file);
		if (test === 'passed') parent.createEl('p', { cls: 'studio-hint', text: t('test.passed') });
		else if (test) warnings.push(t(`test.${test}Sync`));
		for (const text of warnings) parent.createEl('p', { cls: 'studio-warning', text });

		const details = parent.createEl('details', { cls: 'studio-preview-details' });
		details.createEl('summary', { text: t('preview.showChange') });
		// Drawn when opened: a list of a hundred files would otherwise build a hundred diffs.
		details.addEventListener('toggle', () => renderDiff(details, item.current, item.next), { once: true });
	}

	private updateButton(): void {
		this.button?.setButtonText(t('preview.apply', { count: this.chosen.size })).setDisabled(this.chosen.size === 0);
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.answered) this.onAnswer(undefined);
	}
}
