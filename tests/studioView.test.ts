import type { TFile as ObsidianTFile, WorkspaceLeaf } from 'obsidian';
import type { LibraryItem } from '../src/library/library';
import { StudioView } from '../src/views/StudioView';
import type { StudioViewActions } from '../src/views/StudioView';
import { App, ElementStub, TFile } from './__mocks__/obsidian';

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
		runEval: (file) => calls.push(`eval ${file.basename}`),
		compareRuns: (file) => calls.push(`compare ${file.basename}`),
	};
	const view = new StudioView({ app: new App() } as unknown as WorkspaceLeaf, actions);
	await view.onOpen();
	const elements = () => all(view.contentEl as unknown as ElementStub);
	const click = (find: (el: ElementStub) => boolean) => elements().find(find)?.dispatch('click');
	return { view, calls, elements, click, texts: () => elements().map((el) => el.text).filter(Boolean) };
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
		for (const icon of ['alert-triangle', 'map-pin', 'upload', 'download', 'folder-sync', 'undo-2']) {
			click((el) => el.attrs['data-icon'] === icon);
		}
		expect(calls).toEqual(['open alfa', 'change Skills', 'issues 1', 'destinations alfa', 'sync alfa', 'import', 'sync all', 'history']);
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
