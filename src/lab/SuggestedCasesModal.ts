import { Modal, Notice, Setting } from 'obsidian';
import type { App, ButtonComponent } from 'obsidian';
import { errorText, t } from '../i18n';

/** The suggested cases as text the user can change. Nothing is saved while something is wrong with them. */
export class SuggestedCasesModal extends Modal {
	private problemsEl!: HTMLElement;
	private saveButton?: ButtonComponent;

	constructor(
		app: App,
		private text: string,
		private findProblems: (text: string) => string[],
		private save: (text: string) => Promise<void>
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('cases.heading') });
		contentEl.createEl('p', { text: t('cases.explain') });
		const input = contentEl.createEl('textarea', { cls: 'studio-cases', attr: { 'aria-label': t('cases.heading'), rows: '18' } });
		input.value = this.text;
		input.addEventListener('input', () => {
			this.text = input.value;
			this.check();
		});
		this.problemsEl = contentEl.createEl('ul');
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) => {
				this.saveButton = btn;
				btn
					.setButtonText(t('ui.save'))
					.setCta()
					.onClick(() => this.submit());
			});
		this.check();
	}

	private check(): boolean {
		const problems = this.findProblems(this.text);
		this.problemsEl.empty();
		for (const problem of problems) this.problemsEl.createEl('li', { cls: 'studio-issue is-error', text: problem });
		this.saveButton?.setDisabled(problems.length > 0);
		return problems.length === 0;
	}

	private async submit(): Promise<void> {
		if (!this.check()) return;
		this.saveButton?.setDisabled(true);
		try {
			await this.save(this.text.trim());
			this.close();
		} catch (error) {
			// Still open: the answer was paid for.
			new Notice(t('action.failed', { error: errorText(error) }));
			this.saveButton?.setDisabled(false);
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
