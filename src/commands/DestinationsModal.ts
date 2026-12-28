import { Modal, Notice, Setting } from 'obsidian';
import type { App, TextComponent } from 'obsidian';
import { errorText, t } from '../i18n';
import type { PluginSettings } from '../settings/settingsSchema';
import * as externalFiles from '../sync/claudeCodeSync';
import { targetsFor } from '../targets/registry';
import { folderOf } from '../targets/targetState';
import type { NoteKind, TargetId } from '../targets/types';

/** Chooses which tools a note is written for. */
export class DestinationsModal extends Modal {
	private chosen: Set<TargetId>;

	constructor(
		app: App,
		private kind: NoteKind,
		current: TargetId[],
		private settings: PluginSettings,
		private onSave: (chosen: TargetId[]) => Promise<void>
	) {
		super(app);
		this.chosen = new Set(current);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('cmd.destinations') });
		const targets = targetsFor(this.kind);
		for (const { id, label } of targets) {
			new Setting(contentEl)
				.setName(label)
				.setDesc(folderOf(this.settings, id) || t('destinations.noFolder'))
				.addToggle((toggle) =>
					toggle.setValue(this.chosen.has(id)).onChange((on) => {
						if (on) this.chosen.add(id);
						else this.chosen.delete(id);
					})
				);
		}
		contentEl.createEl('p', { cls: 'studio-hint', text: t('destinations.hint') });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('ui.save'))
					.setCta()
					.onClick(async () => {
						this.close();
						try {
							await this.onSave(targets.map(({ id }) => id).filter((id) => this.chosen.has(id)));
						} catch (error) {
							new Notice(t('destinations.saveFailed', { error: errorText(error) }));
						}
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** Chooses the files an instructions note writes its block into. Saved on this device only. */
export class InstructionFilesModal extends Modal {
	constructor(
		app: App,
		private paths: string[],
		private onSave: (paths: string[]) => Promise<void>
	) {
		super(app);
		this.paths = [...paths];
	}

	onOpen(): void {
		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: t('instructions.heading') });
		contentEl.createEl('p', { text: t('instructions.explain') });
		for (const path of this.paths) {
			new Setting(contentEl).setName(path).addExtraButton((btn) =>
				btn
					.setIcon('trash')
					.setTooltip(t('instructions.unlink'))
					.onClick(async () => {
						await this.save(this.paths.filter((other) => other !== path));
					})
			);
		}
		let input: TextComponent | undefined;
		new Setting(contentEl)
			.setName(t('instructions.add'))
			.addText((text) => {
				input = text;
				text.setPlaceholder('C:/projects/app/AGENTS.md');
			})
			.addButton((btn) =>
				btn
					.setButtonText(t('ui.add'))
					.setCta()
					.onClick(async () => {
						await this.add(input?.getValue().trim() ?? '');
					})
			);
	}

	private async add(path: string): Promise<void> {
		if (!path) return;
		const check = externalFiles.checkInstructionPath(path);
		if (!check.ok) {
			new Notice(t(`instructions.${check.reason}`, { path }));
			return;
		}
		if (this.paths.some((other) => externalFiles.isSamePath(other, check.path))) return;
		await this.save([...this.paths, check.path]);
	}

	private async save(paths: string[]): Promise<void> {
		await this.onSave(paths);
		this.paths = paths;
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
