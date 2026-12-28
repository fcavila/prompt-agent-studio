/**
 * Three-field "Create Agent Note" wizard (D-02) — Title/Platform/Description
 * only, no tags/aliases field and no System Prompt textarea (D-01). Follows
 * `VariableFillModal`'s `submitted` + `onClose()` contract, with ONE
 * deliberate divergence required by D-05: `onSubmit` here is
 * `Promise<boolean>` and the modal only calls `this.close()` when it
 * resolves `true`. Resolving `false` (e.g. a slug collision) leaves the
 * modal open with the entered values intact — `contentEl` is never
 * re-rendered on that path, so nothing is lost for the user to retype.
 *
 * IN-02: `onSubmit` is a callback INJECTED by the caller (`main.ts`'s
 * `handleCreateAgent()`) — this modal has no way to constrain what that
 * callback does, including reject. `createAgentNote()` never throws today,
 * but relying on that staying true forever is exactly the kind of contract
 * this modal doesn't own, so `handleCreate()` treats a rejection as a real
 * possibility: it surfaces a Notice (matching the
 * `runActivePrompt`/`copyActivePrompt`/`adoptActiveAgentNote` convention in
 * `main.ts`) and leaves the modal open, same semantics as the `ok === false`
 * path above.
 */

import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, t } from '../i18n';
import { AGENT_PLATFORMS } from '../storage/frontmatterSchema';
import type { AgentPlatform } from '../storage/frontmatterSchema';

export class AgentCreationModal extends Modal {
	private title = '';
	private platform: AgentPlatform = 'claude-code';
	private description = '';
	/** Guards against a double-click firing two concurrent onSubmit calls. */
	private submitting = false;

	constructor(
		app: App,
		private onSubmit: (title: string, platform: AgentPlatform, description: string) => Promise<boolean>
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('cmd.createAgent') });

		new Setting(contentEl).setName(t('ui.title')).addText((text) =>
			text.onChange((value) => {
				this.title = value;
			})
		);

		new Setting(contentEl).setName(t('create.platform')).addDropdown((dropdown) => {
			for (const platform of AGENT_PLATFORMS) {
				dropdown.addOption(platform, platform);
			}
			dropdown.setValue(this.platform);
			dropdown.onChange((value) => {
				this.platform = value as AgentPlatform;
			});
		});

		new Setting(contentEl).setName(t('create.description')).addText((text) =>
			text.onChange((value) => {
				this.description = value;
			})
		);

		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText(t('ui.create'))
				.setCta()
				.onClick(() => this.handleCreate())
		);
	}

	private async handleCreate(): Promise<void> {
		if (this.submitting) return;
		this.submitting = true;
		try {
			const ok = await this.onSubmit(this.title, this.platform, this.description);
			if (ok) {
				this.close();
			}
		} catch (error) {
			new Notice(t('create.agentUnexpected', { error: errorText(error) }));
		} finally {
			this.submitting = false;
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
