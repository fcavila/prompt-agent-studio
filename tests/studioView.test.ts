import type { TFile as ObsidianTFile, WorkspaceLeaf } from 'obsidian';
import type { LibraryItem } from '../src/library/library';
import { StudioView } from '../src/views/StudioView';
import type { StudioViewActions } from '../src/views/StudioView';
import { App, ElementStub, Menu, TFile } from './__mocks__/obsidian';

const item = (name: string, type: LibraryItem['type'], over: Partial<LibraryItem> = {}): LibraryItem => ({
	file: new TFile(`${name}.md`) as unknown as ObsidianTFile,
	type,
	destinations: [],
	issues: [],
	...over,
});

const ITEMS = [
	item('beta', 'prompt'),
	item('alfa', 'skill', {
		destinations: [{ label: 'Skills', state: 'disk-changed', detail: '/x', change: { current: 'a', next: 'b' } }],
		issues: [{ level: 'error', message: 'm' }],
	}),
];

function all(el: ElementStub): ElementStub[] {
	return el.children.flatMap((child) => (child instanceof ElementStub ? [child, ...all(child)] : []));
}

async function open(load: () => Promise<LibraryItem[]>) {
	const calls: string[] = [];
	const actions: StudioViewActions = {
		load,
		open: (file) => calls.push(`open ${file.basename}`),
		sync: (file) => Promise.resolve(void calls.push(`sync ${file.basename}`)),
		syncAll: () => Promise.resolve(void calls.push('sync all')),
		showHistory: () => calls.push('history'),
		editDestinations: (file) => calls.push(`destinations ${file.basename}`),
		showChange: (status) => calls.push(`change ${status.label}`),
		showIssues: (shown) => calls.push(`issues ${shown.issues.length}`),
		importFiles: () => calls.push('import'),
		create: (type) => calls.push(`create ${type}`),
		openSetup: () => calls.push('setup'),
		run: (file) => calls.push(`run ${file?.basename ?? 'open note'}`),
		test: (file) => calls.push(`test ${file?.basename ?? 'open note'}`),
		compareRuns: (file) => calls.push(`compare ${file.basename}`),
		editRecord: (file) => calls.push(`record ${file.basename}`),
		approve: (file) => calls.push(`approve ${file.basename}`),
	};
	const app = new App();
	const view = new StudioView({ app } as unknown as WorkspaceLeaf, actions);
	await view.onOpen();
	const elements = () => all(view.contentEl as unknown as ElementStub);
	const click = (find: (el: ElementStub) => boolean) => elements().find(find)?.dispatch('click');
	/** What the list shows, without the buttons above it. */
	const texts = () => {
		const top = view.contentEl.children as unknown as ElementStub[];
		return top.slice(3).flatMap((part) => all(part).map((el) => el.text)).filter(Boolean);
	};
	const press = (text: string) => elements().find((el) => el.text === text)?.dispatch('click');
	return { app, view, calls, elements, click, press, texts };
}

describe('StudioView', () => {
	it('groups notes by type and shows the state of each destination', async () => {
		const { texts } = await open(() => Promise.resolve(ITEMS));
		expect(texts()).toEqual(['Prompts (1)', 'beta', 'Skills (1)', 'alfa', 'Skills: changed on disk']);
	});

	it('every button reaches its action', async () => {
		const { click, calls } = await open(() => Promise.resolve(ITEMS));
		click((el) => el.text === 'alfa');
		click((el) => el.text?.startsWith('Skills: ') ?? false);
		for (const icon of ['alert-triangle', 'map-pin', 'upload', 'download', 'undo-2']) {
			click((el) => el.attrs['data-icon'] === icon);
		}
		expect(calls).toEqual(['open alfa', 'change Skills', 'issues 1', 'destinations alfa', 'sync alfa', 'import', 'history']);
	});

	it('the four main buttons act on the open note, and Create asks for the type', async () => {
		const { elements, calls } = await open(() => Promise.resolve([]));
		const main = (text: string) =>
			elements().find((el) => el.tag === 'button' && el.children.some((child) => (child as ElementStub).text === text));
		for (const text of ['Create', 'Run', 'Test', 'Sync']) main(text)?.dispatch('click');
		for (const { run } of Menu.last?.items ?? []) run?.();
		expect(calls).toEqual([
			'run open note', 'test open note', 'sync all',
			'create prompt', 'create agent', 'create skill', 'create instructions', 'setup',
		]);
	});

	it('shows the governance record, and filters the incomplete ones', async () => {
		const record = (label: string, state: 'recorded' | 'incomplete' | 'outdated', isExpiring = false) => ({ label, hint: '', state, isExpiring });
		const items = [
			item('p', 'prompt', { record: record('Low risk · Draft', 'recorded') }),
			item('s', 'skill', { record: record('Incomplete record', 'incomplete') }),
		];
		const { press, texts, calls } = await open(() => Promise.resolve(items));
		expect(texts()).toEqual(['Prompts (1)', 'p', 'Low risk · Draft', 'Skills (1)', 's', 'Incomplete record']);
		press('Low risk · Draft');
		expect(calls).toEqual(['record p']);
		press('Incomplete record 1');
		expect(texts()).toEqual(['Skills (1)', 's', 'Incomplete record']);
	});

	it('approves from the row, and filters what expired or is about to', async () => {
		const record = (state: 'approved' | 'outdated' | 'incomplete', isExpiring: boolean) => ({ label: state, hint: '', state, isExpiring });
		const items = [
			item('p', 'prompt', { record: record('approved', false) }),
			item('q', 'prompt', { record: record('incomplete', false) }),
			item('s', 'skill', { record: record('outdated', true) }),
		];
		const { press, click, texts, calls } = await open(() => Promise.resolve(items));
		press('Expired or expiring 1');
		expect(texts()).toEqual(['Skills (1)', 's', 'outdated']);
		click((el) => el.attrs['data-icon'] === 'badge-check' && el.tag === 'button');
		expect(calls).toEqual(['approve s']);
	});

	it('an empty vault offers the first steps', async () => {
		const { press, calls } = await open(() => Promise.resolve([]));
		press('Create your first prompt');
		press('Open setup guide');
		expect(calls).toEqual(['create prompt', 'setup']);
	});

	it('each prompt runs from its row, and a note with a test is tested there', async () => {
		const { click, calls } = await open(() => Promise.resolve([item('p', 'prompt', { test: 'untested' })]));
		click((el) => el.attrs['data-icon'] === 'play' && el.tag === 'button');
		click((el) => el.attrs['data-icon'] === 'flask-conical' && el.tag === 'button');
		expect(calls).toEqual(['run p', 'test p']);
	});

	it('filters by type and by what needs attention, and leaves a filter that became empty', async () => {
		let items = [...ITEMS, item('ruim', 'prompt', { test: 'failed' }), item('dica', 'agent', { issues: [{ level: 'warning', message: 'w' }] })];
		const { press, texts, view } = await open(() => Promise.resolve(items));
		press('Prompts 2');
		expect(texts()).toEqual(['Prompts (2)', 'beta', 'ruim', 'Test: failed']);
		press('To review 2');
		expect(texts()).not.toContain('dica');
		expect(texts()).toEqual(expect.arrayContaining(['ruim', 'alfa']));
		items = [item('beta', 'prompt')];
		await view.refresh();
		expect(texts()).toEqual(['Prompts (1)', 'beta']);
	});

	it('shows the notes opened last, and draws a long list in parts', async () => {
		const many = Array.from({ length: 120 }, (_, n) => item(`n${n}`, 'prompt'));
		const { app, texts, press, view } = await open(() => Promise.resolve(many));
		app.workspace.lastOpen = ['other.md', 'n7.md', 'n3.md'];
		await view.refresh();
		expect(texts().slice(0, 4)).toEqual(['Recent', 'n7', 'n3', 'Prompts (120)']);
		const rows = () => texts().filter((text) => /^n\d/.test(text ?? '')).length - 2;
		expect(rows()).toBe(50);
		press('Show 50 more');
		press('Show 20 more');
		expect(rows()).toBe(120);
	});

	it('filters by name', async () => {
		const { elements, texts } = await open(() => Promise.resolve(ITEMS));
		const search = elements().find((el) => el.tag === 'input');
		if (!search) throw new Error('no search box');
		search.value = 'BET';
		search.dispatch('input');
		expect(texts()).toEqual(['Prompts (1)', 'beta']);
		search.value = 'zzz';
		search.dispatch('input');
		expect(texts()).toEqual(['No note with this name.']);
	});

	it('shows an error instead of staying empty, and an older load never replaces a newer one', async () => {
		const failed = await open(() => Promise.reject(new Error('boom')));
		expect(failed.texts()).toContain('boom');

		const pending: Array<(items: LibraryItem[]) => void> = [];
		let first = true;
		const { view, texts } = await open(() => {
			if (first) return ((first = false), Promise.resolve([]));
			return new Promise((resolve) => pending.push(resolve));
		});
		const older = view.refresh();
		const newer = view.refresh();
		pending[1]?.([item('new', 'prompt')]);
		pending[0]?.([item('old', 'prompt')]);
		await Promise.all([older, newer]);
		expect(texts()).toEqual(['Prompts (1)', 'new']);
	});
});
