/** The result of checking the history of decisions. */

import { Modal } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { t } from '../i18n';
import type { HistoryCheck } from './decisions';

export class HistoryCheckModal extends Modal {
	constructor(
		app: App,
		private result: HistoryCheck
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		const { count, altered, afterMissing } = this.result;
		contentEl.createEl('h2', { text: t('cmd.checkHistory') });
		if (altered.length + afterMissing.length === 0) {
			contentEl.createEl('p', { text: t(count > 0 ? 'history.clean' : 'history.empty', { count }) });
		}
		this.list(t('history.altered'), altered);
		this.list(t('history.missing'), afterMissing);
		contentEl.createEl('p', { cls: 'studio-hint', text: t('history.limits') });
	}

	private list(title: string, files: TFile[]): void {
		if (files.length === 0) return;
		this.contentEl.createEl('p', { cls: 'studio-warning', text: title });
		const list = this.contentEl.createEl('ul');
		for (const { path } of files) list.createEl('li', { text: path });
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
