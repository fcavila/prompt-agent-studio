/**
 * Provider + model picker. Reports exactly once: the choice, or `undefined`
 * when dismissed by any route (Esc, the X, clicking outside, Cancel).
 * Opens at once with the built-in list and swaps in `loadModels`' result when
 * it arrives.
 */

import { Modal, Notice, Setting } from 'obsidian';
import type { App, DropdownComponent, TextComponent } from 'obsidian';
import { t } from '../i18n';
import { PROVIDER_MODELS } from '../providers/models';
import type { ProviderModel } from '../providers/models';
import type { ProviderModelChoice } from '../runs/modelChoice';
import type { ProviderId, ProviderProfile } from '../providers/profiles';

/** Above this many models the list gets a filter: services such as OpenRouter offer hundreds. */
const FILTER_FROM = 20;

export interface ProviderModelModalOptions {
	profiles: ProviderProfile[];
	initial?: ProviderModelChoice;
	loadModels?: (profile: ProviderProfile) => Promise<ProviderModel[]>;
}

export class ProviderModelModal extends Modal {
	private submitted = false;
	private provider: ProviderId;
	private model: string;
	/** True once the model was chosen on purpose, so refreshing the list must not change it. */
	private pinned: boolean;
	private customModel = '';
	private modelDropdown?: DropdownComponent;
	private models: ProviderModel[] = [];
	private filter = '';
	private filterSetting?: Setting;
	private filterText?: TextComponent;

	constructor(
		app: App,
		private onSubmit: (choice: ProviderModelChoice | undefined) => void,
		private options: ProviderModelModalOptions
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
			for (const { id, name } of this.options.profiles) {
				dropdown.addOption(id, name);
			}
			dropdown.setValue(this.provider);
			dropdown.onChange((value) => {
				this.provider = value;
				this.model = '';
				this.pinned = false;
				this.filter = '';
				this.filterText?.setValue('');
				this.refreshModels();
			});
		});

		this.filterSetting = new Setting(contentEl).setName(t('model.filter')).addText((text) => {
			this.filterText = text;
			text.onChange((value) => {
				this.filter = value.trim().toLowerCase();
				this.pinned = false;
				this.showModels();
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
		const profile = this.options.profiles.find(({ id }) => id === this.provider);
		if (!profile) return;
		this.models = PROVIDER_MODELS[profile.format];
		this.showModels();
		void this.options.loadModels?.(profile).then((models) => {
			if (this.provider !== profile.id) return;
			this.models = models;
			this.showModels();
		});
	}

	private showModels(): void {
		if (!this.modelDropdown) return;
		this.filterSetting?.settingEl.toggle(this.models.length > FILTER_FROM);
		const words = this.filter.split(/\s+/);
		const models = this.models.filter(({ id, label }) => {
			const text = `${id} ${label}`.toLowerCase();
			return words.every((word) => text.includes(word));
		});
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
