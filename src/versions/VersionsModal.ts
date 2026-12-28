import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, t } from '../i18n';
import { renderDiff } from '../views/renderDiff';
import { describeState } from './snapshots';
import type { NoteState, Snapshot } from './snapshots';
import { markDestructive } from '../views/destructive';

const CURRENT = 'current';

export interface VersionsModalActions {
	open: (snapshot: Snapshot) => void;
	restore: (snapshot: Snapshot) => Promise<void>;
}

/** Compares any two versions of a note and puts an older one back. */
export class VersionsModal extends Modal {
	private from: string;
	private to = CURRENT;
	private diffEl!: HTMLElement;

	constructor(
		app: App,
		private title: string,
		private current: NoteState,
		private snapshots: Snapshot[],
		private actions: VersionsModalActions
	) {
		super(app);
		this.from = String(snapshots[0]?.number ?? CURRENT);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('version.heading', { title: this.title }) });
		this.addPicker(t('version.from'), this.from, (value) => (this.from = value));
		this.addPicker(t('version.to'), this.to, (value) => (this.to = value));
		this.diffEl = contentEl.createDiv();
		new Setting(contentEl)
			.setDesc(t('version.restoreHint'))
			.addButton((btn) =>
				btn.setButtonText(t('version.open')).onClick(() => {
					const snapshot = this.selected();
					if (!snapshot) return;
					this.close();
					this.actions.open(snapshot);
				})
			)
			.addButton((btn) =>
				markDestructive(btn)
					.setButtonText(t('version.restore'))
					.onClick(async () => {
						const snapshot = this.selected();
						if (!snapshot) return;
						this.close();
						try {
							await this.actions.restore(snapshot);
						} catch (error) {
							new Notice(t('version.failed', { error: errorText(error) }));
						}
					})
			);
		this.renderDiff();
	}

	private addPicker(name: string, value: string, onPick: (value: string) => void): void {
		new Setting(this.contentEl).setName(name).addDropdown((dropdown) => {
			dropdown.addOption(CURRENT, t('version.currentNote'));
			for (const { number, savedAt, reason } of this.snapshots) {
				dropdown.addOption(String(number), [`v${number}`, savedAt, reason].filter(Boolean).join(' — '));
			}
			dropdown.setValue(value).onChange((picked) => {
				onPick(picked);
				this.renderDiff();
			});
		});
	}

	/** The version in the first picker; a notice when it is the note itself. */
	private selected(): Snapshot | undefined {
		const snapshot = this.snapshots.find(({ number }) => String(number) === this.from);
		if (!snapshot) new Notice(t('version.pickOne'));
		return snapshot;
	}

	private stateOf(value: string): NoteState {
		return this.snapshots.find(({ number }) => String(number) === value) ?? this.current;
	}

	private renderDiff(): void {
		this.diffEl.empty();
		const before = describeState(this.stateOf(this.from));
		const after = describeState(this.stateOf(this.to));
		if (before === after) this.diffEl.createEl('p', { text: t('version.same') });
		else renderDiff(this.diffEl, before, after);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
