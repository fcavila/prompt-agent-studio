/** Name and address of a server the user adds or edits. */

import { Modal, Setting } from 'obsidian';
import type { App, TextComponent } from 'obsidian';
import { t } from '../i18n';
import { isUsableBaseUrl } from '../providers/compatible';
import { PRESETS } from '../providers/profiles';
import type { ProviderProfile } from '../providers/profiles';

export interface ProviderForm {
	/** Id of the preset chosen, when there was one. */
	preset?: string;
	name: string;
	baseUrl: string;
}

export class ProviderFormModal extends Modal {
	private form: ProviderForm;

	constructor(
		app: App,
		private current: ProviderProfile | undefined,
		private onSubmit: (form: ProviderForm) => void
	) {
		super(app);
		this.form = { name: current?.name ?? '', baseUrl: current?.baseUrl ?? '' };
	}

	onOpen(): void {
		const { contentEl, form, current } = this;
		contentEl.createEl('h2', { text: t(current ? 'provider.edit' : 'provider.add') });
		let name: TextComponent | undefined;
		let address: TextComponent | undefined;

		if (!current) {
			new Setting(contentEl)
				.setName(t('provider.service'))
				.setDesc(t('provider.serviceDesc'))
				.addDropdown((dropdown) => {
					dropdown.addOption('', t('provider.other'));
					for (const preset of PRESETS) dropdown.addOption(preset.id, preset.name);
					dropdown.onChange((id) => {
						const preset = PRESETS.find((candidate) => candidate.id === id);
						form.preset = preset?.id;
						form.name = preset?.name ?? '';
						form.baseUrl = preset?.baseUrl ?? '';
						name?.setValue(form.name);
						address?.setValue(form.baseUrl);
					});
				});
		}
		new Setting(contentEl).setName(t('provider.name')).addText((text) => {
			name = text.setValue(form.name).onChange((value) => {
				form.name = value;
			});
		});
		new Setting(contentEl)
			.setName(t('provider.address'))
			.setDesc(t('provider.addressDesc'))
			.addText((text) => {
				address = text
					.setPlaceholder('https://example.com/v1')
					.setValue(form.baseUrl)
					.onChange((value) => {
						form.baseUrl = value;
					});
			});

		const problem = contentEl.createEl('p', { cls: 'studio-form-problem' });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('ui.save'))
					.setCta()
					.onClick(() => {
						const typed = { ...form, name: form.name.trim(), baseUrl: form.baseUrl.trim() };
						if (!typed.name) {
							problem.setText(t('provider.nameMissing'));
						} else if (!isUsableBaseUrl(typed.baseUrl)) {
							problem.setText(t('provider.addressInvalid'));
						} else {
							this.close();
							this.onSubmit(typed);
						}
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
