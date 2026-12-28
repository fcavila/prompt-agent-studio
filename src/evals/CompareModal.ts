/** Recorded test results side by side. The user can add older ones to the comparison. */

import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, t } from '../i18n';
import { renderComparison } from './compare';
import type { CompareColumn } from './compare';

export interface RecordedRun {
	/** Date and time, as shown. */
	date: string;
	version: string;
	model: string;
	load: () => Promise<CompareColumn>;
}

export class CompareModal extends Modal {
	private tableEl!: HTMLElement;
	/** Only the newest drawing counts: notes load at different speeds. */
	private drawId = 0;

	constructor(
		app: App,
		private title: string,
		private runs: RecordedRun[],
		private chosen: Set<RecordedRun>
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('eval.results', { title: this.title }) });
		const list = contentEl.createEl('details', { cls: 'studio-preview-details' });
		list.createEl('summary', { text: t('compare.choose', { count: this.runs.length }) });
		for (const run of this.runs) {
			new Setting(list)
				.setName(`${run.version} · ${run.model}`)
				.setDesc(run.date)
				.addToggle((toggle) =>
					toggle.setValue(this.chosen.has(run)).onChange((on) => {
						if (on) this.chosen.add(run);
						else this.chosen.delete(run);
						void this.draw();
					})
				);
		}
		this.tableEl = contentEl.createDiv();
		void this.draw();
	}

	private async draw(): Promise<void> {
		const id = ++this.drawId;
		try {
			const columns = await Promise.all(this.runs.filter((run) => this.chosen.has(run)).map((run) => run.load()));
			if (id !== this.drawId) return;
			this.tableEl.empty();
			renderComparison(this.tableEl, columns);
		} catch (error) {
			new Notice(t('action.failed', { error: errorText(error) }));
		}
	}

	onClose(): void {
		this.drawId++;
		this.contentEl.empty();
	}
}
