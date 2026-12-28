/** The form behind the "Configure governance" button. Nothing changes until it is saved. */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import type { GovernanceSettings } from './settings';

export interface GovernanceForm {
	settings: GovernanceSettings;
	approver: string;
}

export class GovernanceModal extends Modal {
	constructor(
		app: App,
		private form: GovernanceForm,
		private onSubmit: (form: GovernanceForm) => void
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		const { settings } = this.form;
		contentEl.createEl('h2', { text: t('gov.heading') });
		contentEl.createEl('p', { cls: 'studio-hint', text: t('gov.explain') });

		new Setting(contentEl)
			.setName(t('gov.enabled'))
			.setDesc(t('gov.enabledDesc'))
			.addToggle((toggle) =>
				toggle.setValue(settings.enabled).onChange((on) => {
					settings.enabled = on;
				})
			);
		new Setting(contentEl)
			.setName(t('gov.approver'))
			.setDesc(t('gov.approverDesc'))
			.addText((text) =>
				text.setValue(this.form.approver).onChange((name) => {
					this.form.approver = name;
				})
			);

		const problem = contentEl.createEl('p', { cls: 'studio-form-problem' });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('ui.save'))
					.setCta()
					.onClick(() => {
						const approver = this.form.approver.trim();
						if (settings.enabled && !approver) {
							problem.setText(t('gov.approverMissing'));
							return;
						}
						this.close();
						this.onSubmit({ settings, approver });
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
