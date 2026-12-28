import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';

export interface ItemFormOptions {
	heading: string;
	confirm?: string;
	/** Leave out a field by not naming it. */
	title?: { value?: string };
	description?: { hint: string; name?: string };
}

/** Title and/or description form used by the simple "create" commands. */
export class ItemFormModal extends Modal {
	private title: string;
	private description = '';

	constructor(
		app: App,
		private options: ItemFormOptions,
		private onSubmit: (values: { title: string; description: string }) => void
	) {
		super(app);
		this.title = options.title?.value ?? '';
	}

	onOpen(): void {
		const { contentEl, options } = this;
		contentEl.createEl('h2', { text: options.heading });
		if (options.title) {
			new Setting(contentEl).setName(t('ui.title')).addText((text) =>
				text.setValue(this.title).onChange((value) => {
					this.title = value;
				})
			);
		}
		if (options.description) {
			new Setting(contentEl)
				.setName(options.description.name ?? t('create.description'))
				.setDesc(options.description.hint)
				.addTextArea((text) =>
					text.onChange((value) => {
						this.description = value;
					})
				);
		}
		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText(options.confirm ?? t('ui.create'))
				.setCta()
				.onClick(() => {
					this.close();
					this.onSubmit({ title: this.title, description: this.description.trim() });
				})
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
