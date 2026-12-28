import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';

export interface Question {
	heading: string;
	body: string;
	/** Shown as a list under the body. */
	details?: string[];
}

export interface Choice {
	label: string;
	/** The one most people want. */
	main?: boolean;
	run: () => void;
}

/** A question with named answers. Closing it any other way runs only `onDismiss`. */
export class ChoiceModal extends Modal {
	private answered = false;

	constructor(
		app: App,
		private question: Question,
		private choices: Choice[],
		private onDismiss?: () => void
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, question, choices } = this;
		contentEl.createEl('h2', { text: question.heading });
		contentEl.createEl('p', { text: question.body });
		if (question.details) {
			const list = contentEl.createEl('ul');
			for (const text of question.details) list.createEl('li', { text });
		}
		const row = new Setting(contentEl).addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()));
		for (const { label, main, run } of choices) {
			row.addButton((btn) => {
				btn.setButtonText(label).onClick(() => {
					this.answered = true;
					this.close();
					run();
				});
				if (main) btn.setCta();
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.answered) this.onDismiss?.();
	}
}

/** Resolves with the id of the answer, or `undefined` when the user cancels. */
export function askChoice<Id extends string>(
	app: App,
	question: Question,
	answers: Array<{ id: Id; label: string; main?: boolean }>
): Promise<Id | undefined> {
	return new Promise((resolve) => {
		const choices = answers.map(({ id, ...answer }) => ({ ...answer, run: () => resolve(id) }));
		new ChoiceModal(app, question, choices, () => resolve(undefined)).open();
	});
}
