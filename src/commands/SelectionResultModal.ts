import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { renderDiff } from '../views/renderDiff';
import type { TextSelection } from './runOnSelection';

export interface SelectionResult {
	title: string;
	model: string;
	selection: TextSelection;
	answer: string;
	truncated: boolean;
}

/** The answer first; replacing the selection shows the difference before it happens. */
export class SelectionResultModal extends Modal {
	constructor(
		app: App,
		private result: SelectionResult
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		this.renderAnswer();
	}

	private renderHeading(): void {
		const { contentEl, result } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: result.title });
		contentEl.createEl('p', { cls: 'studio-hint', text: result.model });
		if (result.truncated) contentEl.createEl('p', { cls: 'studio-warning', text: t('run.truncated') });
	}

	private renderAnswer(): void {
		const { contentEl, result } = this;
		this.renderHeading();
		contentEl.createDiv({ cls: 'studio-answer', text: result.answer });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('vars.Copy')).onClick(() => this.copy()))
			.addButton((btn) => btn.setButtonText(t('selection.below')).onClick(() => this.write('below')))
			.addButton((btn) =>
				btn
					.setButtonText(t('selection.replace'))
					.setCta()
					.onClick(() => this.renderReplace())
			);
	}

	private renderReplace(): void {
		const { contentEl, result } = this;
		this.renderHeading();
		renderDiff(contentEl, result.selection.text, result.answer);
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.back')).onClick(() => this.renderAnswer()))
			.addButton((btn) =>
				btn
					.setButtonText(t('selection.confirm'))
					.setCta()
					.onClick(() => this.write('replace'))
			);
	}

	private write(where: 'replace' | 'below'): void {
		if (this.result.selection.write(this.result.answer, where)) {
			this.close();
			return;
		}
		// Still open, so the answer can be copied.
		new Notice(t('selection.changed'), 0);
		this.renderAnswer();
	}

	private async copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(this.result.answer);
			new Notice(t('selection.copied'));
		} catch {
			new Notice(t('copy.failed'));
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
