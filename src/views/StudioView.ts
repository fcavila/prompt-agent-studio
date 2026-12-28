/** Side panel listing every prompt, agent, skill and instructions note, with the state of each destination. */

import { ItemView, debounce, setIcon } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { errorText, t } from '../i18n';
import type { DestinationStatus, LibraryItem } from '../library/library';
import type { TestState } from '../evals/testState';
import { NOTE_TYPES } from '../storage/frontmatterSchema';

export const STUDIO_VIEW_TYPE = 'prompt-agent-studio-library';

export interface StudioViewActions {
	load(): Promise<LibraryItem[]>;
	open(file: TFile): void;
	/** Refreshes the panel by itself when it ends. */
	sync(file: TFile): Promise<void>;
	syncAll(): Promise<void>;
	showHistory(): void;
	editDestinations(file: TFile): void;
	showChange(status: DestinationStatus): void;
	showIssues(item: LibraryItem): void;
	importFiles(): void;
	runEval(file: TFile): void;
	/** Results of a test, or of every test of a note. */
	compareRuns(file: TFile): void;
}

const REFRESH_DELAY_MS = 600;

export class StudioView extends ItemView {
	private items: LibraryItem[] = [];
	private filter = '';
	private error = '';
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
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('studio-panel');

		const toolbar = contentEl.createDiv({ cls: 'studio-panel-toolbar' });
		const search = toolbar.createEl('input', {
			type: 'search',
			placeholder: t('panel.filter'),
			attr: { 'aria-label': t('panel.filter') },
		});
		search.addEventListener('input', () => {
			this.filter = search.value.trim().toLowerCase();
			this.renderList();
		});
		this.iconButton(toolbar, 'refresh-cw', t('panel.refresh'), () => void this.refresh());
		this.iconButton(toolbar, 'folder-sync', t('cmd.syncAll'), () => void this.actions.syncAll());
		this.iconButton(toolbar, 'undo-2', t('cmd.undoSync'), () => this.actions.showHistory());
		this.iconButton(toolbar, 'download', t('cmd.import'), () => this.actions.importFiles());
		this.listEl = contentEl.createDiv();

		const later = debounce(() => void this.refresh(), REFRESH_DELAY_MS, true);
		this.registerEvent(this.app.metadataCache.on('changed', later));
		this.registerEvent(this.app.vault.on('delete', later));
		this.registerEvent(this.app.vault.on('rename', later));
		await this.refresh();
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
		this.renderList();
	}

	private renderList(): void {
		const { listEl } = this;
		listEl.empty();
		if (this.error) listEl.createEl('p', { cls: 'studio-panel-empty', text: this.error });

		const visible = this.items.filter((item) => item.file.basename.toLowerCase().includes(this.filter));
		if (visible.length === 0) {
			listEl.createEl('p', { cls: 'studio-panel-empty', text: t(this.filter ? 'panel.noMatch' : 'panel.empty') });
			return;
		}
		for (const type of NOTE_TYPES) {
			const group = visible.filter((item) => item.type === type);
			if (group.length === 0) continue;
			listEl.createEl('h6', { cls: 'studio-panel-heading', text: `${t(`panel.${type}`)} (${group.length})` });
			for (const item of group) this.renderItem(listEl, item);
		}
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
		if (item.type === 'eval') {
			this.iconButton(head, 'flask-conical', t('cmd.runEval'), () => this.actions.runEval(item.file));
			this.iconButton(head, 'table', t('cmd.compareRuns'), () => this.actions.compareRuns(item.file));
		}
		if (item.type === 'prompt' || item.type === 'eval') {
			if (item.test) this.renderTest(row.createDiv({ cls: 'studio-panel-badges' }), item, item.test);
			return;
		}

		this.iconButton(head, 'map-pin', t('cmd.destinations'), () => this.actions.editDestinations(item.file));
		if (item.destinations.length > 0) {
			this.iconButton(head, 'upload', t('cmd.sync'), () => void this.actions.sync(item.file));
		}
		const badges = row.createDiv({ cls: 'studio-panel-badges' });
		if (item.test) this.renderTest(badges, item, item.test);
		for (const status of item.destinations) this.renderBadge(badges, status);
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

	private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
		const button = parent.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
		setIcon(button, icon);
		button.addEventListener('click', onClick);
	}
}
