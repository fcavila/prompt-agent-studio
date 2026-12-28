/** The form behind the "Configure governance" button. Nothing changes until it is saved. */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import type { ProviderProfile } from '../providers/profiles';
import { RULE_MODES } from './dataRules';
import type { RuleMode } from './dataRules';
import { DATA_TYPES, RISKS } from './record';
import type { DataType } from './record';
import { LOCK_LEVELS, MAX_VALIDITY_DAYS, isValidity } from './settings';
import type { GovernanceSettings, LockLevel } from './settings';

export interface GovernanceForm {
	settings: GovernanceSettings;
	approver: string;
}

export class GovernanceModal extends Modal {
	constructor(
		app: App,
		private form: GovernanceForm,
		private profiles: ProviderProfile[],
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

		new Setting(contentEl).setName(t('gov.validity')).setDesc(t('gov.validityDesc')).setHeading();
		for (const risk of RISKS) {
			new Setting(contentEl).setName(t(`rec.risk.${risk}`)).addText((text) => {
				text.inputEl.type = 'number';
				text.setValue(String(settings.validityDays[risk])).onChange((value) => {
					settings.validityDays[risk] = Number(value);
				});
			});
		}

		new Setting(contentEl).setName(t('gov.lock')).setDesc(t('gov.lockDesc')).setHeading();
		for (const risk of RISKS) {
			new Setting(contentEl).setName(t(`rec.risk.${risk}`)).addDropdown((dropdown) => {
				for (const level of LOCK_LEVELS) dropdown.addOption(level, t(`gov.lock.${level}`));
				dropdown.setValue(settings.lock[risk]).onChange((level) => {
					settings.lock[risk] = level as LockLevel;
				});
			});
		}

		new Setting(contentEl).setName(t('gov.dataRules')).setDesc(t('gov.dataRulesDesc')).setHeading();
		new Setting(contentEl).setName(t('gov.dataRulesOn')).addToggle((toggle) =>
			toggle.setValue(settings.dataRulesOn).onChange((on) => {
				settings.dataRulesOn = on;
			})
		);
		for (const type of DATA_TYPES) this.renderRule(type);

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
						if (!RISKS.every((risk) => isValidity(settings.validityDays[risk]))) {
							problem.setText(t('gov.validityWrong', { max: MAX_VALIDITY_DAYS }));
							return;
						}
						this.close();
						this.onSubmit({ settings, approver });
					})
			);
	}

	private renderRule(type: DataType): void {
		const rule = this.form.settings.dataRules[type];
		new Setting(this.contentEl).setName(t(`rec.data.${type}`)).addDropdown((dropdown) => {
			for (const mode of RULE_MODES) dropdown.addOption(mode, t(`gov.rule.${mode}`));
			dropdown.setValue(rule.mode).onChange((mode) => {
				rule.mode = mode as RuleMode;
				list.toggle(mode === 'chosen');
			});
		});
		const list = this.contentEl.createDiv({ cls: 'studio-rule-providers' });
		list.toggle(rule.mode === 'chosen');
		for (const { id, name } of this.profiles) {
			let models = rule.allowed[id] ?? [];
			new Setting(list)
				.setName(name)
				.addText((text) =>
					text
						.setPlaceholder(t('gov.ruleModels'))
						.setValue(models.join(', '))
						.onChange((value) => {
							models = value.split(',').map((model) => model.trim()).filter(Boolean);
							if (Object.keys(rule.allowed).includes(id)) rule.allowed[id] = models;
						})
				)
				.addToggle((toggle) =>
					toggle.setValue(Object.keys(rule.allowed).includes(id)).onChange((on) => {
						if (on) rule.allowed[id] = models;
						else delete rule.allowed[id];
					})
				);
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
