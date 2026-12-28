/** Everything that is about to be approved, on one screen. Asks for a name and a reason. */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { renderDiff } from '../views/renderDiff';

export interface ApprovalRequest {
	noteName: string;
	/** The record and the tests, one line each. */
	facts: string[];
	warnings: string[];
	/** Approving goes against a requirement, and is recorded as such. */
	isException: boolean;
	/** The text of the last approval; absent for the first one, or when its version is gone. */
	before?: string;
	after: string;
	by: string;
}

export class ApprovalModal extends Modal {
	private reason = '';

	constructor(
		app: App,
		private request: ApprovalRequest,
		private onSubmit: (by: string, reason: string) => void
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl, request } = this;
		contentEl.createEl('h2', { text: t('approve.heading', { note: request.noteName }) });
		const facts = contentEl.createEl('ul');
		for (const text of request.facts) facts.createEl('li', { text });
		for (const text of request.warnings) contentEl.createEl('p', { cls: 'studio-warning', text });

		const { before, after } = request;
		contentEl.createEl('h4', { text: t(before === undefined ? 'approve.content' : 'approve.changes') });
		if (before === undefined) contentEl.createEl('pre', { cls: 'studio-diff studio-approval-text', text: after });
		else if (before === after) contentEl.createEl('p', { cls: 'studio-hint', text: t('approve.sameText') });
		else renderDiff(contentEl, before, after);

		new Setting(contentEl).setName(t('approve.by')).addText((text) =>
			text.setValue(request.by).onChange((value) => {
				request.by = value;
			})
		);
		new Setting(contentEl)
			.setName(t('approve.reason'))
			.setDesc(t(request.isException ? 'approve.exceptionDesc' : 'approve.reasonDesc'))
			.addText((text) =>
				text.onChange((value) => {
					this.reason = value;
				})
			);
		const problem = contentEl.createEl('p', { cls: 'studio-form-problem' });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t(request.isException ? 'approve.asException' : 'approve.confirm'))
					.setCta()
					.onClick(() => {
						const [by, reason] = [request.by.trim(), this.reason.trim()];
						if (!by || !reason) {
							problem.setText(t('approve.missing'));
							return;
						}
						this.close();
						this.onSubmit(by, reason);
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
