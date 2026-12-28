/**
 * Provider + model picker. Reports exactly once: the choice, or `undefined`
 * when dismissed by any route (Esc, the X, clicking outside, Cancel).
 * Opens at once with the built-in list and swaps in `loadModels`' result when
 * it arrives.
 */

import { Modal, Notice, Setting } from 'obsidian';
import type { App, DropdownComponent } from 'obsidian';
import { t } from '../i18n';
import { PROVIDER_MODELS } from '../providers/models';
import type { ProviderModel } from '../providers/models';
import type { ProviderModelChoice } from '../runs/modelChoice';
import { PROVIDER_IDS, PROVIDER_LABELS } from '../settings/settingsSchema';
import type { ProviderId } from '../settings/settingsSchema';

export interface ProviderModelModalOptions {
	initial?: ProviderModelChoice;
	loadModels?: (provider: ProviderId) => Promise<ProviderModel[]>;
}

export class ProviderModelModal extends Modal {
	private submitted = false;
	private provider: ProviderId;
	private model: string;
	/** True once the model was chosen on purpose, so refreshing the list must not change it. */
	private pinned: boolean;
	private customModel = '';
	private modelDropdown?: DropdownComponent;

	constructor(
		app: App,
		private onSubmit: (choice: ProviderModelChoice | undefined) => void,
		private options: ProviderModelModalOptions = {}
	) {
		super(app);
		this.provider = options.initial?.provider ?? 'openai';
		this.model = options.initial?.model ?? '';
		this.pinned = options.initial !== undefined;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('model.heading') });

		new Setting(contentEl).setName(t('model.provider')).addDropdown((dropdown) => {
			for (const id of PROVIDER_IDS) {
				dropdown.addOption(id, PROVIDER_LABELS[id]);
			}
			dropdown.setValue(this.provider);
			dropdown.onChange((value) => {
				this.provider = value as ProviderId;
				this.model = '';
				this.pinned = false;
				this.refreshModels();
			});
		});

		new Setting(contentEl).setName(t('model.model')).addDropdown((dropdown) => {
			this.modelDropdown = dropdown;
			dropdown.onChange((value) => {
				this.model = value;
				this.pinned = true;
			});
			this.refreshModels();
		});

		new Setting(contentEl)
			.setName(t('model.custom'))
			.setDesc(t('model.customDesc'))
			.addText((text) =>
				text.onChange((value) => {
					this.customModel = value.trim();
				})
			);

		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('model.confirm'))
					.setCta()
					.onClick(() => {
						if (!this.customModel && !this.model) {
							new Notice(t('model.empty'));
							return;
						}
						this.submitted = true;
						this.close();
						this.onSubmit({ provider: this.provider, model: this.customModel || this.model });
					})
			);
	}

	private refreshModels(): void {
		const provider = this.provider;
		this.showModels(PROVIDER_MODELS[provider]);
		void this.options.loadModels?.(provider).then((models) => {
			if (this.provider === provider) this.showModels(models);
		});
	}

	private showModels(models: ProviderModel[]): void {
		if (!this.modelDropdown) return;
		const listed = models.some((m) => m.id === this.model);
		const options = listed || !this.pinned ? models : [{ id: this.model, label: this.model }, ...models];
		if (!listed && !this.pinned) this.model = models[0]?.id ?? '';

		this.modelDropdown.selectEl.empty();
		for (const m of options) {
			this.modelDropdown.addOption(m.id, m.label);
		}
		this.modelDropdown.setValue(this.model);
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.submitted) this.onSubmit(undefined);
	}
}
