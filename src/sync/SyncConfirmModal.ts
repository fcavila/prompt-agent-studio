/**
 * Yes/no dialog for every step that could lose or leak something: overwriting
 * a file that changed outside the plugin, removing the file a renamed note
 * left behind, and writing what looks like a key. It only answers a boolean.
 */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { renderDiff } from '../views/renderDiff';

export type SyncConfirmKind = 'overwrite' | 'remove' | 'secret';

export interface SyncConfirmDetails {
	change?: { current: string; next: string };
	/** The start of the credential found. */
	sample?: string;
}

export class SyncConfirmModal extends Modal {
	private submitted = false;

	constructor(
		app: App,
		private targetPath: string,
		private onSubmit: (confirmed: boolean) => void,
		private kind: SyncConfirmKind = 'overwrite',
		private details: SyncConfirmDetails = {}
	) {
		super(app);
		if (details.change) this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl, kind, details } = this;
		contentEl.createEl('h2', { text: t(`sync.${kind}Heading`) });
		contentEl.createEl('p', {
			text: t(`sync.${kind}Body`, { path: this.targetPath, sample: details.sample ?? '' }),
		});
		if (details.change) renderDiff(contentEl, details.change.current, details.change.next);

		// The risky action is never the first thing under the cursor.
		new Setting(contentEl)
			.addButton((btn) =>
				btn.setButtonText(t(kind === 'remove' ? 'sync.keep' : 'ui.cancel')).onClick(() => {
					this.close();
				})
			)
			.addButton((btn) =>
				btn
					.setButtonText(t(`sync.${kind}`))
					.setWarning()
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
