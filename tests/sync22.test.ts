import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { invisibleCharacters, isProgram, linkedHosts } from '../src/quality/inspect';
import * as externalFiles from '../src/sync/claudeCodeSync';
import { COPIES_PER_FILE, FileHistory } from '../src/sync/fileHistory';
import { HistoryModal } from '../src/sync/HistoryModal';
import { SyncPreviewModal } from '../src/sync/SyncPreviewModal';
import { previewUndo, undo } from '../src/sync/undo';
import { runSync } from '../src/targets/applySync';
import { scanForImport } from '../src/targets/importItems';
import { planNote, planNotes } from '../src/targets/planSync';
import type { PlanItem } from '../src/targets/planSync';
import { TARGETS } from '../src/targets/registry';
import { suggestFolder } from '../src/targets/targetState';
import { App, ElementStub, Notice, Setting } from './__mocks__/obsidian';
import { memoryStore } from './helpers/sync';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';

/** Preview, undo, inspection and folder detection (2.1.5), against real files in a temporary folder. */

let dir: string;
let app: App;
let settings: PluginSettings;
let store: ReturnType<typeof memoryStore>;
let history: FileHistory;

beforeAll(useMoment);
beforeEach(() => {
	dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pas-sync22-')));
	app = new App();
	settings = makeSettings({ targetFolders: { 'claude-skills': dir } });
	store = memoryStore();
	history = new FileHistory(store);
	Notice.instances = [];
});
afterEach(() => {
	jest.restoreAllMocks();
	fs.rmSync(dir, { recursive: true, force: true });
});

type Note = Awaited<ReturnType<typeof addNote>>;
const SKILL = { type: 'skill', descricao: 'Resume contratos longos quando receber um PDF.', destinos: ['claude-skills'] };
const at = (...parts: string[]) => path.join(dir, ...parts);
const read = (...parts: string[]) => fs.readFileSync(at(...parts), 'utf8');
const write = (relative: string, text: string) => {
	fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
	fs.writeFileSync(at(relative), text);
};
const all = (items: PlanItem[]) => items.filter((item) => item.state !== 'blocked');
const sync = (files: Note[], choose: (items: PlanItem[], again: boolean) => PlanItem[] | undefined = all) =>
	runSync(
		{
			app: asApp(app),
			settings,
			history,
			saveSettings: () => Promise.resolve(),
			choose: (items, again) => Promise.resolve(choose(items, again)),
		},
		files
	);
const edit = (file: Note, from: string, to: string) => app.vault.process(file, (raw) => raw.replace(from, to));
const lastCopy = async () => {
	const [copy] = await history.list();
	if (!copy) throw new Error('no copy');
	return copy;
};
const undoLast = async () => {
	const copy = await lastCopy();
	return undo(history, settings, copy, previewUndo(copy));
};

describe('plan', () => {
	it('says what would happen to every file and writes nothing', async () => {
		const files = [
			await addNote(app, 'changed', SKILL, 'one'),
			await addNote(app, 'edited', SKILL, 'one'),
			await addNote(app, 'equal', SKILL, 'one'),
		];
		await sync(files);
		await edit(files[0]!, 'one', 'two');
		fs.appendFileSync(at('edited', 'SKILL.md'), 'mine\n');
		files.push(await addNote(app, 'fresh', SKILL, `sk-${'a1'.repeat(20)}`), await addNote(app, 'bad', { ...SKILL, descricao: '' }, 'x'));
		files.push(await addNote(app, 'nowhere', { type: 'skill' }, 'x'));
		const before = externalFiles.listTree(dir);
		const items = await planNotes(asApp(app), settings, files);
		expect(items.map((item) => [item.file.basename, item.state])).toEqual([
			['changed', 'vault-changed'],
			['edited', 'disk-changed'],
			['equal', 'synced'],
			['fresh', 'missing'],
			['bad', 'blocked'],
		]);
		expect(items[3]?.secret).toBeTruthy();
		expect(items[4]?.problem?.reason).toBe('no-description');
		expect(externalFiles.listTree(dir)).toEqual(before);
	});

	it('two new notes that want the same file: only the first can be written', async () => {
		const first = await addNote(app, 'x', SKILL, 'A');
		const second = (await app.vault.create('B/x.md', await app.vault.read(first))) as unknown as Note;
		const items = await planNotes(asApp(app), settings, [first, second]);
		expect(items.map((item) => item.state)).toEqual(['missing', 'blocked']);
		expect(items[1]?.problem?.message).toContain('Studio/x.md');
	});

	it('one unreadable note does not stop the others', async () => {
		const good = await addNote(app, 'good', SKILL, 'A');
		const gone = await addNote(app, 'gone', SKILL, 'A');
		const original = app.vault.read.bind(app.vault);
		jest.spyOn(app.vault, 'read').mockImplementation((file) =>
			file.path === gone.path ? Promise.reject(new Error('locked')) : original(file)
		);
		const items = await planNotes(asApp(app), settings, [gone, good]);
		expect(items.map((item) => item.state)).toEqual(['blocked', 'missing']);
	});
});

describe('apply', () => {
	it('writes only what was chosen, and cancelling writes nothing', async () => {
		const files = [await addNote(app, 'a', SKILL, 'A'), await addNote(app, 'b', SKILL, 'B')];
		await sync(files, () => undefined);
		expect(fs.readdirSync(dir)).toEqual([]);
		await sync(files, (items) => items.slice(1));
		expect(fs.readdirSync(dir)).toEqual(['b']);
	});

	it('a note edited while the list is open goes back to the list', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		const rounds: boolean[] = [];
		await runSync(
			{
				app: asApp(app), settings, history, saveSettings: () => Promise.resolve(),
				choose: async (items, again) => {
					rounds.push(again);
					if (again) return undefined;
					await edit(file, 'one', 'two');
					return items;
				},
			},
			[file]
		);
		expect(rounds).toEqual([false, true]);
		expect(fs.readdirSync(dir)).toEqual([]);
	});

	it('a file edited while its copy is being stored is not replaced', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		await sync([file]);
		await edit(file, 'one', 'two');
		const add = store.add.bind(store);
		store.add = (copy) => {
			fs.appendFileSync(at('a', 'SKILL.md'), 'mine\n');
			return add(copy);
		};
		const result = await sync([file], (items, again) => (again ? undefined : items));
		expect(result.written).toEqual([]);
		expect(read('a', 'SKILL.md')).toMatch(/one[\s\S]*mine/);
		expect(await history.list()).toHaveLength(1);
	});

	it('without a copy, nothing is written', async () => {
		store.add = () => Promise.reject(new Error('no space'));
		const result = await sync([await addNote(app, 'a', SKILL, 'one')]);
		expect(result.failed.join()).toContain('no space');
		expect(fs.readdirSync(dir)).toEqual([]);
	});

	it('one failure does not stop the others', async () => {
		const files = [await addNote(app, 'a', SKILL, 'A'), await addNote(app, 'b', SKILL, 'B')];
		const original = externalFiles.writeTargetFileAtomically;
		jest.spyOn(externalFiles, 'writeTargetFileAtomically').mockImplementation((target, text) => {
			if (target.includes(`${path.sep}a${path.sep}`)) throw new Error('EPERM');
			return original(target, text);
		});
		const result = await sync(files);
		expect([result.failed.length, result.written.length]).toEqual([1, 1]);
		expect(store.copies).toHaveLength(1);
	});

	it('the old file of a renamed note stays unless chosen, and never goes before the new one exists', async () => {
		const old = await addNote(app, 'old', SKILL, 'text');
		await sync([old]);
		const marks = settings.targetMarks!['claude-skills']!;
		const file = await addNote(app, 'new', SKILL, 'text');
		marks[file.path] = marks[old.path]!;
		delete marks[old.path];
		await sync([file], (items) => items.filter((item) => item.state === 'remove'));
		expect(fs.readdirSync(dir)).toEqual(['old']);
		await sync([file]);
		expect(fs.readdirSync(dir)).toEqual(['new']);
		await undoLast();
		expect(fs.readdirSync(dir).sort()).toEqual(['new', 'old']);
	});

	it('still offers the old file when the new one is already equal', async () => {
		const old = await addNote(app, 'old', SKILL, 'text');
		await sync([old]);
		const marks = settings.targetMarks!['claude-skills']!;
		const file = await addNote(app, 'new', SKILL, 'text');
		marks[file.path] = marks[old.path]!;
		delete marks[old.path];
		write('new/SKILL.md', read('old', 'SKILL.md').replace('name: old', 'name: new'));
		await sync([file], () => undefined);
		await sync([file]);
		expect(fs.readdirSync(dir)).toEqual(['new']);
	});

	it('several notes share one instructions file in the same sync', async () => {
		const shared = at('AGENTS.md');
		fs.writeFileSync(shared, 'Mine\n');
		const files = [
			await addNote(app, 'a', { type: 'instructions' }, 'one'),
			await addNote(app, 'b', { type: 'instructions' }, 'two'),
		];
		settings.instructionFiles = Object.fromEntries(files.map((file) => [file.path, { [shared]: '' }]));
		const result = await sync(files);
		expect(result.written).toHaveLength(2);
		expect(read('AGENTS.md')).toMatch(/^Mine[\s\S]*one[\s\S]*two/);
	});
});

describe('undo', () => {
	it('brings back an update, the note counts as changed again, and the undo can be undone', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		await sync([file]);
		await edit(file, 'one', 'two');
		await sync([file]);
		const state = async () => (await planNote(asApp(app), settings, file)).items[0]?.state;
		expect(await undoLast()).toBe(true);
		expect(read('a', 'SKILL.md')).toContain('one');
		expect(await state()).toBe('vault-changed');
		await undoLast();
		expect(read('a', 'SKILL.md')).toContain('two');
		expect(await state()).toBe('synced');
	});

	it('does the same for an instructions file', async () => {
		const shared = at('AGENTS.md');
		fs.writeFileSync(shared, 'Mine\n');
		const file = await addNote(app, 'a', { type: 'instructions' }, 'one');
		settings.instructionFiles = { [file.path]: { [shared]: '' } };
		await sync([file]);
		await undoLast();
		expect(read('AGENTS.md')).toBe('Mine\n');
	});

	it('text the user wrote in the file is still protected after an undo', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		write('a/SKILL.md', 'mine\n');
		await sync([file]);
		await undoLast();
		expect(read('a', 'SKILL.md')).toBe('mine\n');
		expect((await planNote(asApp(app), settings, file)).items[0]?.state).toBe('disk-changed');
	});

	it('deletes a file the sync created, but not one that changed since', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		await sync([file]);
		fs.appendFileSync(at('a', 'SKILL.md'), 'mine\n');
		expect(previewUndo(await lastCopy()).action).toBe('edited');
		fs.writeFileSync(at('a', 'SKILL.md'), read('a', 'SKILL.md').replace('mine\n', ''));
		expect(previewUndo(await lastCopy()).action).toBe('delete');
		await undoLast();
		expect(fs.readdirSync(dir)).toEqual([]);
	});

	it('warns about a later change, and stops when the file changes after the question', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		write('a/SKILL.md', 'mine\n');
		await sync([file]);
		fs.appendFileSync(at('a', 'SKILL.md'), 'later\n');
		const copy = await lastCopy();
		const seen = previewUndo(copy);
		expect(seen).toMatchObject({ action: 'restore', changedSince: true });
		fs.appendFileSync(at('a', 'SKILL.md'), 'even later\n');
		expect(await undo(history, settings, copy, seen)).toBe(false);
		expect(read('a', 'SKILL.md')).toContain('even later');
	});

	it('keeps only the last copies of each file', async () => {
		for (let n = 0; n < COPIES_PER_FILE + 5; n++) {
			await history.keep({ path: 'x', note: 'n', before: String(n), after: 'z' });
		}
		await history.keep({ path: 'y', note: 'n', before: null, after: 'z' });
		const copies = await history.list();
		expect(copies.filter((copy) => copy.path === 'x').map((copy) => copy.before)).toEqual(
			Array.from({ length: COPIES_PER_FILE }, (_, n) => String(COPIES_PER_FILE + 4 - n))
		);
		expect(copies).toHaveLength(COPIES_PER_FILE + 1);
	});
});

describe('dialogs', () => {
	const settingsOf = (modal: { contentEl: unknown }) =>
		(modal.contentEl as ElementStub).children.filter((child): child is Setting => child instanceof Setting);

	it('the preview starts with the risky rows off', async () => {
		const files = [
			await addNote(app, 'fine', SKILL, 'A'),
			await addNote(app, 'key', SKILL, `sk-${'a1'.repeat(20)}`),
			await addNote(app, 'mine', SKILL, 'A'),
			await addNote(app, 'bad', { ...SKILL, descricao: '' }, 'A'),
		];
		write('mine/SKILL.md', 'mine\n');
		const items = await planNotes(asApp(app), settings, files);
		const answers: Array<string[] | undefined> = [];
		const answer = (chosen?: PlanItem[]) => answers.push(chosen?.map((item) => item.file.basename));
		const modal = new SyncPreviewModal(asApp(app), items, false, answer);
		modal.open();
		settingsOf(modal).at(-1)?.components.at(-1)?.onClickHandler?.();
		new SyncPreviewModal(asApp(app), items, false, answer).close();
		expect(answers).toEqual([['fine'], undefined]);
	});

	it('the history lists the newest change first', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		await sync([file]);
		await edit(file, 'one', 'two');
		await sync([file]);
		const modal = new HistoryModal(asApp(app), history, settings, () => Promise.resolve());
		modal.open();
		await new Promise((resolve) => setTimeout(resolve, 0));
		const names = settingsOf(modal).map((row) => row.nameText);
		expect(names[0]).toContain('updated');
		expect(names[1]).toContain('created');
	});
});

describe('inspection', () => {
	it.each([
		['a\u200Bb', ['U+200B']],
		['x\u202Ey\u202Ez', ['U+202E']],
		['hi\u{E0041}\u{E0042}', ['U+E0041', 'U+E0042']],
		['\uFEFFstart', []],
		['👨‍👩‍👧 \u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} ação', []],
	])('invisible characters in %j', (text, expected) => expect(invisibleCharacters(text)).toEqual(expected));

	it('finds servers, also behind a user name that imitates another', () => {
		expect(linkedHosts('See https://A.com/x, http://a.com. and https://good.com@evil.io/p')).toEqual(['a.com', 'evil.io']);
	});

	it('knows a program by its name', () => {
		expect(['a/run.SH', 'b.py', 'x.ps1', 'notes.md', 'data.json'].map(isProgram)).toEqual([true, true, true, false, false]);
	});

	it('looks at every file in the folder of a skill', () => {
		const skill = (name: string, body = 'x') => write(`${name}/SKILL.md`, `---\nname: ${name}\ndescription: d\n---\n${body}\n`);
		skill('clean', 'See https://docs.example.com/a');
		skill('programs');
		write('programs/scripts/deep/run.py', 'print(1)');
		skill('hidden');
		write('hidden/references/a.md', 'read\u200Bme https://evil.example');
		skill('binary');
		write('binary/a.bin', 'a\0b');
		const found = Object.fromEntries(scanForImport(settings).candidates.map((item) => [item.baseName, item]));
		expect(found.clean).toMatchObject({ risks: [], hosts: ['docs.example.com'] });
		expect(found.programs?.risks.join()).toContain('scripts/deep/run.py');
		expect(found.hidden?.risks.join()).toContain('U+200B');
		expect(found.hidden?.hosts).toEqual(['evil.example']);
		expect(found.binary?.risks.join()).toContain('a.bin');
	});
});

describe('folder detection', () => {
	it('offers only a folder that exists, and only while none is set', () => {
		jest.spyOn(os, 'homedir').mockReturnValue(dir);
		settings = makeSettings();
		expect(TARGETS.map((target) => suggestFolder(settings, target.id)).filter(Boolean)).toEqual([]);
		fs.mkdirSync(at('.codex', 'agents'), { recursive: true });
		write('.gemini/agents', 'a file');
		expect(suggestFolder(settings, 'codex')).toBe(at('.codex', 'agents'));
		expect(suggestFolder(settings, 'gemini-cli')).toBeUndefined();
		settings.targetFolders = { codex: '/x' };
		expect(suggestFolder(settings, 'codex')).toBeUndefined();
	});
});
