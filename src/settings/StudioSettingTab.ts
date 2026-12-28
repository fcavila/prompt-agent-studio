import { FileSystemAdapter, Notice, Platform, PluginSettingTab, requireApiVersion, SecretComponent } from 'obsidian';
import type { App, Setting } from 'obsidian';
import { errorText, t } from '../i18n';
import type { LanguageChoice } from '../i18n';
import type PromptAgentStudioPlugin from '../main';
import { listProfiles } from '../providers/profiles';
import type { ProviderProfile } from '../providers/profiles';
import { parsePrices, readPriceList, updatePriceList } from '../runs/pricing';
import { money, spent } from '../runs/spending';
import { changelogsFolder, cleanRootFolder, runsFolder } from '../storage/paths';
import { checkSyncFolder, isVisibleIn } from '../sync/claudeCodeSync';
import { TARGETS } from '../targets/registry';
import { folderOf, setFolder, suggestFolder } from '../targets/targetState';
import { ChoiceModal } from '../views/ChoiceModal';
import { changeRootFolder } from './changeRoot';
import { ProviderFormModal } from './ProviderFormModal';
import type { ProviderForm } from './ProviderFormModal';
import { drawSections, introRow, prepared } from './rows';
import type { SettingsRow, SettingsSection } from './rows';
import { approveServer, bind, isApproved, peekProviderKey, secretNameOf } from './providerKeys';
import { addProfile, testProfile } from './providerSetup';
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

	/** Obsidian 1.13 and later draws the tab from this, and searches in it. */
	getSettingDefinitions(): SettingsSection[] {
		return prepared([
			{ type: 'group', items: this.generalRows() },
			{ type: 'group', heading: t('set.providers'), items: this.providerRows() },
			{ type: 'group', heading: t('set.costsHeading'), items: this.costRows() },
			...this.targetFolderSections(),
			{ type: 'group', heading: t('set.testsHeading'), items: this.runLogRows() },
			...this.plugin.governance.settingsSections(() => this.redraw()),
			{ type: 'group', heading: t('set.advanced'), items: this.advancedRows() },
		]);
	}

	/** Only Obsidian 1.11 and 1.12 call this. */
	display(): void {
		this.drawAll();
	}

	private drawAll(): void {
		this.containerEl.empty();
		drawSections(this.containerEl, this.getSettingDefinitions());
	}

	private redraw(): void {
		if (requireApiVersion('1.13.0')) this.update();
		else this.drawAll();
	}

	private generalRows(): SettingsRow[] {
		const { settings } = this.plugin;
		return [
			{
				name: t('set.setup'),
				desc: t('set.setupDesc'),
				render: (row) => {
					row.addButton((btn) => btn.setButtonText(t('set.setupOpen')).onClick(() => this.plugin.openSetup()));
				},
			},
			{
				name: t('set.language'),
				desc: t('set.languageDesc'),
				render: (row) => {
					row.addDropdown((dropdown) => {
						dropdown.addOption('auto', t('set.languageAuto'));
						dropdown.addOption('en', 'English');
						dropdown.addOption('pt', 'Português (Brasil)');
						dropdown.setValue(settings.language ?? 'auto');
						dropdown.onChange(async (value) => {
							this.plugin.changeLanguage(value as LanguageChoice);
							await this.plugin.saveSettings();
							this.redraw();
						});
					});
				},
			},
			{
				name: t('set.root'),
				desc: t('set.rootDesc'),
				render: (row) => {
					row.addText((text) => {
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
							if (typed.trim() && folder) changeRootFolder(this.plugin, folder, () => this.redraw());
							else if (typed.trim()) new Notice(t('folder.invalid'));
						});
					});
				},
			},
		];
	}

	private providerRows(): SettingsRow[] {
		return [
			introRow(t('set.providersDesc')),
			...listProfiles(this.plugin.settings.providers).map((profile) => ({
				name: profile.name,
				desc: this.describeProvider(profile),
				render: (row: Setting) => this.renderProvider(row, profile),
			})),
			{
				name: t('provider.add'),
				render: (row) => {
					row.addButton((btn) =>
						btn.setButtonText(t('provider.add')).onClick(() => {
							new ProviderFormModal(this.app, undefined, (form) => void this.addProvider(form)).open();
						})
					);
				},
			},
		];
	}

	/** A key saved by 1.0 on another computer: present, but unreadable here. */
	private hasUnreadableKey({ id }: ProviderProfile): boolean {
		const { settings } = this.plugin;
		return settings.providerKeys[id] !== undefined && peekProviderKey(this.app, settings, id) === null;
	}

	private describeProvider(profile: ProviderProfile): string | undefined {
		const { name, baseUrl } = profile;
		if (!isApproved(this.plugin.settings, profile)) return t('provider.notApproved', { address: baseUrl ?? '' });
		return this.hasUnreadableKey(profile) ? t('set.legacyKey', { provider: name }) : baseUrl;
	}

	private renderProvider(row: Setting, profile: ProviderProfile): void {
		const { settings } = this.plugin;
		const { id, name, baseUrl } = profile;
		row.settingEl.addClass('studio-provider');

		if (!isApproved(settings, profile)) {
			row.addButton((btn) =>
				btn.setButtonText(t('provider.approve')).onClick(async () => {
					approveServer(settings, profile);
					await this.plugin.saveSettings();
					this.redraw();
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
			const status = row.descEl.createDiv({ cls: 'studio-provider-status' });
			row.addButton((btn) =>
				btn.setButtonText(t('provider.test')).onClick(async () => {
					btn.setDisabled(true);
					status.removeClass('is-error');
					status.setText(t('provider.testing'));
					const result = await testProfile(this.app, settings, this.plugin.modelCatalog, profile);
					status.setText(result.text);
					status.toggleClass('is-error', !result.ok);
					btn.setDisabled(false);
				})
			);
			if (this.hasUnreadableKey(profile)) {
				row.addExtraButton((btn) =>
					btn
						.setIcon('trash')
						.setTooltip(t('set.removeKey'))
						.onClick(async () => {
							delete settings.providerKeys[id];
							await this.plugin.saveSettings();
							this.redraw();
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

	private async addProvider(form: ProviderForm): Promise<void> {
		addProfile(this.plugin.settings, form);
		await this.plugin.saveSettings();
		this.redraw();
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
		this.redraw();
	}

	private async removeProvider(id: string): Promise<void> {
		const { settings } = this.plugin;
		settings.providers = (settings.providers ?? []).filter((profile) => profile.id !== id);
		const { [id]: _removed, ...bindings } = settings.providerBindings ?? {};
		settings.providerBindings = bindings;
		await this.plugin.saveSettings();
		this.redraw();
	}

	private advancedRows(): SettingsRow[] {
		const { settings } = this.plugin;
		return [
			this.numberRow('requestTimeoutMinutes', {
				name: t('set.timeout'),
				desc: t('set.timeoutDesc', { default: DEFAULT_TIMEOUT_MINUTES }),
				placeholder: DEFAULT_TIMEOUT_MINUTES,
				max: 120,
			}),
			this.numberRow('maxOutputTokens', {
				name: t('set.maxTokens'),
				desc: t('set.maxTokensDesc', { default: DEFAULT_MAX_OUTPUT_TOKENS }),
				placeholder: DEFAULT_MAX_OUTPUT_TOKENS,
				max: 1_000_000,
			}),
			...this.changelogRows(),
			{
				name: t('set.noteLanguage'),
				desc: t('set.noteLanguageDesc'),
				render: (row) => {
					row.addDropdown((dropdown) => {
						dropdown.addOption('en', 'English (description, destinations)');
						dropdown.addOption('pt', 'Português (descricao, destinos)');
						dropdown.setValue(settings.noteLanguage);
						dropdown.onChange(async (value) => {
							settings.noteLanguage = value === 'pt' ? 'pt' : 'en';
							this.plugin.applyNoteFormat(settings);
							await this.plugin.saveSettings();
						});
					});
				},
			},
		];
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
	private changelogRows(): SettingsRow[] {
		return [
			{
				name: t('set.changelogTarget'),
				desc: t('set.changelogTargetDesc'),
				render: (row) => {
					row.addDropdown((dropdown) => {
						dropdown.addOption('note', t('set.changelogNote'));
						dropdown.addOption('external', t('set.changelogExternal'));
						dropdown.setValue(this.plugin.settings.changelogTarget);
						dropdown.onChange(async (value) => {
							this.plugin.settings.changelogTarget = value === 'external' ? 'external' : 'note';
							await this.plugin.saveSettings();
						});
					});
				},
			},
			{
				name: t('set.changelogFolder'),
				desc: t('set.changelogFolderDesc'),
				render: (row) => {
					const statusEl = row.descEl.createDiv({ cls: 'studio-changelog-folder-status' });
					const renderStatus = (folder: string): void => {
						const exists = this.app.vault.getAbstractFileByPath(folder) !== null;
						statusEl.setText(t(exists ? 'set.changelogFolderFound' : 'set.changelogFolderNew', { folder }));
					};
					renderStatus(this.plugin.settings.changelogFolder);
					row.addText((text) => {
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
				},
			},
		];
	}

	private runLogRows(): SettingsRow[] {
		const { settings } = this.plugin;
		return [
			{
				name: t('set.recordRuns'),
				desc: t('set.recordRunsDesc', { folder: runsFolder() }),
				render: (row) => {
					row.addToggle((toggle) =>
						toggle.setValue(settings.recordRuns === true).onChange(async (on) => {
							settings.recordRuns = on;
							await this.plugin.saveSettings();
						})
					);
				},
			},
			{
				name: t('set.metricsOnly'),
				desc: t('set.metricsOnlyDesc'),
				render: (row) => {
					row.addToggle((toggle) =>
						toggle.setValue(settings.metricsOnly === true).onChange(async (on) => {
							settings.metricsOnly = on;
							await this.plugin.saveSettings();
						})
					);
				},
			},
		];
	}

	private costRows(): SettingsRow[] {
		const { settings } = this.plugin;
		const { today, month } = spent(this.app);
		const list = readPriceList(this.app);
		return [
			{
				name: t('set.sensitive'),
				desc: t('set.sensitiveDesc'),
				render: (row) => {
					row.addDropdown((dropdown) => {
						for (const mode of SENSITIVE_DATA_MODES) dropdown.addOption(mode, t(`set.sensitive.${mode}`));
						dropdown.setValue(settings.sensitiveData ?? 'ask').onChange(async (value) => {
							settings.sensitiveData = SENSITIVE_DATA_MODES.find((mode) => mode === value);
							await this.plugin.saveSettings();
						});
					});
				},
			},
			{
				name: t('set.privateFolders'),
				desc: t('set.privateFoldersDesc'),
				render: (row) => {
					row.addTextArea((text) =>
						text.setValue(settings.privateFolders ?? '').onChange(async (value) => {
							settings.privateFolders = value;
							await this.plugin.saveSettings();
						})
					);
				},
			},
			{
				name: t('set.privateTags'),
				desc: t('set.privateTagsDesc'),
				render: (row) => {
					row.addText((text) =>
						text.setValue(settings.privateTags ?? '').onChange(async (value) => {
							settings.privateTags = value;
							await this.plugin.saveSettings();
						})
					);
				},
			},
			this.limitRow('dailyLimitUsd', t('set.dailyLimit'), t('set.dailyLimitDesc', { spent: money(today) })),
			this.limitRow('monthlyLimitUsd', t('set.monthlyLimit'), t('set.monthlyLimitDesc', { spent: money(month) })),
			{
				name: t('set.priceList'),
				desc: list
					? t('set.priceListDate', {
							count: Object.keys(list.prices).length,
							date: new Date(list.updatedAt).toLocaleDateString(),
						})
					: t('set.priceListNone'),
				render: (row) => {
					row.addButton((btn) =>
						btn.setButtonText(t('set.priceUpdate')).onClick(async () => {
							btn.setDisabled(true);
							try {
								new Notice(t('set.priceUpdated', { count: await updatePriceList(this.app) }));
								this.redraw();
							} catch (error) {
								new Notice(t('set.priceFailed', { error: errorText(error) }));
								btn.setDisabled(false);
							}
						})
					);
				},
			},
			{
				name: t('set.prices'),
				desc: t('set.pricesDesc'),
				render: (row) => {
					row.addTextArea((text) => {
						text.setPlaceholder('model-id: 1.50 / 6.00');
						text.setValue(settings.modelPrices ?? '');
						text.inputEl.addEventListener('blur', () => {
							settings.modelPrices = text.getValue().trim();
							void this.plugin.saveSettings();
							const { invalid } = parsePrices(settings.modelPrices);
							if (invalid.length > 0) new Notice(t('set.pricesInvalid', { lines: invalid.join('\n') }));
						});
					});
				},
			},
		];
	}

	private limitRow(key: 'dailyLimitUsd' | 'monthlyLimitUsd', name: string, desc: string): SettingsRow {
		const { settings } = this.plugin;
		return {
			name,
			desc,
			render: (row) => {
				row.addText((text) => {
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
			},
		};
	}

	/** A positive whole number; empty means "use the default". Invalid text goes back to the saved value on blur. */
	private numberRow(
		key: 'requestTimeoutMinutes' | 'maxOutputTokens',
		options: { name: string; desc: string; placeholder: number; max: number }
	): SettingsRow {
		const { settings } = this.plugin;
		return {
			name: options.name,
			desc: options.desc,
			render: (row) => {
				row.addText((text) => {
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
			},
		};
	}

	/**
	 * One folder per target, with an in-place status. Desktop only: there is no
	 * `fs` on mobile to check or use the paths.
	 *
	 * Saves on `blur`, not on every keystroke, so half-typed paths are never
	 * stored. The status is feedback, never authority: the sync runs the same
	 * check again, because a folder can disappear in between.
	 */
	private targetFolderSections(): SettingsSection[] {
		if (!Platform.isDesktopApp) return [];
		const items = TARGETS.map((target) => ({
			name: target.label,
			desc: t('set.folderDesc', { example: target.folderExample }),
			render: (row: Setting) => this.renderTargetFolder(row, target),
		}));
		return [{ type: 'group', heading: t('set.foldersHeading'), items: [introRow(t('set.foldersDesc')), ...items] }];
	}

	private renderTargetFolder(row: Setting, { id, folderExample }: (typeof TARGETS)[number]): void {
		const { settings } = this.plugin;
		const suggested = suggestFolder(settings, id);
		if (suggested) {
			row.addButton((btn) =>
				btn
					.setButtonText(t('set.useFolder'))
					.setTooltip(suggested)
					.onClick(async () => {
						setFolder(settings, id, suggested);
						await this.plugin.saveSettings();
						this.redraw();
					})
			);
		}
		const statusEl = row.descEl.createDiv({ cls: 'studio-sync-folder-status' });
		const renderStatus = (folder: string): void => {
			const check = checkSyncFolder(folder);
			const key = check.ok ? 'folderFound' : FOLDER_PROBLEM_KEYS[check.reason];
			const { adapter } = this.app.vault;
			const inVault = check.ok && adapter instanceof FileSystemAdapter && isVisibleIn(adapter.getBasePath(), check.folder);
			const status = t(`set.${key}`, { folder: check.folder });
			statusEl.setText(inVault ? `${status}. ${t('set.folderInVault')}` : status);
			statusEl.toggleClass('is-error', inVault || (!check.ok && check.reason !== 'not-configured'));
		};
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
		renderStatus(folderOf(settings, id));
	}
}
