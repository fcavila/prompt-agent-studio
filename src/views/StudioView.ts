/** The plugin's main screen: what to do, on top, and every note with its tests and destinations below. */

import { ItemView, Menu, debounce, setIcon } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { errorText, t } from '../i18n';
import type { MessageKey } from '../i18n';
import type { DestinationStatus, LibraryItem } from '../library/library';
import type { TestState } from '../evals/testState';
import { NOTE_TYPES } from '../storage/frontmatterSchema';
import type { NoteType } from '../storage/frontmatterSchema';

export const STUDIO_VIEW_TYPE = 'prompt-agent-studio-library';

export type CreatableType = Exclude<NoteType, 'eval'>;

export interface StudioViewActions {
	load(): Promise<LibraryItem[]>;
	open(file: TFile): void;
	create(type: CreatableType): void;
	openSetup(): void;
	/** Without a file, both act on the open note. */
	run(file?: TFile): void;
	test(file?: TFile): void;
	/** Refreshes the panel by itself when it ends. */
	sync(file: TFile): Promise<void>;
	syncAll(): Promise<void>;
	showHistory(): void;
	editDestinations(file: TFile): void;
	showChange(status: DestinationStatus): void;
	showIssues(item: LibraryItem): void;
	importFiles(): void;
	editRecord(file: TFile): void;
	approve(file: TFile): void;
	/** Results of a test, or of every test of a note. */
	compareRuns(file: TFile): void;
}

const REFRESH_DELAY_MS = 600;
/** Rows drawn per type before "Show more": thousands of rows would make each refresh slow. */
const PAGE_SIZE = 50;
const RECENT_SHOWN = 5;
const CREATABLE: ReadonlyArray<[CreatableType, MessageKey]> = [
	['prompt', 'cmd.createPrompt'],
	['agent', 'cmd.createAgent'],
	['skill', 'cmd.createSkill'],
	['instructions', 'cmd.createInstructions'],
];

type Show = NoteType | 'all' | 'attention' | 'record' | 'expiring';

/** The filters that are not a type of note. */
const FILTERS: Record<Exclude<Show, NoteType>, (item: LibraryItem) => boolean> = {
	all: () => true,
	attention: needsAttention,
	record: ({ record }) => record?.state === 'incomplete',
	expiring: ({ record }) => record?.isExpiring === true,
};

const isShown = (item: LibraryItem, show: Show): boolean =>
	show in FILTERS ? FILTERS[show as keyof typeof FILTERS](item) : item.type === show;

/** Something is wrong or out of date, as opposed to a mere suggestion. */
function needsAttention({ issues, test, destinations, record }: LibraryItem): boolean {
	return (
		test === 'failed' ||
		record?.state === 'outdated' ||
		issues.some(({ level }) => level === 'error') ||
		destinations.some(({ state }) => state !== 'synced')
	);
}

export class StudioView extends ItemView {
	private items: LibraryItem[] = [];
	private filter = '';
	/** Before the first load, an empty list does not mean an empty vault. */
	private loaded = false;
	private error = '';
	private show: Show = 'all';
	private limits: Partial<Record<NoteType, number>> = {};
	private filtersEl!: HTMLElement;
	private recentEl!: HTMLElement;
	private listEl!: HTMLElement;
	/** Only the newest load may draw: an older one can finish later. */
	private loadId = 0;

	constructor(
		leaf: WorkspaceLeaf,
		private actions: StudioViewActions
	) {
		super(leaf);
	}

	getViewType(): string {
		return STUDIO_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Prompt and Agent Studio';
	}

	getIcon(): string {
		return 'library';
	}

	async onOpen(): Promise<void> {
		this.draw();
		const later = debounce(() => void this.refresh(), REFRESH_DELAY_MS, true);
		this.registerEvent(this.app.metadataCache.on('changed', later));
		this.registerEvent(this.app.vault.on('delete', later));
		this.registerEvent(this.app.vault.on('rename', later));
		this.registerEvent(this.app.workspace.on('file-open', () => this.renderRecent()));
		await this.refresh();
	}

	/** Also called when the language changes. */
	draw(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('studio-panel');

		const main = contentEl.createDiv({ cls: 'studio-panel-actions' });
		const create = this.mainButton(main, 'plus', t('panel.create'), t('panel.create'), () => this.openCreateMenu(create));
		this.mainButton(main, 'play', t('panel.run'), t('panel.runHint'), () => this.actions.run());
		this.mainButton(main, 'flask-conical', t('panel.test'), t('panel.testHint'), () => this.actions.test());
		this.mainButton(main, 'folder-sync', t('panel.sync'), t('cmd.syncAll'), () => void this.actions.syncAll());

		const toolbar = contentEl.createDiv({ cls: 'studio-panel-toolbar' });
		const search = toolbar.createEl('input', {
			type: 'search',
			placeholder: t('panel.filter'),
			attr: { 'aria-label': t('panel.filter') },
		});
		search.value = this.filter;
		search.addEventListener('input', () => {
			this.filter = search.value.trim().toLowerCase();
			this.limits = {};
			this.render();
		});
		this.iconButton(toolbar, 'refresh-cw', t('panel.refresh'), () => void this.refresh());
		this.iconButton(toolbar, 'undo-2', t('cmd.undoSync'), () => this.actions.showHistory());
		this.iconButton(toolbar, 'download', t('cmd.import'), () => this.actions.importFiles());
		this.filtersEl = contentEl.createDiv({ cls: 'studio-panel-filters', attr: { role: 'group' } });
		this.recentEl = contentEl.createDiv({ cls: 'studio-panel-recent' });
		this.listEl = contentEl.createDiv();

		this.render();
	}

	async refresh(): Promise<void> {
		const id = ++this.loadId;
		try {
			const items = await this.actions.load();
			if (id !== this.loadId) return;
			this.items = items;
			this.error = '';
		} catch (error) {
			if (id !== this.loadId) return;
			this.error = errorText(error);
		}
		this.loaded = true;
		this.render();
	}

	private render(): void {
		this.renderFilters();
		this.renderRecent();
		this.renderList();
	}

	private renderFilters(): void {
		const { filtersEl, items } = this;
		const choices: Array<[Show, string, number]> = [
			['all', t('panel.all'), items.length],
			...NOTE_TYPES.map((type): [Show, string, number] => [
				type,
				t(`panel.${type}`),
				items.filter((item) => isShown(item, type)).length,
			]),
			['attention', t('panel.attention'), items.filter((item) => isShown(item, 'attention')).length],
			['record', t('panel.record'), items.filter((item) => isShown(item, 'record')).length],
			['expiring', t('panel.expiring'), items.filter((item) => isShown(item, 'expiring')).length],
		];
		// The last note of a kind may be gone.
		if (!choices.some(([show, , count]) => show === this.show && count > 0)) this.show = 'all';
		filtersEl.empty();
		if (items.length === 0) return;
		for (const [show, name, count] of choices) {
			if (count === 0) continue;
			const isOn = show === this.show;
			const button = filtersEl.createEl('button', {
				cls: isOn ? ['studio-filter', 'is-on'] : 'studio-filter',
				text: `${name} ${count}`,
				attr: { 'aria-pressed': String(isOn) },
			});
			button.addEventListener('click', () => {
				this.show = show;
				this.limits = {};
				this.render();
			});
		}
	}

	/** Only while everything is listed, and only when the list is long enough to need a shortcut. */
	private renderRecent(): void {
		const { recentEl, items } = this;
		recentEl.empty();
		if (this.filter || this.show !== 'all' || items.length <= RECENT_SHOWN) return;
		const byPath = new Map(items.map((item) => [item.file.path, item.file]));
		const recent = this.app.workspace.getLastOpenFiles().flatMap((path) => byPath.get(path) ?? []);
		if (recent.length === 0) return;
		recentEl.createEl('h6', { cls: 'studio-panel-heading', text: t('panel.recent') });
		for (const file of recent.slice(0, RECENT_SHOWN)) {
			const link = recentEl.createEl('button', { cls: 'studio-panel-title', text: file.basename });
			link.addEventListener('click', () => this.actions.open(file));
		}
	}

	private renderList(): void {
		const { listEl, show } = this;
		listEl.empty();
		if (this.error) listEl.createEl('p', { cls: 'studio-panel-empty', text: this.error });
		if (this.items.length === 0) {
			if (this.loaded && !this.error) this.renderEmpty(listEl);
			return;
		}

		const visible = this.items.filter(
			(item) =>
				isShown(item, show) && item.file.basename.toLowerCase().includes(this.filter)
		);
		if (visible.length === 0) {
			listEl.createEl('p', { cls: 'studio-panel-empty', text: t('panel.noMatch') });
			return;
		}
		for (const type of NOTE_TYPES) {
			const group = visible.filter((item) => item.type === type);
			if (group.length === 0) continue;
			listEl.createEl('h6', { cls: 'studio-panel-heading', text: `${t(`panel.${type}`)} (${group.length})` });
			const limit = this.limits[type] ?? PAGE_SIZE;
			for (const item of group.slice(0, limit)) this.renderItem(listEl, item);
			const hidden = group.length - limit;
			if (hidden <= 0) continue;
			const more = listEl.createEl('button', { text: t('panel.more', { count: Math.min(hidden, PAGE_SIZE) }) });
			more.addEventListener('click', () => {
				this.limits[type] = limit + PAGE_SIZE;
				this.renderList();
			});
		}
	}

	private renderEmpty(parent: HTMLElement): void {
		const box = parent.createDiv({ cls: 'studio-panel-empty' });
		box.createEl('p', { text: t('panel.empty') });
		box.createEl('button', { cls: 'mod-cta', text: t('panel.first') }).addEventListener('click', () => this.actions.create('prompt'));
		box.createEl('button', { text: t('cmd.setup') }).addEventListener('click', () => this.actions.openSetup());
	}

	private openCreateMenu(button: HTMLElement): void {
		const menu = new Menu();
		for (const [type, name] of CREATABLE) {
			menu.addItem((item) => item.setTitle(t(name)).onClick(() => this.actions.create(type)));
		}
		menu.addSeparator();
		menu.addItem((item) => item.setTitle(t('setup.examples')).onClick(() => this.actions.openSetup()));
		// Under the button, and not at the mouse: it can also be opened with the keyboard.
		const { left, bottom } = button.getBoundingClientRect();
		menu.showAtPosition({ x: left, y: bottom }, button.ownerDocument);
	}

	private renderItem(parent: HTMLElement, item: LibraryItem): void {
		const row = parent.createDiv({ cls: 'studio-panel-item' });
		const head = row.createDiv({ cls: 'studio-panel-item-head' });
		const title = head.createEl('button', { cls: 'studio-panel-title', text: item.file.basename });
		title.addEventListener('click', () => this.actions.open(item.file));
		if (item.issues.length > 0) {
			const label = t('panel.issues', { count: item.issues.length });
			this.iconButton(head, 'alert-triangle', label, () => this.actions.showIssues(item));
		}
		if (item.type === 'prompt') this.iconButton(head, 'play', t('cmd.run'), () => this.actions.run(item.file));
		if (item.type === 'eval' || item.test) {
			this.iconButton(head, 'flask-conical', t('cmd.runEval'), () => this.actions.test(item.file));
		}
		if (item.record && item.record.state !== 'incomplete' && item.record.state !== 'retired') {
			this.iconButton(head, 'badge-check', t('cmd.approve'), () => this.actions.approve(item.file));
		}
		if (item.type === 'eval') {
			this.iconButton(head, 'table', t('cmd.compareRuns'), () => this.actions.compareRuns(item.file));
		}
		if (item.type === 'prompt' || item.type === 'eval') {
			if (!item.test && !item.record) return;
			const badges = row.createDiv({ cls: 'studio-panel-badges' });
			this.renderRecord(badges, item);
			if (item.test) this.renderTest(badges, item, item.test);
			return;
		}

		this.iconButton(head, 'map-pin', t('cmd.destinations'), () => this.actions.editDestinations(item.file));
		if (item.destinations.length > 0) {
			this.iconButton(head, 'upload', t('cmd.sync'), () => void this.actions.sync(item.file));
		}
		const badges = row.createDiv({ cls: 'studio-panel-badges' });
		this.renderRecord(badges, item);
		if (item.test) this.renderTest(badges, item, item.test);
		for (const status of item.destinations) this.renderBadge(badges, status);
	}

	private renderRecord(parent: HTMLElement, { file, record }: LibraryItem): void {
		if (!record) return;
		const badge = parent.createEl('button', {
			cls: ['studio-badge', `is-${record.state}`],
			text: record.label,
			attr: { 'aria-label': record.hint },
		});
		badge.addEventListener('click', () => this.actions.editRecord(file));
	}

	private renderTest(parent: HTMLElement, item: LibraryItem, state: TestState): void {
		const badge = parent.createEl('button', {
			cls: ['studio-badge', `is-${state}`],
			text: t(`test.${state}`),
			attr: { 'aria-label': t('test.explain') },
		});
		badge.addEventListener('click', () => this.actions.compareRuns(item.file));
	}

	private renderBadge(parent: HTMLElement, status: DestinationStatus): void {
		const badge = parent.createEl('button', {
			cls: ['studio-badge', `is-${status.state}`],
			text: `${status.label}: ${t(`state.${status.state}`)}`,
			attr: { 'aria-label': status.detail },
		});
		badge.addEventListener('click', () => this.actions.showChange(status));
	}

	private mainButton(parent: HTMLElement, icon: string, text: string, hint: string, onClick: () => void): HTMLElement {
		const button = parent.createEl('button', { attr: { 'aria-label': hint } });
		setIcon(button.createEl('span', { cls: 'studio-panel-icon' }), icon);
		button.createEl('span', { text });
		button.addEventListener('click', onClick);
		return button;
	}

	private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
		const button = parent.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
		setIcon(button, icon);
		button.addEventListener('click', onClick);
	}
}
