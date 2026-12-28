/** Yes/no dialog before an undo replaces or deletes a file. It only answers a boolean. */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { renderDiff } from '../views/renderDiff';
import { markDestructive } from '../views/destructive';

export type SyncConfirmKind = 'restore' | 'delete';

export interface SyncConfirmDetails {
	change?: { current: string; next: string };
	/** The file is no longer as the sync left it. */
	changedSince?: boolean;
}

export class SyncConfirmModal extends Modal {
	private submitted = false;

	constructor(
		app: App,
		private targetPath: string,
		private onSubmit: (confirmed: boolean) => void,
		private kind: SyncConfirmKind = 'restore',
		private details: SyncConfirmDetails = {}
	) {
		super(app);
		if (details.change) this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl, kind, details } = this;
		contentEl.createEl('h2', { text: t(`undo.${kind}Heading`) });
		contentEl.createEl('p', { text: t(`undo.${kind}Body`, { path: this.targetPath }) });
		if (details.changedSince) contentEl.createEl('p', { cls: 'studio-warning', text: t('undo.changedSince') });
		if (details.change) renderDiff(contentEl, details.change.current, details.change.next);

		// The risky action is never the first thing under the cursor.
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				markDestructive(btn)
					.setButtonText(t(`undo.${kind}`))
					.onClick(() => {
						this.submitted = true;
						this.close();
						this.onSubmit(true);
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
		// Esc, the X, clicking outside and the first button all mean "no".
		if (!this.submitted) this.onSubmit(false);
	}
}
