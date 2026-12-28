/** The setup guide: opens by itself in a new vault, and later through a command. Each step can be skipped. */

import { Modal, Notice, SecretComponent, Setting } from 'obsidian';
import type { TFile } from 'obsidian';
import { currentLanguage, errorText, t } from '../i18n';
import type { LanguageChoice, MessageKey } from '../i18n';
import { createStarter, starterItems } from '../library/starter';
import { isThisComputer } from '../providers/compatible';
import type { ModelCatalog } from '../providers/models';
import { BUILT_IN_PROFILES, PRESETS, findProfile, listProfiles } from '../providers/profiles';
import type { ProviderProfile } from '../providers/profiles';
import { changeRootFolder } from '../settings/changeRoot';
import type { SettingsHost } from '../settings/changeRoot';
import { approveServer, bind, secretNameOf } from '../settings/providerKeys';
import { addProfile, testProfile } from '../settings/providerSetup';
import { changelogsFolder, cleanRootFolder } from '../storage/paths';
import { TARGETS } from '../targets/registry';
import { folderOf, setFolder, suggestFolder } from '../targets/targetState';
import type { TargetId } from '../targets/types';

export interface SetupHost extends SettingsHost {
	modelCatalog: ModelCatalog;
	changeLanguage(language: LanguageChoice): void;
}

const STEPS = ['language', 'folder', 'provider', 'tools', 'examples'] as const;
type Step = (typeof STEPS)[number];

export class SetupModal extends Modal {
	private step = 0;
	private finished = false;
	private folder: string;
	private service = '';
	private secret = '';
	private tools = new Map<TargetId, string>();
	private wantsExamples: boolean;
	private busy = false;

	/** `isNew`: nothing was written in this vault yet, so the notes follow the language chosen here. */
	constructor(
		private host: SetupHost,
		private isNew: boolean,
		private onDone: (result: { finished: boolean; created: TFile[] }) => void
	) {
		super(host.app);
		this.folder = host.settings.rootFolder;
		this.wantsExamples = isNew;
		for (const { id } of TARGETS) {
			const found = suggestFolder(host.settings, id);
			if (found) this.tools.set(id, found);
		}
	}

	onOpen(): void {
		this.modalEl.addClass('studio-setup');
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.finished) this.onDone({ finished: false, created: [] });
	}

	private get current(): Step {
		return STEPS[this.step] ?? 'examples';
	}

	private render(): void {
		const { contentEl, current } = this;
		contentEl.empty();
		contentEl.createDiv({ cls: 'studio-setup-step', text: t('setup.step', { number: this.step + 1, total: STEPS.length }) });
		contentEl.createEl('h2', { text: t(`setup.${current}` as MessageKey) });
		contentEl.createEl('p', { text: t(`setup.${current}Text` as MessageKey) });
		const draw: Record<Step, () => void> = {
			language: () => this.renderLanguage(),
			folder: () => this.renderFolder(),
			provider: () => this.renderProvider(),
			tools: () => this.renderTools(),
			examples: () => this.renderExamples(),
		};
		draw[current]();

		const isLast = this.step === STEPS.length - 1;
		const buttons = new Setting(contentEl);
		if (!isLast) buttons.addButton((btn) => btn.setButtonText(t('setup.leave')).onClick(() => this.close()));
		if (this.step > 0) {
			buttons.addButton((btn) =>
				btn.setButtonText(t('ui.back')).onClick(() => {
					if (this.busy) return;
					this.step--;
					this.render();
				})
			);
		}
		buttons.addButton((btn) =>
			btn
				.setButtonText(t(isLast ? 'setup.finish' : 'setup.next'))
				.setCta()
				.onClick(() => this.confirm())
		);
	}

	/** Saves the step on screen and goes on. A failure leaves the user where they are. */
	private async confirm(): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		try {
			if (this.current === 'folder') {
				this.confirmFolder();
				return;
			}
			if (this.current === 'provider') this.connect();
			if (this.current === 'tools') {
				for (const [id, folder] of this.tools) setFolder(this.host.settings, id, folder);
			}
			await this.host.saveSettings();
			if (this.current === 'examples') await this.finish();
			else this.advance();
		} catch (error) {
			new Notice(t('action.failed', { error: errorText(error) }), 0);
		} finally {
			this.busy = false;
		}
	}

	private advance(): void {
		this.step++;
		this.render();
	}

	private async finish(): Promise<void> {
		const { app, vaultStorage } = this.host;
		const created = this.wantsExamples ? await createStarter(app, vaultStorage) : [];
		this.finished = true;
		this.close();
		this.onDone({ finished: true, created });
	}

	private renderLanguage(): void {
		const { settings } = this.host;
		new Setting(this.contentEl).setName(t('set.language')).addDropdown((dropdown) => {
			dropdown.addOption('auto', t('set.languageAuto'));
			dropdown.addOption('en', 'English');
			dropdown.addOption('pt', 'Português (Brasil)');
			dropdown.setValue(settings.language ?? 'auto').onChange((value) => {
				this.host.changeLanguage(value as LanguageChoice);
				if (this.isNew) {
					settings.noteLanguage = currentLanguage();
					this.host.applyNoteFormat(settings);
					settings.changelogFolder = changelogsFolder();
				}
				this.render();
			});
		});
	}

	private renderFolder(): void {
		new Setting(this.contentEl)
			.setName(t('set.root'))
			.addText((text) => text.setValue(this.folder).onChange((value) => (this.folder = value)));
	}

	private confirmFolder(): void {
		const folder = this.folder.trim() ? cleanRootFolder(this.folder) : undefined;
		if (!folder) {
			new Notice(t('folder.invalid'));
			return;
		}
		this.folder = folder;
		if (folder === this.host.settings.rootFolder) this.advance();
		else changeRootFolder(this.host, folder, () => this.advance());
	}

	private renderProvider(): void {
		const { contentEl, host } = this;
		const { settings } = host;
		new Setting(contentEl).setName(t('provider.service')).addDropdown((dropdown) => {
			dropdown.addOption('', t('setup.later'));
			for (const { id, name } of this.services()) dropdown.addOption(id, name);
			dropdown.setValue(this.service).onChange((id) => {
				this.service = id;
				this.secret = id ? secretNameOf(host.app, settings, id) : '';
				this.render();
			});
		});
		const profile = this.services().find(({ id }) => id === this.service);
		if (!profile) return;
		const { baseUrl } = profile;
		if (baseUrl) contentEl.createEl('p', { cls: 'studio-setup-hint', text: t('setup.address', { address: baseUrl }) });
		if (baseUrl && isThisComputer(baseUrl)) {
			contentEl.createEl('p', { cls: 'studio-setup-hint', text: t('setup.local', { provider: profile.name }) });
		} else {
			new Setting(contentEl)
				.setName(t('setup.key'))
				.setDesc(t('setup.keyDesc', { provider: profile.name }))
				.addComponent((el) =>
					new SecretComponent(host.app, el).setValue(this.secret).onChange((secret) => {
						this.secret = secret ?? '';
					})
				);
		}
		const status = contentEl.createDiv({ cls: 'studio-provider-status' });
		new Setting(contentEl).addButton((btn) =>
			btn.setButtonText(t('provider.test')).onClick(async () => {
				status.removeClass('is-error');
				const connected = this.connect();
				if (!connected) {
					status.addClass('is-error');
					status.setText(t('provider.chooseKey'));
					return;
				}
				btn.setDisabled(true);
				status.setText(t('provider.testing'));
				await host.saveSettings();
				const result = await testProfile(host.app, settings, host.modelCatalog, connected);
				status.setText(result.text);
				status.toggleClass('is-error', !result.ok);
				btn.setDisabled(false);
			})
		);
	}

	/** The built-in providers, the ones already added, and the ready-made ones. */
	private services(): ProviderProfile[] {
		const known = listProfiles(this.host.settings.providers);
		const isKnown = (id: string) => known.some((profile) => profile.id === id);
		return [
			...known,
			...PRESETS.filter(({ id }) => !isKnown(id)).map((preset): ProviderProfile => ({ ...preset, format: 'compatible' })),
		];
	}

	/** Stores the choice on screen. Undefined when a service was not chosen, or its key is missing. */
	private connect(): ProviderProfile | undefined {
		const { settings } = this.host;
		const chosen = this.services().find(({ id }) => id === this.service);
		if (!chosen) return undefined;
		const { id, name, baseUrl } = chosen;
		if (!this.secret && !(baseUrl && isThisComputer(baseUrl))) return undefined;
		let profile = findProfile(settings.providers, id);
		profile ??= addProfile(settings, { preset: id, name, baseUrl: baseUrl ?? '' });
		// Its address is on the screen.
		if (!BUILT_IN_PROFILES.some((builtIn) => builtIn.id === id)) approveServer(settings, profile);
		bind(settings, id, { secret: this.secret });
		return profile;
	}

	private renderTools(): void {
		const { contentEl, host } = this;
		let shown = 0;
		for (const { id, label } of TARGETS) {
			const configured = folderOf(host.settings, id);
			const found = suggestFolder(host.settings, id);
			if (!configured && !found) continue;
			shown++;
			const row = new Setting(contentEl).setName(label).setDesc(configured || (found ?? ''));
			if (!found) continue;
			row.addToggle((toggle) =>
				toggle.setValue(this.tools.has(id)).onChange((on) => {
					if (on) this.tools.set(id, found);
					else this.tools.delete(id);
				})
			);
		}
		if (shown === 0) contentEl.createEl('p', { cls: 'studio-setup-hint', text: t('setup.noTools') });
	}

	private renderExamples(): void {
		const { contentEl } = this;
		new Setting(contentEl)
			.setName(t('setup.examplesToggle'))
			.setDesc(t('setup.examplesDesc'))
			.addToggle((toggle) => toggle.setValue(this.wantsExamples).onChange((on) => (this.wantsExamples = on)));
		const list = contentEl.createEl('ul', { cls: 'studio-setup-hint' });
		for (const type of ['prompt', 'agent', 'skill'] as const) {
			const names = starterItems().filter((item) => item.type === type).map(({ name }) => name);
			list.createEl('li', { text: `${t(`panel.${type}`)}: ${names.join(', ')}` });
		}
	}
}
