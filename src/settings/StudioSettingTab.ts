import { Notice, Platform, PluginSettingTab, SecretComponent, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { errorText, setLanguage, t } from '../i18n';
import type { LanguageChoice } from '../i18n';
import type PromptAgentStudioPlugin from '../main';
import { freeProfileId, listProfiles } from '../providers/profiles';
import type { ProviderProfile } from '../providers/profiles';
import { parsePrices, readPriceList, updatePriceList } from '../runs/pricing';
import { money, spent } from '../runs/spending';
import { moveProblem, moveRootFolder } from '../storage/moveRoot';
import { changelogsFolder, cleanRootFolder, movedPath, runsFolder } from '../storage/paths';
import { checkSyncFolder } from '../sync/claudeCodeSync';
import { TARGETS } from '../targets/registry';
import { folderOf, setFolder, suggestFolder } from '../targets/targetState';
import { ChoiceModal } from '../views/ChoiceModal';
import { ProviderFormModal } from './ProviderFormModal';
import type { ProviderForm } from './ProviderFormModal';
import { addressProblem, approveServer, bind, getProviderAccess, isApproved, peekProviderKey, secretNameOf } from './providerKeys';
import { DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_TIMEOUT_MINUTES, SENSITIVE_DATA_MODES } from './settingsSchema';

const FOLDER_PROBLEM_KEYS = {
	'not-configured': 'folderNone',
	missing: 'folderMissing',
	'not-a-directory': 'folderNotDir',
} as const;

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

		this.renderGeneral(containerEl);
		this.renderProviders(containerEl);
		this.renderCosts(containerEl);
		this.renderTargetFolders(containerEl);
		this.renderRunLog(containerEl);
		this.renderAdvanced(containerEl);
	}

	private renderGeneral(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl)
			.setName(t('set.language'))
			.setDesc(t('set.languageDesc'))
			.addDropdown((dropdown) => {
				dropdown.addOption('auto', t('set.languageAuto'));
				dropdown.addOption('en', 'English');
				dropdown.addOption('pt', 'Português (Brasil)');
				dropdown.setValue(settings.language ?? 'auto');
				dropdown.onChange(async (value) => {
					settings.language = value as LanguageChoice;
					setLanguage(settings.language);
					await this.plugin.saveSettings();
					new Notice(t('set.languageChanged'));
					this.display();
				});
			});
		new Setting(containerEl)
			.setName(t('set.root'))
			.setDesc(t('set.rootDesc'))
			.addText((text) => {
				text.setValue(settings.rootFolder);
				text.inputEl.addEventListener('blur', () => {
					const typed = text.getValue();
					const folder = cleanRootFolder(typed);
					if (folder === settings.rootFolder) {
						text.setValue(folder);
						return;
					}
					// The new name is only shown once it is in use.
					text.setValue(settings.rootFolder);
					if (typed.trim() && folder) this.askAboutFolder(folder);
					else if (typed.trim()) new Notice(t('folder.invalid'));
				});
			});
	}

	private askAboutFolder(to: string): void {
		const { settings } = this.plugin;
		const from = settings.rootFolder;
		const use = async (): Promise<void> => {
			settings.rootFolder = to;
			settings.changelogFolder = movedPath(settings.changelogFolder, from, to) ?? settings.changelogFolder;
			this.plugin.applyNoteFormat(settings);
			await this.plugin.saveSettings();
			this.display();
		};
		const move = async (): Promise<void> => {
			await moveRootFolder(this.app, this.plugin.vaultStorage, from, to);
			await use();
			new Notice(t('folder.moved', { folder: to }));
		};
		const report = (error: unknown) => new Notice(t('folder.failed', { error: errorText(error) }), 0);
		if (!this.app.vault.getAbstractFileByPath(from)) {
			use().catch(report);
			return;
		}
		const problem = moveProblem(this.app, from, to);
		const body = t('folder.body', { from, to });
		new ChoiceModal(this.app, { heading: t('folder.heading'), body: problem ? `${body} ${problem}` : body }, [
			{ label: t('folder.keep'), run: () => void use().catch(report) },
			...(problem ? [] : [{ label: t('folder.move'), main: true, run: () => void move().catch(report) }]),
		]).open();
	}

	private renderProviders(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl).setName(t('set.providers')).setDesc(t('set.providersDesc')).setHeading();
		for (const profile of listProfiles(settings.providers)) this.renderProvider(containerEl, profile);
		new Setting(containerEl).addButton((btn) =>
			btn.setButtonText(t('provider.add')).onClick(() => {
				new ProviderFormModal(this.app, undefined, (form) => void this.addProvider(form)).open();
			})
		);
	}

	private renderProvider(containerEl: HTMLElement, profile: ProviderProfile): void {
		const { settings } = this.plugin;
		const { id, name, baseUrl } = profile;
		const row = new Setting(containerEl).setName(name);
		row.settingEl.addClass('studio-provider');
		if (baseUrl) row.setDesc(baseUrl);

		if (!isApproved(settings, profile)) {
			row.setDesc(t('provider.notApproved', { address: baseUrl ?? '' }));
			row.addButton((btn) =>
				btn.setButtonText(t('provider.approve')).onClick(async () => {
					approveServer(settings, profile);
					await this.plugin.saveSettings();
					this.display();
				})
			);
		} else {
			// Obsidian's own picker: chooses a secret of the keychain or creates one. Only its name comes here.
			row.addComponent((el) =>
				new SecretComponent(this.app, el).setValue(secretNameOf(this.app, settings, id)).onChange(async (secret) => {
					bind(settings, id, { secret: secret ?? '' });
					await this.plugin.saveSettings();
				})
			);
			const status = containerEl.createDiv({ cls: 'studio-provider-status' });
			row.addButton((btn) =>
				btn.setButtonText(t('provider.test')).onClick(async () => {
					btn.setDisabled(true);
					status.removeClass('is-error');
					status.setText(t('provider.testing'));
					const result = await this.testProvider(profile);
					status.setText(result.text);
					status.toggleClass('is-error', !result.ok);
					btn.setDisabled(false);
				})
			);
			// A key saved by 1.0 on another computer: present, but unreadable here.
			if (settings.providerKeys[id] !== undefined && peekProviderKey(this.app, settings, id) === null) {
				row.setDesc(t('set.legacyKey', { provider: name }));
				row.addExtraButton((btn) =>
					btn
						.setIcon('trash')
						.setTooltip(t('set.removeKey'))
						.onClick(async () => {
							delete settings.providerKeys[id];
							await this.plugin.saveSettings();
							this.display();
						})
				);
			}
		}
		if (!baseUrl) return;
		row.addExtraButton((btn) =>
			btn
				.setIcon('pencil')
				.setTooltip(t('provider.edit'))
				.onClick(() => new ProviderFormModal(this.app, profile, (form) => void this.editProvider(profile, form)).open())
		);
		row.addExtraButton((btn) =>
			btn
				.setIcon('trash')
				.setTooltip(t('provider.remove'))
				.onClick(() => {
					const question = { heading: t('provider.remove'), body: t('provider.removeBody', { provider: name }) };
					new ChoiceModal(this.app, question, [
						{ label: t('provider.remove'), run: () => void this.removeProvider(id) },
					]).open();
				})
		);
	}

	private async testProvider(profile: ProviderProfile): Promise<{ ok: boolean; text: string }> {
		const access = getProviderAccess(this.app, this.plugin.settings, profile.id);
		if (!access.ok) {
			const text = addressProblem(access.missing) ?? t('provider.chooseKey');
			return { ok: false, text: text.replace(/^Prompt and Agent Studio: /, '') };
		}
		const result = await this.plugin.modelCatalog.test(access.profile, access.apiKey);
		return result.ok
			? { ok: true, text: t('provider.connected', { count: result.models }) }
			: { ok: false, text: t('provider.failed', { error: result.error }) };
	}

	private async addProvider({ preset, name, baseUrl }: ProviderForm): Promise<void> {
		const { settings } = this.plugin;
		const providers = settings.providers ?? [];
		const profile: ProviderProfile = { id: freeProfileId(providers, preset ?? name), name, format: 'compatible', baseUrl };
		settings.providers = [...providers, profile];
		// A new server starts without a key, even if an old one with the same id left a choice behind.
		bind(settings, profile.id, { secret: '' });
		approveServer(settings, profile);
		await this.plugin.saveSettings();
		this.display();
	}

	private async editProvider(profile: ProviderProfile, { name, baseUrl }: ProviderForm): Promise<void> {
		const { settings } = this.plugin;
		const edited = { ...profile, name, baseUrl };
		settings.providers = (settings.providers ?? []).map((other) => (other.id === profile.id ? edited : other));
		if (!isApproved(settings, edited)) {
			// The key was chosen for the other server.
			if (secretNameOf(this.app, settings, profile.id)) new Notice(t('provider.keyReset'), 0);
			bind(settings, profile.id, { secret: '' });
			approveServer(settings, edited);
		}
		await this.plugin.saveSettings();
		this.display();
	}

	private async removeProvider(id: string): Promise<void> {
		const { settings } = this.plugin;
		settings.providers = (settings.providers ?? []).filter((profile) => profile.id !== id);
		const { [id]: _removed, ...bindings } = settings.providerBindings ?? {};
		settings.providerBindings = bindings;
		await this.plugin.saveSettings();
		this.display();
	}

	private renderAdvanced(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl).setName(t('set.advanced')).setHeading();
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
		this.renderChangelogSettings(containerEl);
		new Setting(containerEl)
			.setName(t('set.noteLanguage'))
			.setDesc(t('set.noteLanguageDesc'))
			.addDropdown((dropdown) => {
				dropdown.addOption('en', 'English (description, destinations)');
				dropdown.addOption('pt', 'Português (descricao, destinos)');
				dropdown.setValue(settings.noteLanguage);
				dropdown.onChange(async (value) => {
					settings.noteLanguage = value === 'pt' ? 'pt' : 'en';
					this.plugin.applyNoteFormat(settings);
					await this.plugin.saveSettings();
				});
			});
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
				text.setPlaceholder(changelogsFolder());
				text.setValue(this.plugin.settings.changelogFolder);
				text.inputEl.addEventListener('blur', () => {
					const value = text.getValue().trim() || changelogsFolder();
					text.setValue(value);
					this.plugin.settings.changelogFolder = value;
					void this.plugin.saveSettings();
					renderStatus(value);
				});
			});

		renderStatus(this.plugin.settings.changelogFolder);
	}

	private renderRunLog(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl).setName(t('set.testsHeading')).setHeading();
		new Setting(containerEl)
			.setName(t('set.recordRuns'))
			.setDesc(t('set.recordRunsDesc', { folder: runsFolder() }))
			.addToggle((toggle) =>
				toggle.setValue(settings.recordRuns === true).onChange(async (on) => {
					settings.recordRuns = on;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName(t('set.metricsOnly'))
			.setDesc(t('set.metricsOnlyDesc'))
			.addToggle((toggle) =>
				toggle.setValue(settings.metricsOnly === true).onChange(async (on) => {
					settings.metricsOnly = on;
					await this.plugin.saveSettings();
				})
			);
	}

	private renderCosts(containerEl: HTMLElement): void {
		const { settings } = this.plugin;
		new Setting(containerEl).setName(t('set.costsHeading')).setHeading();
		new Setting(containerEl)
			.setName(t('set.sensitive'))
			.setDesc(t('set.sensitiveDesc'))
			.addDropdown((dropdown) => {
				for (const mode of SENSITIVE_DATA_MODES) dropdown.addOption(mode, t(`set.sensitive.${mode}`));
				dropdown.setValue(settings.sensitiveData ?? 'ask').onChange(async (value) => {
					settings.sensitiveData = SENSITIVE_DATA_MODES.find((mode) => mode === value);
					await this.plugin.saveSettings();
				});
			});
		new Setting(containerEl)
			.setName(t('set.privateFolders'))
			.setDesc(t('set.privateFoldersDesc'))
			.addTextArea((text) =>
				text.setValue(settings.privateFolders ?? '').onChange(async (value) => {
					settings.privateFolders = value;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName(t('set.privateTags'))
			.setDesc(t('set.privateTagsDesc'))
			.addText((text) =>
				text.setValue(settings.privateTags ?? '').onChange(async (value) => {
					settings.privateTags = value;
					await this.plugin.saveSettings();
				})
			);
		const { today, month } = spent(this.app);
		this.renderLimit(containerEl, 'dailyLimitUsd', t('set.dailyLimit'), t('set.dailyLimitDesc', { spent: money(today) }));
		this.renderLimit(
			containerEl,
			'monthlyLimitUsd',
			t('set.monthlyLimit'),
			t('set.monthlyLimitDesc', { spent: money(month) })
		);

		const list = readPriceList(this.app);
		new Setting(containerEl)
			.setName(t('set.priceList'))
			.setDesc(
				list
					? t('set.priceListDate', {
							count: Object.keys(list.prices).length,
							date: new Date(list.updatedAt).toLocaleDateString(),
						})
					: t('set.priceListNone')
			)
			.addButton((btn) =>
				btn.setButtonText(t('set.priceUpdate')).onClick(async () => {
					btn.setDisabled(true);
					try {
						new Notice(t('set.priceUpdated', { count: await updatePriceList(this.app) }));
						this.display();
					} catch (error) {
						new Notice(t('set.priceFailed', { error: errorText(error) }));
						btn.setDisabled(false);
					}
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

	private renderLimit(
		containerEl: HTMLElement,
		key: 'dailyLimitUsd' | 'monthlyLimitUsd',
		name: string,
		desc: string
	): void {
		const { settings } = this.plugin;
		new Setting(containerEl)
			.setName(name)
			.setDesc(desc)
			.addText((text) => {
				text.inputEl.inputMode = 'decimal';
				text.setValue(settings[key]?.toString() ?? '');
				text.inputEl.addEventListener('blur', () => {
					const typed = text.getValue().trim().replace(',', '.');
					if (typed === '') delete settings[key];
					else if (/^\d+(\.\d+)?$/.test(typed) && Number(typed) > 0) settings[key] = Number(typed);
					else new Notice(t('set.limitInvalid'));
					text.setValue(settings[key]?.toString() ?? '');
					void this.plugin.saveSettings();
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
			const row = new Setting(containerEl)
				.setName(label)
				.setDesc(t('set.folderDesc', { example: folderExample }));
			const suggested = suggestFolder(settings, id);
			if (suggested) {
				row.addButton((btn) =>
					btn
						.setButtonText(t('set.useFolder'))
						.setTooltip(suggested)
						.onClick(async () => {
							setFolder(settings, id, suggested);
							await this.plugin.saveSettings();
							this.display();
						})
				);
			}
			row.addText((text) => {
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
}
