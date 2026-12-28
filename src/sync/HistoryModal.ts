/** The files the plugin changed outside the vault, newest first, each with a way back. */

import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, t } from '../i18n';
import type { PluginSettings } from '../settings/settingsSchema';
import { askChoice } from '../views/ChoiceModal';
import { COPIES_PER_FILE } from './fileHistory';
import type { FileCopy, FileHistory } from './fileHistory';
import { SyncConfirmModal } from './SyncConfirmModal';
import { previewUndo, undo } from './undo';

export class HistoryModal extends Modal {
	constructor(
		app: App,
		private history: FileHistory,
		private settings: PluginSettings,
		private onChanged: () => Promise<void>
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		void this.render();
	}

	private async render(): Promise<void> {
		const { contentEl } = this;
		let copies: FileCopy[] = [];
		let problem = '';
		try {
			copies = await this.history.list();
		} catch (error) {
			problem = t('undo.unavailable', { error: errorText(error) });
		}
		contentEl.empty();
		contentEl.createEl('h2', { text: t('cmd.undoSync') });
		contentEl.createEl('p', { text: problem || t(copies.length > 0 ? 'undo.explain' : 'undo.empty', { count: COPIES_PER_FILE }) });
		for (const copy of copies) {
			const what = copy.before === null ? 'undo.created' : copy.afterHash === null ? 'undo.removed' : 'undo.changed';
			const when = window.moment(copy.at).format('YYYY-MM-DD HH:mm');
			new Setting(contentEl)
				.setName(`${when} · ${copy.note} · ${t(what)}`)
				.setDesc(copy.path)
				.addButton((btn) => btn.setButtonText(t('undo.button')).onClick(() => this.ask(copy)));
		}
		if (copies.length === 0) return;
		new Setting(contentEl).setDesc(t('undo.clearDesc')).addButton((btn) =>
			btn.setButtonText(t('undo.clear')).onClick(async () => {
				const question = { heading: t('undo.clear'), body: t('undo.clearDesc') };
				const yes = await askChoice(this.app, question, [{ id: 'clear', label: t('undo.clear') }]);
				if (yes) await this.guard(() => this.history.clear());
			})
		);
	}

	/** Always shows the difference first: another sync, or the user, may have changed the file since. */
	private ask(copy: FileCopy): void {
		void this.guard(() => {
			const preview = previewUndo(copy);
			const { action, now, changedSince } = preview;
			if (action === 'nothing' || action === 'edited') {
				new Notice(t(`undo.${action}`, { path: copy.path }));
				return;
			}
			const change = { current: now ?? '', next: copy.before ?? '' };
			const confirmed = async () => {
				if (!(await undo(this.history, this.settings, copy, preview))) {
					new Notice(t('undo.moved', { path: copy.path }));
					return;
				}
				new Notice(t('undo.done', { path: copy.path }));
				await this.onChanged();
			};
			new SyncConfirmModal(
				this.app,
				copy.path,
				(yes) => {
					if (yes) void this.guard(confirmed);
				},
				action,
				{ change, changedSince }
			).open();
		});
	}

	private async guard(action: () => void | Promise<void>): Promise<void> {
		try {
			await action();
		} catch (error) {
			new Notice(t('sync.failed', { error: errorText(error) }));
		}
		await this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
