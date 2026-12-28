import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { renderDiff } from '../views/renderDiff';

/** Shows what the model changed. The note only changes when the user accepts. */
export class ImproveModal extends Modal {
	constructor(
		app: App,
		private change: { title: string; before: string; after: string; warnings: string[] },
		private accept: () => void
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl, change } = this;
		contentEl.createEl('h2', { text: t('improve.heading', { title: change.title }) });
		contentEl.createEl('p', { text: t('improve.explain') });
		for (const text of change.warnings) contentEl.createEl('p', { cls: 'studio-warning', text });
		renderDiff(contentEl, change.before, change.after);
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('improve.apply'))
					.setCta()
					.onClick(() => {
						this.close();
						this.accept();
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
