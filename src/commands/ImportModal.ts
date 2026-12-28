import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { shorten } from '../targets/importItems';
import type { ImportCandidate, ImportScan } from '../targets/importItems';
import { getTarget } from '../targets/registry';

/** Lists the files found and imports the ones the user leaves on. A file with a risk starts off. */
export class ImportModal extends Modal {
	private chosen: Set<ImportCandidate>;

	constructor(
		app: App,
		private scan: ImportScan,
		private onImport: (chosen: ImportCandidate[]) => void
	) {
		super(app);
		this.chosen = new Set(scan.candidates.filter((candidate) => candidate.risks.length === 0));
	}

	onOpen(): void {
		const { contentEl, scan } = this;
		contentEl.createEl('h2', { text: t('cmd.import') });
		contentEl.createEl('p', { text: t(scan.candidates.length > 0 ? 'import.explain' : 'import.nothing') });
		if (scan.candidates.length > 0) contentEl.createEl('p', { cls: 'studio-hint', text: t('import.notGuaranteed') });
		for (const candidate of scan.candidates) {
			const lines = [candidate.path];
			if (candidate.risks.length > 0) lines.push(t('import.risks', { risks: candidate.risks.join('; ') }));
			if (candidate.parsed.unmanaged.length > 0) {
				lines.push(t('import.unmanaged', { keys: candidate.parsed.unmanaged.join(', ') }));
			}
			if (candidate.hosts.length > 0) lines.push(t('import.hosts', { hosts: shorten(candidate.hosts) }));
			new Setting(contentEl)
				.setName(`${candidate.baseName} (${getTarget(candidate.targetId).label})`)
				.setDesc(lines.join(' — '))
				.addToggle((toggle) =>
					toggle.setValue(this.chosen.has(candidate)).onChange((on) => {
						if (on) this.chosen.add(candidate);
						else this.chosen.delete(candidate);
					})
				);
			const details = contentEl.createEl('details', { cls: 'studio-preview-details' });
			details.createEl('summary', { text: t('import.show') });
			details.addEventListener(
				'toggle',
				() => details.createEl('pre', { cls: 'studio-file-text', text: candidate.content }),
				{ once: true }
			);
		}
		if (scan.skipped.length > 0) {
			contentEl.createEl('p', { cls: 'studio-hint', text: t('import.skipped') });
			const list = contentEl.createEl('ul');
			for (const reason of scan.skipped) list.createEl('li', { text: reason });
		}
		if (scan.candidates.length === 0) return;
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('import.confirm'))
					.setCta()
					.onClick(() => {
						this.close();
						this.onImport(scan.candidates.filter((candidate) => this.chosen.has(candidate)));
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
