/** Asks for the period of the report. */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { dateText, daysFromNow } from './dates';
import type { Period } from './report';

/** Three months, today included. */
const DEFAULT_DAYS = 90;
const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);

export class ReportModal extends Modal {
	private period: Period = { from: daysFromNow(1 - DEFAULT_DAYS), to: dateText(new Date()) };

	constructor(
		app: App,
		private onSubmit: (period: Period) => void
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, period } = this;
		contentEl.createEl('h2', { text: t('cmd.report') });
		contentEl.createEl('p', { cls: 'studio-hint', text: t('report.explain') });
		for (const end of ['from', 'to'] as const) {
			new Setting(contentEl).setName(t(`report.${end}`)).addText((text) => {
				text.inputEl.type = 'date';
				text.setValue(period[end]).onChange((value) => {
					period[end] = value;
				});
			});
		}
		const problem = contentEl.createEl('p', { cls: 'studio-form-problem' });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('report.create'))
					.setCta()
					.onClick(() => {
						if (!isDate(period.from) || !isDate(period.to) || period.from > period.to) {
							problem.setText(t('report.wrongPeriod'));
							return;
						}
						this.close();
						this.onSubmit(period);
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
