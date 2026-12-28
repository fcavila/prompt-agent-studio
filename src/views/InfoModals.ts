/** Read-only dialogs opened from the Studio panel. */

import { Modal } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import type { DestinationStatus } from '../library/library';
import type { QualityIssue } from '../quality/checkNote';
import { renderDiff } from './renderDiff';

export class ChangeModal extends Modal {
	constructor(
		app: App,
		private status: DestinationStatus
	) {
		super(app);
		this.modalEl.addClass('studio-wide-modal');
	}

	onOpen(): void {
		const { contentEl, status } = this;
		contentEl.createEl('h2', { text: `${status.label}: ${t(`state.${status.state}`)}` });
		contentEl.createEl('p', { text: status.detail });
		if (status.change) renderDiff(contentEl, status.change.current, status.change.next);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class IssuesModal extends Modal {
	constructor(
		app: App,
		private title: string,
		private issues: QualityIssue[]
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, issues } = this;
		contentEl.createEl('h2', { text: t('quality.heading', { title: this.title }) });
		if (issues.length === 0) contentEl.createEl('p', { text: t('quality.clean') });
		const list = contentEl.createEl('ul');
		for (const level of ['error', 'warning'] as const) {
			for (const issue of issues.filter((candidate) => candidate.level === level)) {
				list.createEl('li', { cls: `studio-issue is-${level}`, text: `${t(`quality.${level}`)}: ${issue.message}` });
			}
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
