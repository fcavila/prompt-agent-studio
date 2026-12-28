import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';

export interface Choice {
	label: string;
	/** The one most people want. */
	main?: boolean;
	run: () => void;
}

/** A question with named answers. Closing it any other way does nothing. */
export class ChoiceModal extends Modal {
	constructor(
		app: App,
		private question: { heading: string; body: string },
		private choices: Choice[]
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, question, choices } = this;
		contentEl.createEl('h2', { text: question.heading });
		contentEl.createEl('p', { text: question.body });
		const row = new Setting(contentEl).addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()));
		for (const { label, main, run } of choices) {
			row.addButton((btn) => {
				btn.setButtonText(label).onClick(() => {
					this.close();
					run();
				});
				if (main) btn.setCta();
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
