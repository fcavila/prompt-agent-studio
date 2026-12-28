/**
 * Variable-fill form (D-10..D-21, `05-UI-SPEC.md`) — the single shared
 * surface behind both entry points this phase and Plan 05-02 add: the new
 * Copy entry point (`confirmLabel: 'Copy'`, this plan) and the Run entry
 * point (`confirmLabel: 'Continue'`, Plan 05-02). Shape copied from
 * `ProviderModelModal` (constructor + injected `onSubmit` callback), with
 * one addition that has no prior analog in this codebase: a `submitted`
 * flag checked in `onClose()` so cancellation is detected uniformly across
 * every dismissal path — Esc, the close (X) icon, clicking outside, and the
 * explicit Cancel button — through one hook instead of four separate
 * handlers (D-17; this is the documented origin of the
 * `obsidian-modal-form` #374 defect this design avoids).
 *
 * Field-row/preview/empty-state DOM structure has no prior Modal precedent
 * in this codebase — built directly from `05-UI-SPEC.md`'s Interaction
 * Contract. The on-demand preview toggle (D-13, Plan 05-04) recomputes the
 * substituted text from the current field values on every toggle-open only
 * — never live while typing (explicitly rejected by the user) — and renders
 * it exclusively via `setText`, mirroring `PromptSearchModal`'s plain-text
 * discipline (T-05-03): the substituted text may contain arbitrary pasted
 * content and must never be assigned as HTML.
 */

import { Modal, Setting, Notice } from 'obsidian';
import type { App, ButtonComponent } from 'obsidian';
import { t } from '../i18n';
import type { FillConfirmLabel } from '../prompts/variables';
import { initialValue, parseVariables, substituteVariables } from '../prompts/variables';

export class VariableFillModal extends Modal {
	private submitted = false;
	private values = new Map<string, string>();
	private previewExpanded = false;
	private previewEl?: HTMLElement;
	private previewToggleSettingEl?: HTMLElement;

	constructor(
		app: App,
		private variableNames: string[],
		private promptBody: string,
		private confirmLabel: FillConfirmLabel,
		private onSubmit: (values: Map<string, string> | undefined) => void,
		/** Values known beforehand, with a line saying where each came from. */
		private prefill: Map<string, { value: string; hint: string }> = new Map()
	) {
		super(app);
		this.modalEl.addClass('variable-fill-modal');
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('vars.heading') });

		if (this.variableNames.length === 0) {
			// D-19/D-20: the form always opens, even with zero variables — this
			// fixed message replaces the fields container rather than the modal
			// being skipped or a different code path being taken.
			contentEl.createEl('p', {
				text: t('vars.none'),
				cls: 'variable-fill-empty',
			});
		} else {
			const fields = contentEl.createDiv({ cls: 'variable-fill-fields' });
			const specs = new Map(parseVariables(this.promptBody).map((spec) => [spec.name, spec]));
			for (const name of this.variableNames) {
				const { options = [], ...spec } = specs.get(name) ?? { name };
				const known = this.prefill.get(name);
				const usable = known && (options.length === 0 || options.includes(known.value)) ? known : undefined;
				const start = usable?.value ?? initialValue({ ...spec, options });
				if (start !== undefined) this.values.set(name, start);
				const setting = new Setting(fields).setName(name);
				if (usable?.hint) setting.setDesc(usable.hint);
				if (options.length > 0) {
					setting.addDropdown((dropdown) => {
						// A default outside the list is still a valid choice.
						const all = start === undefined || options.includes(start) ? options : [start, ...options];
						for (const option of all) dropdown.addOption(option, option);
						dropdown.setValue(start ?? '').onChange((value) => {
							this.values.set(name, value);
						});
					});
					continue;
				}
				setting.addTextArea((ta) => {
					ta.setPlaceholder(t('vars.placeholder'));
					ta.inputEl.rows = 3;
					if (start !== undefined) ta.setValue(start);
					ta.onChange((value) => {
						this.values.set(name, value);
					});
				});
			}
		}

		if (this.variableNames.length > 0) {
			// No `.setCta()` — the only CTA in this modal is the Confirm button
			// below; this preview toggle stays a plain default button so the two
			// don't visually compete (UI-SPEC Color).
			const previewToggle = new Setting(contentEl).addButton((btn) =>
				btn.setButtonText(t('vars.showPreview')).onClick(() => {
					this.togglePreview(btn);
				})
			);
			this.previewToggleSettingEl = previewToggle.settingEl;
		}

		new Setting(contentEl)
			.addButton((btn) =>
				btn.setButtonText(t('ui.cancel')).onClick(() => {
					this.close();
				})
			)
			.addButton((btn) =>
				btn
					.setButtonText(t(`vars.${this.confirmLabel}`))
					.setCta()
					.onClick(() => {
						this.submitted = true;
						this.close();
						this.onSubmit(this.values);
					})
			);
	}

	/**
	 * D-13: recomputes the substituted text from the CURRENT field values only
	 * when this toggle is clicked — never on a textarea keystroke (a live
	 * preview was explicitly rejected by the user). Text enters the DOM
	 * exclusively via `setText` — never assigned as markup — because the
	 * substituted text may contain arbitrary pasted content (T-05-03), the
	 * same plain-text-only discipline `PromptSearchModal` already applies.
	 */
	private togglePreview(btn: ButtonComponent): void {
		if (this.previewExpanded) {
			this.previewEl?.remove();
			this.previewEl = undefined;
			this.previewExpanded = false;
			btn.setButtonText(t('vars.showPreview'));
			return;
		}
		this.previewEl = this.contentEl.createDiv({ cls: 'variable-fill-preview' });
		this.previewEl.setText(substituteVariables(this.promptBody, this.values));
		// Positioned directly below the toggle button (UI-SPEC), not wherever
		// `createDiv` happened to append it — the Cancel/Confirm row is already
		// the last child of contentEl by the time this ever runs.
		this.previewToggleSettingEl?.insertAdjacentElement('afterend', this.previewEl);
		this.previewExpanded = true;
		btn.setButtonText(t('vars.hidePreview'));
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.submitted) {
			// Single cancellation hook (D-17) — covers Esc, the (X) icon, click
			// outside, and the explicit Cancel button above, all of which reach
			// here without ever setting `submitted`.
			new Notice(t('vars.cancelled'));
			this.onSubmit(undefined);
		}
	}
}
