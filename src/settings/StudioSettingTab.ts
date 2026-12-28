import { Notice, Platform, PluginSettingTab, Setting } from 'obsidian';
import type { App, ExtraButtonComponent, TextComponent } from 'obsidian';
import { errorText, t } from '../i18n';
import type PromptAgentStudioPlugin from '../main';
import { isSameServer, isUsableBaseUrl } from '../providers/compatible';
import { parsePrices } from '../runs/pricing';
import { checkSyncFolder } from '../sync/claudeCodeSync';
import { TARGETS } from '../targets/registry';
import { folderOf, setFolder } from '../targets/targetState';
import { peekProviderKey, removeProviderKey, setProviderKey } from './providerKeys';
import {
	DEFAULT_CHANGELOG_FOLDER,
	DEFAULT_MAX_OUTPUT_TOKENS,
	DEFAULT_TIMEOUT_MINUTES,
	PROVIDER_IDS,
	PROVIDER_LABELS,
	type ProviderId,
} from './settingsSchema';

const FOLDER_PROBLEM_KEYS = {
	'not-configured': 'folderNone',
	missing: 'folderMissing',
	'not-a-directory': 'folderNotDir',
} as const;

const MASKED_PLACEHOLDER_CHAR = '•';
const MASKED_PLACEHOLDER = MASKED_PLACEHOLDER_CHAR.repeat(8);

export default class StudioSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: PromptAgentStudioPlugin
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		const banner = containerEl.createDiv({ cls: 'studio-key-notice' });
		banner.createEl('strong', { text: t('set.keysHeading') });
		banner.createEl('p', { text: t('set.keysBody') });

		for (const id of PROVIDER_IDS) {
			this.renderProviderRow(containerEl, id);
		}
		this.renderCustomProvider(containerEl);

		this.renderNumberSetting(containerEl, 'requestTimeoutMinutes', {
			name: t('set.timeout'),
			desc: t('set.timeoutDesc', { default: DEFAULT_TIMEOUT_MINUTES }),
			placeholder: DEFAULT_TIMEOUT_MINUTES,
			max: 120,
		});
		this.renderNumberSetting(containerEl, 'maxOutputTokens', {
			name: t('set.maxTokens'),
			desc: t('set.maxTokensDesc', { default: DEFAULT_MAX_OUTPUT_TOKENS }),
			placeholder: DEFAULT_MAX_OUTPUT_TOKENS,
			max: 1_000_000,
		});

		this.renderRunLog(containerEl);
		this.renderTargetFolders(containerEl);
		this.renderChangelogSettings(containerEl);
	}

	/**
	 * Where the changelog recorder writes stamps (`ChangelogTarget`). Rendered on
	 * EVERY platform — unlike the Claude Code folder above, there is no `fs`
	 * involved: the external changelog lives inside the vault and goes through
	 * the vault API, so mobile records stamps exactly like desktop.
	 *
	 * The target saves on change; the folder saves on `blur` (same reason as the
	 * Claude Code folder: no half-typed paths in data.json), trimmed, and an
	 * empty value falls back to the default instead of being stored.
	 */
	private renderChangelogSettings(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName(t('set.changelogTarget'))
			.setDesc(t('set.changelogTargetDesc'))
			.addDropdown((dropdown) => {
				dropdown.addOption('note', t('set.changelogNote'));
				dropdown.addOption('external', t('set.changelogExternal'));
				dropdown.setValue(this.plugin.settings.changelogTarget);
				dropdown.onChange(async (value) => {
					this.plugin.settings.changelogTarget = value === 'external' ? 'external' : 'note';
					await this.plugin.saveSettings();
				});
			});

		const statusEl = containerEl.createDiv({ cls: 'studio-changelog-folder-status' });
		const renderStatus = (folder: string): void => {
			statusEl.empty();
			const exists = this.app.vault.getAbstractFileByPath(folder) !== null;
			statusEl.setText(t(exists ? 'set.changelogFolderFound' : 'set.changelogFolderNew', { folder }));
		};

		new Setting(containerEl)
			.setName(t('set.changelogFolder'))
			.setDesc(t('set.changelogFolderDesc'))
			.addText((text) => {
				text.setPlaceholder(DEFAULT_CHANGELOG_FOLDER);
				text.setValue(this.plugin.settings.changelogFolder);
				text.inputEl.addEventListener('blur', () => {
					const value = text.getValue().trim() || DEFAULT_CHANGELOG_FOLDER;
					text.setValue(value);
					this.plugin.settings.changelogFolder = value;
					void this.plugin.saveSettings();
					renderStatus(value);
				});
			});

		renderStatus(this.plugin.settings.changelogFolder);
	}

	/** Address of the OpenAI-compatible server. Its key is optional, hence the separate row. */
	private renderCustomProvider(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl)
			.setName(t('set.customUrl'))
			.setDesc(t('set.customUrlDesc'))
			.addText((text) => {
				text.setPlaceholder('http://localhost:11434/v1');
				text.setValue(settings.customBaseUrl ?? '');
				text.inputEl.addEventListener('blur', () => {
					const typed = text.getValue().trim();
					if (typed && !isUsableBaseUrl(typed)) {
						new Notice(t('set.customUrlInvalid'));
						text.setValue(settings.customBaseUrl ?? '');
						return;
					}
					const previous = settings.customBaseUrl;
					settings.customBaseUrl = typed;
					void this.plugin.saveSettings();
					// The key was given for the other server.
					if (previous && typed && !isSameServer(previous, typed) && peekProviderKey(this.app, settings, 'custom')) {
						removeProviderKey(this.app, 'custom');
						new Notice(t('set.customKeyRemoved'), 0);
						this.display();
					}
				});
			});
	}

	private renderRunLog(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl)
			.setName(t('set.recordRuns'))
			.setDesc(t('set.recordRunsDesc'))
			.addToggle((toggle) =>
				toggle.setValue(settings.recordRuns === true).onChange(async (on) => {
					settings.recordRuns = on;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName(t('set.prices'))
			.setDesc(t('set.pricesDesc'))
			.addTextArea((text) => {
				text.setPlaceholder('model-id: 1.50 / 6.00');
				text.setValue(settings.modelPrices ?? '');
				text.inputEl.addEventListener('blur', () => {
					settings.modelPrices = text.getValue().trim();
					void this.plugin.saveSettings();
					const { invalid } = parsePrices(settings.modelPrices);
					if (invalid.length > 0) new Notice(t('set.pricesInvalid', { lines: invalid.join('\n') }));
				});
			});
	}

	/** A positive whole number; empty means "use the default". Invalid text goes back to the saved value on blur. */
	private renderNumberSetting(
		containerEl: HTMLElement,
		key: 'requestTimeoutMinutes' | 'maxOutputTokens',
		options: { name: string; desc: string; placeholder: number; max: number }
	): void {
		const { settings } = this.plugin;
		new Setting(containerEl)
			.setName(options.name)
			.setDesc(options.desc)
			.addText((text) => {
				text.inputEl.inputMode = 'numeric';
				text.setPlaceholder(String(options.placeholder));
				text.setValue(settings[key]?.toString() ?? '');
				text.inputEl.addEventListener('blur', () => {
					const typed = text.getValue().trim();
					if (typed === '') {
						delete settings[key];
					} else if (/^\d+$/.test(typed) && Number(typed) >= 1) {
						settings[key] = Math.min(Number(typed), options.max);
					}
					text.setValue(settings[key]?.toString() ?? '');
					void this.plugin.saveSettings();
				});
			});
	}

	/**
	 * One folder per target, with an in-place status. Desktop only: there is no
	 * `fs` on mobile to check or use the paths.
	 *
	 * Saves on `blur`, not on every keystroke, so half-typed paths are never
	 * stored. The status is feedback, never authority: the sync runs the same
	 * check again, because a folder can disappear in between.
	 */
	private renderTargetFolders(containerEl: HTMLElement): void {
		if (!Platform.isDesktopApp) return;
		const { settings } = this.plugin;
		new Setting(containerEl).setName(t('set.foldersHeading')).setDesc(t('set.foldersDesc')).setHeading();
		for (const { id, label, folderExample } of TARGETS) {
			new Setting(containerEl)
				.setName(label)
				.setDesc(t('set.folderDesc', { example: folderExample }))
				.addText((text) => {
					text.setPlaceholder(folderExample);
					text.setValue(folderOf(settings, id));
					text.inputEl.addEventListener('blur', () => {
						const value = text.getValue().trim();
						setFolder(settings, id, value);
						void this.plugin.saveSettings();
						renderStatus(value);
					});
				});
			const statusEl = containerEl.createDiv({ cls: 'studio-sync-folder-status' });
			const renderStatus = (folder: string): void => {
				const check = checkSyncFolder(folder);
				const key = check.ok ? 'folderFound' : FOLDER_PROBLEM_KEYS[check.reason];
				statusEl.setText(t(`set.${key}`, { folder: check.folder }));
				statusEl.toggleClass('is-error', !check.ok && check.reason !== 'not-configured');
			};
			renderStatus(folderOf(settings, id));
		}
	}

	/** Masked input, reveal toggle and remove button. Reveal always resets on the next `display()`. */
	private renderProviderRow(containerEl: HTMLElement, id: ProviderId): void {
		const label = PROVIDER_LABELS[id];
		const { settings } = this.plugin;
		const currentKey = () => peekProviderKey(this.app, settings, id);
		// A key saved by 1.0 on another computer: present, but unreadable here.
		const hasStoredKey = () => currentKey() !== null || settings.providerKeys[id] !== undefined;
		let revealed = false;
		let textComponent: TextComponent | undefined;
		let removeBtn: ExtraButtonComponent | undefined;

		const setting = new Setting(containerEl).setName(t('set.apiKey', { provider: label }));
		if (currentKey() === null && settings.providerKeys[id] !== undefined) {
			setting.setDesc(t('set.legacyKey', { provider: label }));
		}

		setting.addText((text) => {
			textComponent = text;
			text.inputEl.type = 'password';
			text.inputEl.autocomplete = 'off';
			text.setPlaceholder(t('set.notConfigured'));
			if (currentKey() !== null) text.setValue(MASKED_PLACEHOLDER);
			// The mask is a literal string, so editing it in place would save a
			// corrupted key. Clearing on focus leaves "type a new key" as the
			// only natural interaction; blur puts the mask back.
			text.inputEl.addEventListener('focus', () => {
				if (text.getValue() === MASKED_PLACEHOLDER) text.setValue('');
			});
			text.inputEl.addEventListener('blur', () => {
				if (text.getValue() === '' && currentKey() !== null) text.setValue(MASKED_PLACEHOLDER);
			});
			text.onChange(async (value) => {
				await this.saveProviderKey(id, value);
				removeBtn?.setDisabled(!hasStoredKey());
			});
		});

		setting.addExtraButton((btn) => {
			btn.setIcon('eye').setTooltip(t('set.showKey'));
			btn.onClick(() => {
				revealed = !revealed;
				const key = currentKey();
				textComponent?.setValue(revealed ? (key ?? '') : key === null ? '' : MASKED_PLACEHOLDER);
				if (textComponent) textComponent.inputEl.type = revealed ? 'text' : 'password';
				btn.setIcon(revealed ? 'eye-off' : 'eye');
			});
		});

		setting.addExtraButton((btn) => {
			removeBtn = btn;
			btn.setIcon('trash').setTooltip(t('set.removeKey'));
			btn.setDisabled(!hasStoredKey());
			btn.onClick(async () => {
				if (!hasStoredKey()) return;
				await this.clearProviderKey(id);
				new Notice(t('set.keyRemoved', { provider: label }));
				this.display();
			});
		});
	}

	private async clearProviderKey(id: ProviderId): Promise<void> {
		removeProviderKey(this.app, id);
		await this.dropLegacyKey(id);
	}

	private async dropLegacyKey(id: ProviderId): Promise<void> {
		if (this.plugin.settings.providerKeys[id] === undefined) return;
		delete this.plugin.settings.providerKeys[id];
		await this.plugin.saveSettings();
	}

	/** Never puts the key itself in a Notice or log. */
	private async saveProviderKey(id: ProviderId, value: string): Promise<void> {
		const provider = PROVIDER_LABELS[id];
		const trimmed = value.trim();
		try {
			if (!trimmed) {
				await this.clearProviderKey(id);
				return;
			}
			if (trimmed.includes(MASKED_PLACEHOLDER_CHAR)) {
				new Notice(t('set.keyMasked', { provider }));
				return;
			}
			setProviderKey(this.app, id, trimmed);
			await this.dropLegacyKey(id);
		} catch (error) {
			new Notice(t('set.keySaveFailed', { provider, error: errorText(error) }));
		}
	}
}
