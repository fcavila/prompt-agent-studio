import { App, Modal, Notice, Platform, Plugin, Setting, TFile } from 'obsidian';
import type { Command } from 'obsidian';
import { slugify } from './storage/slugify';
import {
	AgentPlatform,
	buildInstructionsFrontmatter,
	buildPromptFrontmatter,
	buildSkillFrontmatter,
} from './storage/frontmatterSchema';
import { VaultStorage } from './storage/vaultStorage';
import { generateExampleBase } from './bases/exampleBase';
import { LANGUAGE_CHOICES, currentLanguage, errorText, setLanguage, t } from './i18n';
import type { LanguageChoice, MessageKey } from './i18n';
import { ModelCatalog } from './providers/models';
import { LEGACY_CUSTOM_ID, LEGACY_CUSTOM_NAME, findProfile, listProfiles, providerName, readProfiles } from './providers/profiles';
import { timeoutMinutes } from './runs/executeRun';
import { readModelChoice, writeModelChoice } from './runs/modelChoice';
import type { ProviderModelChoice } from './runs/modelChoice';
import { clearInterruptedRuns } from './runs/responseSection';
import { legacyCustomAddress, loadDeviceState, saveDeviceState, withoutDeviceState } from './settings/deviceState';
import { approveServer, getProviderAccess, migrateLegacyKeys, peekProviderKey } from './settings/providerKeys';
import type { PluginSettings } from './settings/settingsSchema';
import { CHANGELOG_TARGETS, DEFAULT_SETTINGS, SENSITIVE_DATA_MODES } from './settings/settingsSchema';
import {
	DEFAULT_ROOT_FOLDER,
	LEGACY_ROOT_FOLDER,
	changelogsFolder,
	cleanRootFolder,
	exportsFolder,
	libraryBasePath,
	rootFolder,
	setNoteFormat,
	studioFolder,
} from './storage/paths';
import type { NoteLanguage } from './storage/paths';
import { writeProperty } from './storage/properties';
import { readNote } from './storage/readNote';
import StudioSettingTab from './settings/StudioSettingTab';
import { runPrompt } from './commands/runPrompt';
import { readSelection, runOnSelection } from './commands/runOnSelection';
import type { TextSelection } from './commands/runOnSelection';
import { TestIndex } from './evals/testState';
import type { TestState } from './evals/testState';
import { ProviderModelModal } from './commands/ProviderModelModal';
import { PromptIndex } from './search/promptIndex';
import { PromptSearchModal } from './commands/PromptSearchModal';
import { backfillCategory } from './migrations/backfillCategory';
import { copyPrompt } from './commands/copyPrompt';
import { VariableFillModal } from './commands/VariableFillModal';
import { AgentCreationModal } from './commands/AgentCreationModal';
import { createAgentNote } from './commands/createAgentNote';
import { adoptAgentNote } from './commands/adoptAgentNote';
import { FileHistory, openCopyStore } from './sync/fileHistory';
import { HistoryModal } from './sync/HistoryModal';
import { SyncPreviewModal } from './sync/SyncPreviewModal';
import { DestinationsModal, InstructionFilesModal } from './commands/DestinationsModal';
import { ImportModal } from './commands/ImportModal';
import { Lab } from './lab/lab';
import { contextValues, readLinkedNotes } from './lab/noteContext';
import { lastValues, moveLastValues, rememberValues } from './prompts/lastValues';
import { CONTEXT_VARIABLES } from './prompts/variables';
import { movePrivateFolder } from './privacy/privateNotes';
import { updateNoteReferences } from './versions/snapshots';
import { SetupModal } from './setup/SetupModal';
import { ItemFormModal } from './commands/ItemFormModal';
import { setGate } from './gate';
import { Governance, readGovernanceSettings } from './governance';
import { exportPromptAsFile, exportPromptAsSkill } from './commands/exportPrompt';
import { loadLibrary, noteTypeOf } from './library/library';
import { checkNote } from './quality/checkNote';
import { importItems, scanForImport } from './targets/importItems';
import type { ImportCandidate } from './targets/importItems';
import { strictName } from './targets/names';
import { noteKind, readNoteSource } from './targets/noteSource';
import { destinationsOf } from './targets/registry';
import { runSync } from './targets/applySync';
import { instructionFilesOf } from './targets/planInstructions';
import { moveNoteState } from './targets/targetState';
import { ChangeModal, IssuesModal } from './views/InfoModals';
import { STUDIO_VIEW_TYPE, StudioView } from './views/StudioView';
import type { CreatableType } from './views/StudioView';
import type { OpenFillModal } from './prompts/variables';
import { createChangelogRecorder } from './changelog/changelogListener';
import type { ChangelogRecorder } from './changelog/changelogListener';
import { PLAYGROUND_FENCE_LANGUAGE } from './playground/playgroundFence';
import { PlaygroundWidget } from './playground/PlaygroundWidget';

/** Only asks the store once a day; this is how often it looks at the clock. */
const LICENSE_CHECK_MS = 60 * 60 * 1000;

type CommandAction = Pick<Command, 'callback' | 'checkCallback' | 'editorCallback'>;

/** Minimal modal collecting a note title — the simplest input UI acceptable this phase. */
class PromptTitleModal extends Modal {
	private title = '';

	constructor(
		app: App,
		private onSubmit: (title: string) => void
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: t('cmd.createPrompt') });

		new Setting(contentEl).setName(t('ui.title')).addText((text) =>
			text.onChange((value) => {
				this.title = value;
			})
		);

		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText(t('ui.create'))
				.setCta()
				.onClick(() => {
					this.close();
					this.onSubmit(this.title);
				})
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/**
 * Prompt and Agent Studio — plugin entry point.
 *
 * Registers the `Create Prompt Note` command (command → slugify →
 * VaultStorage → processFrontMatter end-to-end) and the `Create Agent Note`
 * command, which now (Phase 6) opens the guided three-field
 * `AgentCreationModal` wizard and delegates the write path to the
 * `createAgentNote()` orchestrator — producing a structured, anchor-sectioned
 * note (D-06/D-07) instead of the Phase 1 placeholder title+platform modal.
 * Ships the example `.base` file (D-11) on load. Changelog-tracking UI still
 * doesn't exist — later in Phase 6.
 */
export default class PromptAgentStudioPlugin extends Plugin {
	vaultStorage!: VaultStorage;
	private fileHistory!: FileHistory;
	private promptIndex!: PromptIndex;
	private changelogRecorder!: ChangelogRecorder;
	modelCatalog!: ModelCatalog;
	private lab!: Lab;
	readonly governance = new Governance({
		app: this.app,
		getVaultStorage: () => this.vaultStorage,
		syncNote: (file) => this.syncNotes([file]),
		refreshPanel: () => this.refreshPanel(),
		getPluginSettings: () => this.settings,
		pickModel: () => this.pickModel(),
		getSettings: () => this.settings.governance ?? readGovernanceSettings(undefined),
		saveSettings: async (governance) => {
			this.settings.governance = governance;
			await this.saveSettings();
		},
	});
	/** The last note opened that is not a prompt: what `{{note}}` means while the prompt itself is open. */
	private lastNote: TFile | null = null;
	settings!: PluginSettings;
	private commands: Array<{ id: string; name: MessageKey; action: CommandAction }> = [];
	private ribbonIcon?: HTMLElement;

	async onload() {
		this.vaultStorage = new VaultStorage(this.app);
		this.fileHistory = new FileHistory(openCopyStore(this.app));
		this.changelogRecorder = createChangelogRecorder({
			app: this.app,
			vaultStorage: this.vaultStorage,
			// Getter, not value: the recorder is created before loadSettings()
			// resolves, and a settings-tab change must apply without a reload.
			getSettings: () => this.settings,
		});
		await this.loadSettings();
		this.modelCatalog = new ModelCatalog(
			this.app,
			(provider) => {
				const profile = findProfile(this.settings.providers, provider);
				// Asking for a list is not the moment to complain about a missing key.
				if (!profile || (!profile.baseUrl && !peekProviderKey(this.app, this.settings, provider))) return null;
				const access = getProviderAccess(this.app, this.settings, provider);
				return access.ok ? access : null;
			}
		);
		this.lab = new Lab({
			app: this.app,
			vaultStorage: this.vaultStorage,
			getSettings: () => this.settings,
			saveSettings: () => this.saveSettings(),
			pickModel: () => this.pickModel(),
			openNote: (file) => this.openNote(file),
		});
		this.addSettingTab(new StudioSettingTab(this.app, this));

		this.registerCommand('create-prompt-note', 'cmd.createPrompt', {
			callback: () => this.createNote('prompt'),
		});

		this.registerCommand('create-agent-note', 'cmd.createAgent', {
			callback: () => this.createNote('agent'),
		});

		this.registerCommand('adopt-agent-note', 'cmd.adopt', {
			callback: () => {
				void this.adoptActiveAgentNote();
			},
		});

		this.registerCommand('sync-claude-code-agent', 'cmd.sync', {
			callback: () => {
				void this.withActiveFile('guard.openSyncable', (file) => this.syncNotes([file]));
			},
		});

		this.registerLibraryCommands();

		setGate(this.governance);
		this.registerGovernanceCommands();

		this.registerCommand('run-on-selection', 'cmd.runOnSelection', {
			editorCallback: (editor, view) => this.pickPromptFor(readSelection(editor, view)),
		});
		this.registerEvent(
			this.app.workspace.on('editor-menu', (menu, editor, view) => {
				const selection = readSelection(editor, view);
				if (!selection) return;
				menu.addItem((item) =>
					item
						.setTitle(t('cmd.runOnSelection'))
						.setIcon('play')
						.onClick(() => this.pickPromptFor(selection))
				);
			})
		);

		// The only icon: everything else starts from the panel or a command.
		this.ribbonIcon = this.addRibbonIcon('library', t('cmd.panel'), () => void this.openPanel());

		this.registerCommand('run-prompt', 'cmd.run', {
			callback: () => {
				void this.runActivePrompt();
			},
		});

		this.registerCommand('change-model', 'cmd.changeModel', {
			callback: () => {
				this.changeActiveNoteModel().catch((error) =>
					new Notice(t('run.unexpected', { error: errorText(error) }))
				);
			},
		});

		this.registerCommand('search-prompts', 'cmd.search', {
			callback: () => {
				this.openPromptSearch();
			},
		});

		this.registerCommand('copy-prompt', 'cmd.copy', {
			callback: () => {
				void this.copyActivePrompt();
			},
		});

		// Phase 7 (D-01, 07-RESEARCH.md Pattern 1): registered in onload()'s
		// direct body, deliberately NOT deferred behind the workspace-ready
		// gate further below — unlike the index/changelog bootstrap, this
		// registration itself never touches the vault or metadataCache. It
		// only resolves the TFile (and reads frontmatter/metadata) lazily,
		// inside the handler, at the moment a block actually renders — and a
		// note can only be rendering if it's already open, which means it's
		// already indexed (entries [04-08]/[04-06] in STATE.md's Accumulated
		// Context).
		this.registerMarkdownCodeBlockProcessor(PLAYGROUND_FENCE_LANGUAGE, (source, el, ctx) => {
			const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
			if (!(file instanceof TFile)) return; // note renamed/moved between parse and render — defensive
			const widget = new PlaygroundWidget(el, {
				app: this.app,
				vaultStorage: this.vaultStorage,
				settings: this.settings,
				file,
				sourcePath: ctx.sourcePath,
				source,
				openModal: () => this.pickModel(),
			});
			ctx.addChild(widget);
			widget.render();
		});

		// Built synchronously here (Pitfall 1) — never rebuilt inside
		// PromptSearchModal.onOpen(). Must exist synchronously because the
		// `search-prompts` command above is already
		// registered at this point and the user can trigger them before
		// layout-ready; in that window the modal must open against an empty
		// index (degraded, transitory), never crash on an undefined field
		// (T-04-15).
		this.promptIndex = new PromptIndex(this.app);

		// G-04-3: the D-06 migration, the initial index build, and the three
		// incremental-index listeners are deferred as ONE unit to
		// workspace.onLayoutReady(), because onload() itself can run before
		// Obsidian's metadataCache has finished indexing the vault on a cold
		// start. isPromptFile() (index) and backfillCategory()'s filter both
		// read metadataCache.getFileCache(), which returns null for nearly
		// every file at that instant — running any of these three steps
		// earlier reintroduces an index that is born empty after every
		// restart (this is the whole defect). This deferral is the fix, not
		// a load-time optimization: moving any of the three steps back into
		// onload()'s direct body reopens G-04-3. onLayoutReady() fires
		// immediately if the layout is already ready, so a plugin reload
		// with the app already open still runs the bootstrap right away.
		// The two orders that mattered before this change still matter
		// after it, unchanged, inside initializePromptIndex(): migration
		// before build (Pitfall 3), listeners after build (Pattern 3).
		//
		// 06-07 gap closure (WR-01/IN-03, 06-VERIFICATION.md truth 3): the
		// modify-listener registration below is now the FIRST statement
		// inside this same deferred callback, for two reasons:
		//   (a) it joins the other three vault/metadataCache listeners
		//       (delete/rename/changed, registered inside
		//       initializePromptIndex() below) so all four are born at the
		//       same instant of the plugin's lifecycle — resolving IN-03.
		//   (b) deferring the registration ALONE does not close the gap —
		//       see 06-07-PLAN.md's <gap_context> for the two-window
		//       analysis (W1 pre-layout-ready is accepted as uncovered
		//       since no workspace exists yet for a user to type into; W2
		//       post-layout-ready, with a per-file cache-miss, is the one
		//       that actually drops a real edit). The cache-miss policy in
		//       the handler body below is the half that fixes W2: it stops
		//       treating "the cache doesn't know yet" the same as "this
		//       isn't an agent note".
		this.app.workspace.onLayoutReady(() => {
			this.registerEvent(
				this.app.vault.on('modify', (file) => {
					// The public event signature delivers TAbstractFile, and
					// this listener fires for EVERY vault write, not just
					// agent notes — a much larger volume than the
					// delete/rename listeners below.
					if (!(file instanceof TFile)) return;

					// DL-02: three states, not two.
					const cache = this.app.metadataCache.getFileCache(file);
					if (cache === null) {
						// The cache hasn't processed this file at all yet — a
						// genuine cache-miss, not an authoritative "not an
						// agent". Never widen this beyond the extension
						// check: a non-md file could never be an agent note
						// regardless of cache state, so it's discarded
						// without ever reaching the recorder's own vault read.
						if (file.extension !== 'md') return;
					} else if (cache.frontmatter?.type !== 'agent') {
						// The cache DID process this file and either found no
						// frontmatter or a different `type` — an
						// authoritative "not an agent", same fast path as
						// before (no read).
						return;
					}
					this.changelogRecorder.schedule(file);
				})
			);

			this.registerEvent(this.app.workspace.on('file-open', (file) => this.onNoteOpened(file)));
			// The note already on screen never fires `file-open`.
			this.onNoteOpened(this.app.workspace.getActiveFile());

			this.initializePromptIndex().catch((error) =>
				console.error('Prompt and Agent Studio: index bootstrap failed', error)
			);

			if (this.governance.seller) {
				void this.governance.refresh();
				this.registerInterval(window.setInterval(() => void this.governance.refresh(), LICENSE_CHECK_MS));
			}

			// 04-08 gap closure (G-04-1 root cause): moved here, as the LAST
			// statement of this callback, from being the last statement of
			// onload()'s own direct body. The two bootstrap jobs in this
			// callback are independent: shipExampleBase() writes
			// the library Base, a non-markdown file,
			// so it can never enter the promptIndex (buildInitial() only
			// walks getMarkdownFiles()), can never be selected by
			// backfillCategory(), and is discarded by the modify listener's
			// own extension check above. Chaining it behind
			// initializePromptIndex() would delay a convenience write behind
			// a potentially long-running vault migration for no ordering
			// benefit, and would couple two failure domains that never
			// touch. Running it last in this same callback lets the index
			// bootstrap — what the user actually sees — take the first turn
			// of the event loop.
			//
			// This also closes the other half of the file-level defect:
			// shipExampleBase() has TWO index-dependent reads — the guard
			// inside ensureFolder() (hardened in Task 1) and its own
			// getAbstractFileByPath(libraryBasePath()) guard, which has the
			// same failure mode one level further and can't be hardened the
			// same way without restructuring the write. Deferring to
			// layout-ready resolves this second one too, because by then the
			// index is already populated. Same defect class as G-04-3 —
			// plan 04-06 deferred the migration/build/listeners for the same
			// cold-start-index reason but left this call site behind.
			//
			// Fire-and-forget with containment: a best-effort convenience
			// write must never be able to take onload() down a second time,
			// even for a failure this path doesn't yet know about.
			if (this.settings.setupDone) this.shipBase();
			else this.openSetup();
		});
	}

	/**
	 * G-04-3 bootstrap, invoked only from the workspace.onLayoutReady()
	 * callback scheduled in onload() — never call this directly from
	 * onload()'s own body. Strict sequential order, each step awaited
	 * before the next runs:
	 *
	 *   (a) D-06 migration — backfillCategory() selects notes via the same
	 *       metadataCache.getFileCache() the index depends on, so it must
	 *       also wait for layout-ready. The completion flag is set only
	 *       after its loop resolves (Pitfall 4) — otherwise a cold start
	 *       would mark the migration complete without having migrated a
	 *       single note, permanently (the flag doesn't self-correct).
	 *   (b) buildInitial() — same metadataCache dependency as (a); must run
	 *       after the migration so it indexes already-backfilled notes.
	 *   (c) the three incremental-index registerEvent() listeners — held
	 *       back until buildInitial() resolves so no vault event races the
	 *       initial build (RESEARCH.md Pattern 3).
	 */
	private async initializePromptIndex(): Promise<void> {
		// D-06 migration MUST complete (loop fully drained, flag set) before the
		// index below reads frontmatter — otherwise pre-existing notes would be
		// indexed with category: undefined until their next metadataCache change
		// event (RESEARCH.md Pitfall 3). Sequenced here in the same await-chain,
		// never fired in parallel with `void`. The flag is set only AFTER
		// backfillCategory's loop resolves (Pitfall 4 — resumable if interrupted).
		if (!this.settings.categoryMigrationComplete) {
			await backfillCategory(this.app, this.vaultStorage);
			this.settings.categoryMigrationComplete = true;
			await this.saveSettings();
		}

		await this.promptIndex.buildInitial();

		// Plan 04-04: incremental index maintenance -- registerEvent() releases
		// these listeners automatically on unload (no manual cleanup needed in
		// onunload()). Registered after buildInitial() so no event races the
		// initial build (RESEARCH.md Pattern 3). WR-01 (04-REVIEW.md): a bare
		// `void` discards the rejection too — every upsert() gets a .catch()
		// so a failed cachedRead never becomes an unhandled promise rejection.
		this.registerEvent(
			this.app.metadataCache.on('changed', (file) => {
				this.promptIndex
					.upsert(file)
					.catch((error) => console.error('Prompt and Agent Studio: index upsert failed', error));
			})
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				this.promptIndex.remove(file.path);
				this.changelogRecorder.forgetPath(file.path);
			})
		);
		this.registerEvent(
			// 06-09 gap closure (CR-01, 06-VERIFICATION.md): unlike the delete
			// handler above, a rename is not a discard — the changelog recorder
			// migrates its per-path state and drains any pending edit instead
			// of dropping it.
			this.app.vault.on('rename', (file, oldPath) => {
				this.promptIndex.remove(oldPath);
				this.changelogRecorder.renamePath(oldPath, file as TFile);
				this.moveSyncState(oldPath, file.path);
				moveLastValues(this.app, oldPath, file.path);
				const privateFolders = movePrivateFolder(this.settings.privateFolders, oldPath, file.path);
				if (privateFolders !== undefined) {
					this.settings.privateFolders = privateFolders;
					void this.saveSettings();
				}
				updateNoteReferences({ app: this.app, vaultStorage: this.vaultStorage }, oldPath, file.path).catch((error) =>
					console.error('Prompt and Agent Studio: could not update notes that point to the renamed one', error)
				);
				this.promptIndex
					.upsert(file as TFile)
					.catch((error) => console.error('Prompt and Agent Studio: index upsert failed', error));
			})
		);
	}

	/**
	 * D-14: fires any changelog write still pending in the debounce window at
	 * unload time — a best-effort guarantee, not a strong one: a crash never
	 * calls onunload() at all, but a normal disable/reload/quit does.
	 * Optional chaining guards the case where onload() failed before
	 * changelogRecorder was ever assigned.
	 */
	onunload() {
		this.changelogRecorder?.flushPending();
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<PluginSettings> | null;
		setLanguage(LANGUAGE_CHOICES.find((choice) => choice === loaded?.language) ?? 'auto');
		const categoryMigrationComplete = loaded?.categoryMigrationComplete ?? false;
		const format = await this.noteFormatOf(loaded);
		this.applyNoteFormat(format);
		this.settings = {
			// Copied, so settings never share identity with what `loadData` returned.
			providerKeys: { ...loaded?.providerKeys },
			categoryMigrationComplete,
			...loadDeviceState(this.app, loaded),
			language: LANGUAGE_CHOICES.find((choice) => choice === loaded?.language),
			...format,
			providers: readProfiles(loaded?.providers),
			requestTimeoutMinutes: loaded?.requestTimeoutMinutes,
			maxOutputTokens: loaded?.maxOutputTokens,
			modelPrices: loaded?.modelPrices,
			sensitiveData: SENSITIVE_DATA_MODES.find((mode) => mode === loaded?.sensitiveData),
			privateFolders: loaded?.privateFolders,
			privateTags: loaded?.privateTags,
			dailyLimitUsd: loaded?.dailyLimitUsd,
			monthlyLimitUsd: loaded?.monthlyLimitUsd,
			metricsOnly: loaded?.metricsOnly,
			recordRuns: loaded?.recordRuns,
			governance: loaded?.governance && readGovernanceSettings(loaded.governance),
			setupDone: loaded?.setupDone ?? !(await this.isNewVault(loaded)),
			runsBaseShipped: loaded?.runsBaseShipped,
			// 1.0 had no flag; a finished migration means it already ran, and shipped the Base, in this vault.
			exampleBaseShipped: loaded?.exampleBaseShipped ?? categoryMigrationComplete,
			// Unknown/absent values fall back to the defaults: 'note', and the default
			// folder for an empty or missing string.
			changelogTarget: CHANGELOG_TARGETS.includes(loaded?.changelogTarget as never)
				? (loaded?.changelogTarget as PluginSettings['changelogTarget'])
				: DEFAULT_SETTINGS.changelogTarget,
			changelogFolder: loaded?.changelogFolder?.trim() || changelogsFolder(),
		};

		const keysMoved = migrateLegacyKeys(this.app, this.settings);
		const hasDeviceDataInSync =
			loaded !== null && ('claudeCodeSyncFolder' in loaded || 'claudeCodeSyncMarks' in loaded);
		const serverMoved = this.adoptLegacyServer();
		if (keysMoved || hasDeviceDataInSync || serverMoved || loaded?.rootFolder !== format.rootFolder) await this.saveSettings();
	}

	/**
	 * Installs older than 2.2 have no such settings: everything they wrote is
	 * in Portuguese under the old folder, and stays so. The folder is also
	 * recognized when the plugin was reinstalled and its settings are gone.
	 */
	private async noteFormatOf(
		loaded: Partial<PluginSettings> | null
	): Promise<{ rootFolder: string; noteLanguage: NoteLanguage }> {
		const { rootFolder: savedFolder, noteLanguage: saved } = loaded ?? {};
		const folder = typeof savedFolder === 'string' ? cleanRootFolder(savedFolder) : undefined;
		if (folder) return { rootFolder: folder, noteLanguage: saved === 'en' ? 'en' : 'pt' };
		if (!(await this.isNewVault(loaded))) {
			return { rootFolder: LEGACY_ROOT_FOLDER, noteLanguage: 'pt' };
		}
		return { rootFolder: DEFAULT_ROOT_FOLDER, noteLanguage: currentLanguage() };
	}

	private async isNewVault(loaded: Partial<PluginSettings> | null): Promise<boolean> {
		return !loaded && !(await this.app.vault.adapter.exists(`${LEGACY_ROOT_FOLDER}/Studio`));
	}

	applyNoteFormat(format: { rootFolder: string; noteLanguage: NoteLanguage }): void {
		setNoteFormat({ root: format.rootFolder, language: format.noteLanguage });
	}

	/** 2.0 and 2.1 had one extra server, known only to this device. It becomes a profile, already approved here. */
	private adoptLegacyServer(): boolean {
		const baseUrl = legacyCustomAddress(this.app);
		if (!baseUrl) return false;
		const providers = this.settings.providers ?? [];
		const known = findProfile(providers, LEGACY_CUSTOM_ID);
		const [profile] = readProfiles([{ id: LEGACY_CUSTOM_ID, name: LEGACY_CUSTOM_NAME, baseUrl }]);
		if (!profile) return false;
		// Another device may already have shared a different address; only this device's own one is approved.
		approveServer(this.settings, profile);
		if (!known) this.settings.providers = [...providers, profile];
		return true;
	}

	async saveSettings(): Promise<void> {
		saveDeviceState(this.app, this.settings);
		await this.saveData(withoutDeviceState(this.settings));
	}

	private onNoteOpened(file: TFile | null): void {
		if (file?.extension !== 'md') return;
		this.prepareNote(file).catch((error) =>
			console.error('Prompt and Agent Studio: could not prepare the opened note', error)
		);
	}

	private async prepareNote(file: TFile): Promise<void> {
		// Right after startup the cache may not know the note yet; then the note itself decides.
		const cache = this.app.metadataCache.getFileCache(file);
		const type: unknown = cache
			? cache.frontmatter?.type
			: readNote(await this.app.vault.cachedRead(file)).frontmatter.type;
		if (type === 'prompt') await this.closeInterruptedRuns(file);
		else this.lastNote = file;
		if (type === 'agent') await this.changelogRecorder.seed(file);
	}

	/** Closes "Running..." entries whose run can no longer finish. The extra minute covers a run timing out right now. */
	private async closeInterruptedRuns(file: TFile): Promise<void> {
		const clear = (raw: string) => clearInterruptedRuns(raw, (timeoutMinutes(this.settings) + 1) * 60_000);
		const raw = await this.app.vault.cachedRead(file);
		if (clear(raw) !== raw) await this.vaultStorage.editContent(file, clear);
	}

	/** Without this, a renamed note would look like one that was never synced. */
	private moveSyncState(oldPath: string, newPath: string): void {
		if (!moveNoteState(this.settings, oldPath, newPath)) return;
		this.saveSettings().catch((error) =>
			console.error('Prompt and Agent Studio: could not save the sync state', error)
		);
	}

	private pickModel(initial?: ProviderModelChoice): Promise<ProviderModelChoice | undefined> {
		return new Promise((resolve) => {
			new ProviderModelModal(this.app, resolve, {
				profiles: listProfiles(this.settings.providers),
				initial,
				loadModels: (profile) => this.modelCatalog.list(profile),
			}).open();
		});
	}

	private async changeActiveNoteModel(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		const frontmatter = file?.extension === 'md' ? readNote(await this.app.vault.read(file)).frontmatter : {};
		if (!file || (frontmatter.type !== 'prompt' && frontmatter.type !== 'agent')) {
			new Notice(t('guard.openPromptOrAgent'));
			return;
		}
		const choice = await this.pickModel(readModelChoice(frontmatter, this.settings));
		if (!choice) return;
		await this.vaultStorage.updateFrontMatter(file, (fm) => writeModelChoice(fm, choice));
		new Notice(t('model.changed', { provider: providerName(this.settings.providers, choice.provider), model: choice.model }));
	}

	private async createPromptNote(title: string): Promise<void> {
		const slug = slugify(title);
		if (!slug) {
			new Notice(t('create.promptEmptySlug'));
			return;
		}

		let file;
		try {
			file = await this.vaultStorage.createNote(
				studioFolder(),
				slug,
				'',
				buildPromptFrontmatter
			);
		} catch (error) {
			new Notice(t('create.promptFailed', { error: errorText(error) }));
			return;
		}

		try {
			await this.app.workspace.getLeaf(false).openFile(file);
		} catch (error) {
			new Notice(t('create.openFailed', { error: errorText(error) }));
		}
	}

	/**
	 * Callback injected into `AgentCreationModal` (D-05): delegates the
	 * slug/collision/write logic to the Modal-free `createAgentNote()`
	 * orchestrator, which has already emitted a Notice on any failure. On
	 * success, opens the new file (mirroring `createPromptNote()`'s own
	 * open-with-Notice-on-failure fallback) and returns `true` so the modal
	 * closes; on failure returns `false` so the modal stays open with the
	 * entered values intact.
	 */
	private async handleCreateAgent(title: string, platform: AgentPlatform, description: string): Promise<boolean> {
		const result = await createAgentNote({
			app: this.app,
			vaultStorage: this.vaultStorage,
			folder: studioFolder(),
			title,
			platform,
			description,
		});
		if (!result.ok) {
			return false;
		}

		try {
			await this.app.workspace.getLeaf(false).openFile(result.file);
		} catch (error) {
			new Notice(t('create.openFailed', { error: errorText(error) }));
		}
		return true;
	}

	/**
	 * D-09: the `adopt-agent-note` command's callback. Mirrors
	 * `runActivePrompt()`/`copyActivePrompt()`'s active-file guard verbatim,
	 * then delegates to the Modal-free `adoptAgentNote()` orchestrator, which
	 * has already emitted a Notice on every outcome (success or any of the
	 * three refusal reasons). No Modal, no confirmation dialog — the three
	 * refusal guards inside `adoptAgentNote()` are what stand in for a
	 * confirmation UX (06-06-PLAN.md `<decisions_locked_here>`).
	 */
	private async adoptActiveAgentNote(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice(t('guard.openAgent'));
			return;
		}

		try {
			await adoptAgentNote({ app: this.app, vaultStorage: this.vaultStorage, file });
		} catch (error) {
			new Notice(t('adopt.failed', { error: errorText(error) }));
		}
	}

	private registerCommand(id: string, name: MessageKey, action: CommandAction): void {
		this.commands.push({ id, name, action });
		this.addCommand({ id, name: t(name), ...action });
	}

	/** Everything already on screen follows at once. Shortcuts belong to the id, so they are kept. */
	changeLanguage(language: LanguageChoice): void {
		this.settings.language = language;
		setLanguage(language);
		for (const { id, name, action } of this.commands) {
			this.removeCommand(id);
			this.addCommand({ id, name: t(name), ...action });
		}
		this.ribbonIcon?.setAttribute('aria-label', t('cmd.panel'));
		for (const { view } of this.app.workspace.getLeavesOfType(STUDIO_VIEW_TYPE)) {
			if (view instanceof StudioView) view.draw();
		}
	}

	/** Asks for a title, and whatever else the type needs, then creates the note and opens it. */
	private createNote(type: CreatableType): void {
		const { app } = this;
		switch (type) {
			case 'prompt':
				new PromptTitleModal(app, (title) => void this.createPromptNote(title)).open();
				return;
			case 'agent':
				new AgentCreationModal(app, (title, platform, description) =>
					this.handleCreateAgent(title, platform, description)
				).open();
				return;
			case 'skill': {
				const options = { heading: t('cmd.createSkill'), title: {}, description: { hint: t('create.skillHint') } };
				new ItemFormModal(app, options, ({ title, description }) => {
					void this.createItemNote(title, () => buildSkillFrontmatter(description));
				}).open();
				return;
			}
			case 'instructions':
				new ItemFormModal(app, { heading: t('cmd.createInstructions'), title: {} }, ({ title }) => {
					void this.createItemNote(title, buildInstructionsFrontmatter);
				}).open();
		}
	}

	/** Without a note, runs the prompt on screen, or lets the user look for one. */
	private async runFromPanel(file?: TFile): Promise<void> {
		if (!file) {
			const active = this.app.workspace.getActiveFile();
			if (active && noteTypeOf(this.app, active) === 'prompt') await this.runActivePrompt();
			else this.openPromptSearch();
			return;
		}
		// The answer is written in the note, so it has to be on screen.
		await this.openNote(file);
		await this.runActivePrompt();
	}

	/** Not in the list of commands without a license, and most of them not while governance is off. */
	private registerGovernanceCommands(): void {
		const add = (id: string, name: MessageKey, isAvailable: () => boolean, run: () => void) =>
			this.registerCommand(id, name, {
				checkCallback: (checking) => {
					if (!isAvailable()) return false;
					if (!checking) run();
					return true;
				},
			});
		const { governance } = this;
		add('configure-governance', 'gov.configure', () => governance.isLicensed, () => governance.openForm());
		add('governance-record', 'cmd.record', () => governance.isActive, () => {
			void this.withActiveFile('rec.wrongType', (file) => governance.openRecord(file));
		});
		add('governance-approve', 'cmd.approve', () => governance.isActive, () => {
			void this.withActiveFile('rec.wrongType', (file) => governance.openApproval(file));
		});
		add('governance-check-history', 'cmd.checkHistory', () => governance.isActive, () => void governance.checkHistory());
		add('governance-report', 'cmd.report', () => governance.isActive, () => governance.openReport());
		add('governance-inventory', 'cmd.inventory', () => governance.isActive, () => void governance.openInventory());
	}

	/** Commands and panel for skills, instructions, destinations, import, quality and export. */
	private registerLibraryCommands(): void {
		const add = (id: string, name: MessageKey, callback: () => void) =>
			this.registerCommand(id, name, { callback });

		add('create-skill-note', 'cmd.createSkill', () => this.createNote('skill'));
		add('create-instructions-note', 'cmd.createInstructions', () => this.createNote('instructions'));
		add('choose-destinations', 'cmd.destinations', () => {
			void this.withActiveFile('guard.openSyncable', (file) => this.editDestinations(file));
		});
		add('import-from-disk', 'cmd.import', () => this.openImport());
		add('sync-all', 'cmd.syncAll', () => void this.syncAll());
		add('undo-sync', 'cmd.undoSync', () => this.openHistory());
		add('check-note', 'cmd.check', () => {
			void this.withActiveFile('guard.openCheckable', (file) => this.checkQuality(file));
		});
		add('export-prompt-file', 'cmd.exportFile', () => {
			void this.withActiveFile('guard.openPrompt', (file) => this.exportPrompt(file, 'file'));
		});
		add('export-prompt-skill', 'cmd.exportSkill', () => {
			void this.withActiveFile('guard.openPrompt', (file) => this.exportPrompt(file, 'skill'));
		});
		add('open-setup', 'cmd.setup', () => this.openSetup());
		add('open-panel', 'cmd.panel', () => void this.openPanel());
		add('save-version', 'cmd.saveVersion', () => {
			void this.withActiveFile('guard.openVersioned', (file) => this.lab.saveVersion(file));
		});
		add('show-versions', 'cmd.versions', () => {
			void this.withActiveFile('guard.openVersioned', (file) => this.lab.showVersions(file));
		});
		add('create-eval-note', 'cmd.createEval', () => {
			void this.withActiveFile('guard.openVersioned', (file) => this.lab.createEval(file));
		});
		add('run-eval', 'cmd.runEval', () => {
			void this.withActiveFile('guard.openTestable', (file) => this.lab.testNote(file));
		});
		add('suggest-cases', 'cmd.suggestCases', () => {
			void this.withActiveFile('guard.openVersioned', (file) => this.lab.suggestCases(file));
		});
		add('compare-runs', 'cmd.compareRuns', () => {
			void this.withActiveFile('guard.openVersioned', (file) => this.lab.openComparison(file));
		});
		add('improve-with-ai', 'cmd.improve', () => {
			void this.withActiveFile('guard.openVersioned', (file) => this.lab.improve(file));
		});

		this.registerView(
			STUDIO_VIEW_TYPE,
			(leaf) =>
				new StudioView(leaf, {
					load: async () => this.governance.describeItems(await loadLibrary(this.app, this.settings)),
					open: (file) => void this.openNote(file),
					sync: (file) => this.syncNotes([file]),
					syncAll: () => this.syncAll(),
					showHistory: () => this.openHistory(),
					editDestinations: (file) => void this.editDestinations(file),
					showChange: (status) => new ChangeModal(this.app, status).open(),
					showIssues: (item) => new IssuesModal(this.app, item.file.basename, item.issues).open(),
					importFiles: () => this.openImport(),
					editRecord: (file) => {
						this.governance.openRecord(file).catch((error) => new Notice(t('action.failed', { error: errorText(error) })));
					},
					approve: (file) => {
						this.governance.openApproval(file).catch((error) => new Notice(t('action.failed', { error: errorText(error) })));
					},
					create: (type) => this.createNote(type),
					openSetup: () => this.openSetup(),
					run: (file) => void this.runFromPanel(file),
					test: (file) => {
						if (!file) {
							void this.withActiveFile('guard.openTestable', (active) => this.lab.testNote(active));
							return;
						}
						this.lab.testNote(file).catch((error) => new Notice(t('action.failed', { error: errorText(error) })));
					},
					compareRuns: (file) => {
						this.lab.openComparison(file).catch((error) => new Notice(t('action.failed', { error: errorText(error) })));
					},
				})
		);
	}

	/** Runs `action` on the open note. A failure always ends in a Notice, never in silence. */
	private async withActiveFile(guard: MessageKey, action: (file: TFile) => Promise<void>): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (file?.extension !== 'md') {
			new Notice(t(guard));
			return;
		}
		try {
			await action(file);
		} catch (error) {
			new Notice(t('action.failed', { error: errorText(error) }));
		}
	}

	private async frontmatterOf(file: TFile): Promise<Record<string, unknown>> {
		return readNote(await this.app.vault.read(file)).frontmatter;
	}

	private async openNote(file: TFile): Promise<void> {
		try {
			await this.app.workspace.getLeaf(false).openFile(file);
		} catch (error) {
			new Notice(t('guard.openFailed', { error: errorText(error) }));
		}
	}

	private async openPanel(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(STUDIO_VIEW_TYPE)[0] ?? workspace.getRightLeaf(false);
		if (!leaf) return;
		await leaf.setViewState({ type: STUDIO_VIEW_TYPE, active: true });
		await workspace.revealLeaf(leaf);
	}

	private refreshPanel(): void {
		for (const { view } of this.app.workspace.getLeavesOfType(STUDIO_VIEW_TYPE)) {
			if (view instanceof StudioView) void view.refresh();
		}
	}

	/** Skill names are also folder names, so the note is born with the exact name the tools will see. */
	private async createItemNote(title: string, buildFrontmatter: () => object): Promise<void> {
		const name = strictName(title);
		if (!name) {
			new Notice(t('create.promptEmptySlug'));
			return;
		}
		try {
			await this.openNote(await this.vaultStorage.createNote(studioFolder(), name, '', buildFrontmatter));
		} catch (error) {
			new Notice(t('create.failed', { error: errorText(error) }));
		}
	}

	/** Shows what would be written, and writes what the user leaves on. */
	private async syncNotes(files: TFile[]): Promise<void> {
		try {
			await runSync(
				{
					app: this.app,
					settings: this.settings,
					saveSettings: () => this.saveSettings(),
					history: this.fileHistory,
					choose: async (items, again) => {
						const tests = await this.testStates(items.map((item) => item.file));
						return new Promise((resolve) => new SyncPreviewModal(this.app, items, again, resolve, tests).open());
					},
				},
				files
			);
		} catch (error) {
			new Notice(t('sync.failed', { error: errorText(error) }));
		}
		this.refreshPanel();
	}

	private async testStates(files: TFile[]): Promise<Map<TFile, TestState>> {
		const index = new TestIndex(this.app, this.settings);
		const states = new Map<TFile, TestState>();
		for (const file of new Set(files)) {
			// A note that cannot be read is already listed as blocked.
			const state = await index.stateOf(file).catch(() => undefined);
			if (state) states.set(file, state);
		}
		return states;
	}

	private async syncAll(): Promise<void> {
		if (!Platform.isDesktopApp) {
			new Notice(t('sync.desktopOnly'));
			return;
		}
		const files = this.app.vault.getMarkdownFiles().filter((file) => {
			const type = noteTypeOf(this.app, file);
			return type === 'instructions' || noteKind(type) !== undefined;
		});
		await this.syncNotes(files.sort((a, b) => a.path.localeCompare(b.path)));
	}

	private openHistory(): void {
		if (!Platform.isDesktopApp) {
			new Notice(t('sync.desktopOnly'));
			return;
		}
		new HistoryModal(this.app, this.fileHistory, this.settings, async () => {
			await this.saveSettings();
			this.refreshPanel();
		}).open();
	}

	private async editDestinations(file: TFile): Promise<void> {
		if (!Platform.isDesktopApp) {
			new Notice(t('sync.desktopOnly'));
			return;
		}
		const frontmatter = await this.frontmatterOf(file);
		const kind = noteKind(frontmatter.type);
		if (frontmatter.type === 'instructions') {
			new InstructionFilesModal(this.app, instructionFilesOf(this.settings, file.path), async (paths) => {
				const files = (this.settings.instructionFiles ??= {});
				const known = files[file.path] ?? {};
				files[file.path] = Object.fromEntries(paths.map((path) => [path, known[path] ?? '']));
				await this.saveSettings();
				this.refreshPanel();
			}).open();
		} else if (kind) {
			new DestinationsModal(this.app, kind, destinationsOf(kind, frontmatter), this.settings, async (chosen) => {
				await this.vaultStorage.updateFrontMatter(file, (fm) => {
					writeProperty(fm, 'destinations', chosen);
				});
			}).open();
		} else {
			new Notice(t('guard.openSyncable'));
		}
	}

	private openImport(): void {
		if (!Platform.isDesktopApp) {
			new Notice(t('sync.desktopOnly'));
			return;
		}
		try {
			new ImportModal(this.app, scanForImport(this.settings), (chosen) => void this.importChosen(chosen)).open();
		} catch (error) {
			new Notice(t('sync.failed', { error: errorText(error) }));
		}
	}

	private async importChosen(chosen: ImportCandidate[]): Promise<void> {
		const deps = {
			app: this.app,
			vaultStorage: this.vaultStorage,
			settings: this.settings,
			saveSettings: () => this.saveSettings(),
			folder: studioFolder(),
		};
		try {
			const { created, failed } = await importItems(deps, chosen);
			new Notice(t('import.done', { count: created.length }));
			if (failed.length > 0) new Notice(t('import.failed', { items: failed.join('\n') }), 0);
		} catch (error) {
			new Notice(t('sync.failed', { error: errorText(error) }));
		}
		this.refreshPanel();
	}

	private async checkQuality(file: TFile): Promise<void> {
		const kind = noteKind((await this.frontmatterOf(file)).type);
		if (!kind) {
			new Notice(t('guard.openCheckable'));
			return;
		}
		const read = await readNoteSource(this.app, file, kind);
		const issues = read.ok ? checkNote(read.source) : [{ level: 'error' as const, message: read.message }];
		new IssuesModal(this.app, file.basename, issues).open();
	}

	private async exportPrompt(file: TFile, as: 'file' | 'skill'): Promise<void> {
		if ((await this.frontmatterOf(file)).type !== 'prompt') {
			new Notice(t('guard.openPrompt'));
			return;
		}
		const deps = { app: this.app, vaultStorage: this.vaultStorage, file };
		const run = async (create: () => Promise<TFile>): Promise<void> => {
			try {
				const exported = await create();
				new Notice(t('export.done', { path: exported.path }));
				await this.openNote(exported);
			} catch (error) {
				new Notice(t('export.failed', { error: errorText(error) }));
			}
		};
		if (as === 'file') {
			await run(() => exportPromptAsFile(deps, exportsFolder()));
			return;
		}
		const options = {
			heading: t('cmd.exportSkill'),
			confirm: t('export.confirm'),
			description: { hint: t('create.skillHint') },
		};
		new ItemFormModal(this.app, options, ({ description }) => {
			void run(() => exportPromptAsSkill(deps, studioFolder(), description, this.settings));
		}).open();
	}

	/**
	 * D-01: the panel and the `run-prompt` command both invoke this
	 * single callback. Resolves the active file (D-02's "acts only on the
	 * active note" — a missing active file is a distinct, earlier guard than
	 * runPrompt's own type:prompt check), constructs the injected
	 * `openModal` (opens `ProviderModelModal`, resolves its choice), and
	 * delegates the rest to `runPrompt()`.
	 */
	private async runActivePrompt(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice(t('guard.openPrompt'));
			return;
		}

		// WR-02 (04-REVIEW.md): runPrompt() can reject before its own internal
		// try/finally (e.g. a corrupted-frontmatter processFrontMatter() read),
		// and both call sites of runActivePrompt() (panel + command)
		// invoke it with a bare `void` — mirror the Notice-surfacing pattern
		// already applied to runPromptFromSearch().
		try {
			await runPrompt({
				app: this.app,
				vaultStorage: this.vaultStorage,
				settings: this.settings,
				file,
				openModal: () => this.pickModel(),
				openFillModal: this.buildOpenFillModal(file),
				onFinished: (run) => this.lab.recordPromptRun(file, run),
			});
		} catch (error) {
			new Notice(t('run.unexpected', { error: errorText(error) }));
		}
	}

	/**
	 * D-02: the panel and the `search-prompts` command both call this.
	 * Opens `PromptSearchModal` with the already-built `promptIndex` and the
	 * three D-03 action callbacks — `onOpenNote` (opens the note), `onRun`
	 * (reuses `runPrompt()`, Phase 3, no new run logic), and `onCopy`
	 * (D-18a — routed through the same `copyPrompt()` orchestrator as the
	 * `Copy Prompt` command, Phase 5).
	 */
	private openPromptSearch(): void {
		new PromptSearchModal(
			this.app,
			this.promptIndex,
			(path) => {
				// WR-01 (04-REVIEW.md): mirror the .catch()+Notice pattern already
				// applied to the Run/Copy callbacks below — a bare `void` would
				// swallow an openFile() rejection as a silent unhandled rejection.
				const f = this.app.vault.getAbstractFileByPath(path);
				if (!f) return;
				this.app.workspace
					.getLeaf(false)
					.openFile(f as TFile)
					.catch((error) =>
						new Notice(t('guard.openFailed', { error: errorText(error) }))
					);
			},
			{
				run: (path) => {
					// WR-04 (04-REVIEW.md): surface failures as a Notice — a bare
					// `void` would swallow e.g. a corrupted-frontmatter throw from
					// runPrompt's first processFrontMatter read.
					this.runPromptFromSearch(path).catch((error) =>
						new Notice(t('run.unexpected', { error: errorText(error) }))
					);
				},
				copy: (path) => {
					this.copyPromptBody(path).catch(
						() => new Notice(t('copy.failed'))
					);
				},
			}
		).open();
	}

	private pickPromptFor(selection: TextSelection | undefined): void {
		if (!selection) {
			new Notice(t('selection.none'));
			return;
		}
		new PromptSearchModal(this.app, this.promptIndex, (path) => {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) {
				new Notice(t('guard.noteGone'));
				return;
			}
			runOnSelection({
				app: this.app,
				vaultStorage: this.vaultStorage,
				settings: this.settings,
				file,
				selection,
				openModal: () => this.pickModel(),
				openFillModal: this.buildOpenFillModal(file, selection),
				onFinished: (run) => this.lab.recordPromptRun(file, run),
			}).catch((error) => new Notice(t('action.failed', { error: errorText(error) }), 0));
		}).open();
	}

	/**
	 * D-03 Run action — resolves the search result's path back to a `TFile`
	 * and delegates to `runPrompt()` (Phase 3) with the same deps shape
	 * `runActivePrompt()` builds. No new run logic.
	 */
	private async runPromptFromSearch(path: string): Promise<void> {
		const f = this.app.vault.getAbstractFileByPath(path);
		if (!f) {
			// IN-02 (04-REVIEW.md): a silent no-op here would leave the user
			// without any feedback if the note was deleted/renamed between the
			// search click and this handler running.
			new Notice(t('guard.noteGone'));
			return;
		}
		await runPrompt({
			app: this.app,
			vaultStorage: this.vaultStorage,
			settings: this.settings,
			file: f as TFile,
			openModal: () => this.pickModel(),
			openFillModal: this.buildOpenFillModal(f as TFile),
			onFinished: (run) => this.lab.recordPromptRun(f as TFile, run),
		});
	}

	/**
	 * D-03/D-18 Copy action — delegates to the shared `copyPrompt()`
	 * orchestrator (Phase 5), which detects `{{var}}` placeholders, opens the
	 * fill form, substitutes, syncs `variaveis`, and writes to the clipboard.
	 * The raw read and the direct clipboard write that used to live here are
	 * now inside `copyPrompt()` — this method only resolves the file and
	 * builds the injected deps.
	 */
	private async copyPromptBody(path: string): Promise<void> {
		const f = this.app.vault.getAbstractFileByPath(path);
		if (!f) {
			// IN-02 (04-REVIEW.md): same silent-no-op gap as runPromptFromSearch().
			new Notice(t('guard.noteGone'));
			return;
		}
		await copyPrompt({
			app: this.app,
			vaultStorage: this.vaultStorage,
			file: f as TFile,
			openFillModal: this.buildOpenFillModal(f as TFile),
		});
	}

	/**
	 * D-18b — the active-note counterpart to `copyPromptBody(path)` above,
	 * wired to the `Copy Prompt` command. Mirrors
	 * `runActivePrompt()`'s active-file guard verbatim, then delegates to the
	 * same shared `copyPrompt()` orchestrator (D-18: one code path for both
	 * entry points).
	 */
	private async copyActivePrompt(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice(t('guard.openPrompt'));
			return;
		}
		// WR-01 (05-REVIEW.md): mirror the try/catch+Notice pattern already
		// applied to runActivePrompt() — a bare `await` here would let a
		// copyPrompt() rejection (e.g. a corrupted-frontmatter throw) become a
		// silent unhandled promise rejection with no user-facing feedback.
		try {
			await copyPrompt({
				app: this.app,
				vaultStorage: this.vaultStorage,
				file,
				openFillModal: this.buildOpenFillModal(file),
			});
		} catch (error) {
			new Notice(t('copy.unexpected', { error: errorText(error) }));
		}
	}

	/**
	 * Wraps `VariableFillModal` in a Promise that resolves the filled values, or
	 * `undefined` on cancellation (D-17). Fields start with what is open
	 * (`{{selection}}`, `{{note}}`), with the notes the prompt links to, or with
	 * what was typed last time. A link that leads nowhere stops here.
	 */
	private buildOpenFillModal(prompt: TFile, selection?: TextSelection): OpenFillModal {
		return async (typedNames, promptBody, confirmLabel) => {
			const linked = await readLinkedNotes(this.app, [promptBody], prompt.path);
			if (linked.problems.length > 0) {
				new Notice(`Prompt and Agent Studio: ${linked.problems.join('\n')}`, 0);
				return undefined;
			}
			const names = [...typedNames, ...linked.values.keys()];
			const active = this.app.workspace.getActiveFile();
			const other = active?.extension === 'md' && active.path !== prompt.path ? active : this.lastNote;
			// The last note may have been deleted since.
			const source = selection?.file ?? (other && this.app.vault.getAbstractFileByPath(other.path) ? other : null);
			const prefill = await contextValues(this.app, source, names);
			// What was selected when the command was used, even if the selection is gone by now.
			if (selection) prefill.set('selection', { value: selection.text, hint: t('vars.fromNote', { note: selection.file.basename }) });
			for (const [name, value] of linked.values) prefill.set(name, { value, hint: t('vars.linked') });
			for (const [name, value] of Object.entries(lastValues(this.app, prompt.path))) {
				if (!prefill.has(name)) prefill.set(name, { value, hint: t('vars.lastValue') });
			}
			const values = await new Promise<Map<string, string> | undefined>((resolve) => {
				new VariableFillModal(this.app, names, promptBody, confirmLabel, resolve, prefill).open();
			});
			if (values) {
				const typed = [...values].filter(([name]) => !(CONTEXT_VARIABLES as readonly string[]).includes(name) && !linked.values.has(name));
				rememberValues(this.app, prompt.path, new Map(typed));
			}
			// The value may have been edited in the form; it still came from that note.
			const used = source && CONTEXT_VARIABLES.some((name) => prefill.get(name)?.value);
			return values && Object.assign(values, { sources: [...(used ? [source] : []), ...linked.sources] });
		};
	}

	/**
	 * Ships the library Base (D-11) once per
	 * vault, and never over an existing file (T-01-04): a Base the user
	 * edited stays edited, and one the user deleted stays deleted.
	 *
	 * Deliberate, narrow exception to VaultStorage being the sole chokepoint
	 * for vault writes (see vaultStorage.ts doc comment): a `.base` file is
	 * plain YAML config, not a frontmatter-bearing note, so it doesn't fit
	 * `VaultStorage.createNote()`'s signature. `ensureFolder()` is still
	 * reused; only the existence-guarded `Vault.create()` call is direct
	 * here, per 01-03-PLAN.md's explicit acceptance criteria.
	 */
	private shipBase(): void {
		this.shipExampleBase().catch((error) =>
			console.error('Prompt and Agent Studio: example base bootstrap failed', error)
		);
	}

	/** Opens by itself only in a new vault, where nothing is created until the user has chosen the folder. */
	openSetup(): void {
		new SetupModal(this, !this.settings.setupDone, ({ finished, created }) => {
			this.finishSetup(finished, created).catch((error) => new Notice(t('action.failed', { error: errorText(error) })));
		}).open();
	}

	private async finishSetup(finished: boolean, created: TFile[]): Promise<void> {
		const isFirst = !this.settings.setupDone;
		this.settings.setupDone = true;
		await this.saveSettings();
		this.shipBase();
		if (!finished) {
			if (isFirst) new Notice(t('setup.closed'));
			return;
		}
		await this.openPanel();
		const [first] = created;
		if (first) await this.openNote(first);
	}

	private async shipExampleBase(): Promise<void> {
		if (this.settings.exampleBaseShipped) return;
		await this.vaultStorage.ensureFolder(rootFolder());
		if (!this.app.vault.getAbstractFileByPath(libraryBasePath())) {
			await this.app.vault.create(libraryBasePath(), generateExampleBase());
		}
		this.settings.exampleBaseShipped = true;
		await this.saveSettings();
	}
}
