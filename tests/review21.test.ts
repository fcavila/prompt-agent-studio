import fs from 'fs';
import os from 'os';
import path from 'path';
import { createChangelogRecorder } from '../src/changelog/changelogListener';
import { testRegex } from '../src/evals/safeRegex';
import { runEval } from '../src/evals/runEval';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { loadLibrary } from '../src/library/library';
import PromptAgentStudioPlugin from '../src/main';
import { isPrivateAddress } from '../src/providers/compatible';
import { getProviderAccess, peekProviderKey, setProviderKey } from '../src/settings/providerKeys';
import { DEFAULT_SETTINGS } from '../src/settings/settingsSchema';
import type { PluginSettings } from '../src/settings/settingsSchema';
import StudioSettingTab from '../src/settings/StudioSettingTab';
import { VaultStorage } from '../src/storage/vaultStorage';
import { importItems, scanForImport } from '../src/targets/importItems';
import { syncInstructions } from '../src/targets/syncInstructions';
import { syncNoteToTarget } from '../src/targets/syncTarget';
import { listSnapshots, restoreSnapshot, saveSnapshot } from '../src/versions/snapshots';
import { App, Notice, Setting, stringifyYaml } from './__mocks__/obsidian';
import type { ElementStub } from './__mocks__/obsidian';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';
import { useWorker } from './helpers/worker';

/** One test per defect confirmed from the adversarial review of 2026-12-27 (H = also in 2.0, L = lab). */

let dir: string;
let app: App;
let settings: PluginSettings;
let shown: string[];

beforeAll(() => {
	useMoment();
	useWorker();
});
beforeEach(() => {
	dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pas-review-')));
	app = new App();
	shown = [];
	settings = makeSettings({ targetFolders: { 'claude-skills': dir } });
	Notice.instances = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const SKILL = {
	type: 'skill',
	descricao: 'Resume contratos longos. Use quando receber um contrato em PDF.',
	destinos: ['claude-skills'],
};
const skillFile = (name: string) => path.join(dir, name, 'SKILL.md');
const read = (file: string) => fs.readFileSync(file, 'utf8');

/** `answers` holds one function per expected dialog; it may touch the disk before replying. */
function deps(file: Awaited<ReturnType<typeof addNote>>, answers: Array<() => boolean> = []) {
	return {
		app: asApp(app),
		file,
		settings,
		saveSettings: () => Promise.resolve(),
		confirmOverwrite: (_path: string, change: { current: string }) => {
			shown.push(change.current);
			return Promise.resolve(answers.shift()?.() ?? false);
		},
		confirmRemoveOld: () => Promise.resolve(false),
		confirmSecret: () => Promise.resolve(answers.shift()?.() ?? false),
	};
}
const sync = (file: Awaited<ReturnType<typeof addNote>>, answers?: Array<() => boolean>) =>
	syncNoteToTarget({ ...deps(file, answers), targetId: 'claude-skills' });

async function addAt(folder: string, name: string, frontmatter: Record<string, unknown>, body: string) {
	const file = await app.vault.create(`${folder}/${name}.md`, `---\n${stringifyYaml(frontmatter)}---\n${body}`);
	app.metadataCache.setFileCache(file.path, { frontmatter });
	return file as unknown as Awaited<ReturnType<typeof addNote>>;
}

describe('H1: a file edited while the dialog is open', () => {
	it('shows the new content before replacing it', async () => {
		const file = await addNote(app, 'a', SKILL, 'one');
		await sync(file);
		fs.appendFileSync(skillFile('a'), 'first\n');
		const editAgain = () => {
			fs.appendFileSync(skillFile('a'), 'second\n');
			return true;
		};
		expect((await sync(file, [editAgain, () => false])).ok).toBe(false);
		expect(shown.map((text) => text.includes('second'))).toEqual([false, true]);
		expect(read(skillFile('a'))).toContain('second');
		expect((await sync(file, [() => true])).ok).toBe(true);
		expect(read(skillFile('a'))).not.toContain('second');
	});

	it('asks when the file appears during the key warning', async () => {
		const file = await addNote(app, 'k', SKILL, `use sk-${'a1'.repeat(20)}`);
		const appear = () => {
			fs.mkdirSync(path.join(dir, 'k'));
			fs.writeFileSync(skillFile('k'), '---\nname: k\n---\nmine\n');
			return true;
		};
		expect((await sync(file, [appear, () => false])).ok).toBe(false);
		expect(read(skillFile('k'))).toContain('mine');
	});

	it('does the same for an instructions block and keeps the text around it', async () => {
		const shared = path.join(dir, 'AGENTS.md');
		const file = await addNote(app, 'regras', { type: 'instructions' }, 'one');
		settings.instructionFiles = { [file.path]: { [shared]: '' } };
		await syncInstructions(deps(file));
		const replace = (from: string, to: string) => fs.writeFileSync(shared, read(shared).replace(from, to));
		replace('one', 'first');
		const editAgain = () => {
			replace('first', 'second');
			fs.appendFileSync(shared, 'outside\n');
			return true;
		};
		expect(await syncInstructions(deps(file, [editAgain, () => false]))).toEqual([]);
		expect(read(shared)).toMatch(/second[\s\S]*outside/);
		expect(await syncInstructions(deps(file, [() => true]))).toEqual([shared]);
		expect(read(shared)).toMatch(/one[\s\S]*outside/);
	});
});

describe('H2: two notes with the same name', () => {
	it('blocks the second one and names the first, until one is renamed', async () => {
		const first = await addAt('A', 'x', SKILL, 'text A');
		const second = await addAt('B', 'x', SKILL, 'text B');
		await sync(first);
		expect(await sync(second)).toMatchObject({ ok: false, reason: 'taken' });
		expect(Notice.instances.at(-1)?.message).toContain('A/x.md');
		expect(shown).toEqual([]);
		expect(read(skillFile('x'))).toContain('text A');
		const states = (await loadLibrary(asApp(app), settings)).map((item) => [item.file.path, item.destinations[0]?.state]);
		expect(states.sort()).toEqual([['A/x.md', 'synced'], ['B/x.md', 'blocked']]);
		expect((await sync(first)).ok).toBe(true);
	});

	it('a deleted note, or one no longer sent there, does not block', async () => {
		const first = await addAt('A', 'x', SKILL, 'text A');
		const second = await addAt('B', 'x', SKILL, 'text B');
		await sync(first);
		app.metadataCache.setFileCache('A/x.md', { frontmatter: { ...SKILL, destinos: [] } });
		expect((await sync(second, [() => true])).ok).toBe(true);
	});

	it('blocks the same block name in one instructions file', async () => {
		const shared = path.join(dir, 'AGENTS.md');
		const first = await addAt('A', 'regras', { type: 'instructions' }, 'text A');
		const second = await addAt('B', 'regras', { type: 'instructions' }, 'text B');
		settings.instructionFiles = { [first.path]: { [shared]: '' }, [second.path]: { [shared]: '' } };
		expect(await syncInstructions(deps(first))).toEqual([shared]);
		expect(await syncInstructions(deps(second))).toEqual([]);
		expect(read(shared)).toContain('text A');
	});
});

/** Windows only lets some users create file links. */
const canLink = (() => {
	const probe = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-link-'));
	try {
		fs.symlinkSync(path.join(probe, 'a'), path.join(probe, 'b'), 'file');
		return true;
	} catch {
		return false;
	} finally {
		fs.rmSync(probe, { recursive: true, force: true });
	}
})();

(canLink ? it : it.skip)('H3: writing to a file that is a link updates the linked file and keeps the link', async () => {
	const real = path.join(dir, 'real.md');
	fs.writeFileSync(real, 'old');
	fs.mkdirSync(path.join(dir, 's'));
	fs.symlinkSync(real, skillFile('s'), 'file');
	expect((await sync(await addNote(app, 's', SKILL, 'new text'), [() => true])).ok).toBe(true);
	expect(fs.lstatSync(skillFile('s')).isSymbolicLink()).toBe(true);
	expect(read(real)).toContain('new text');
});

it('H4: an edit that kept the modification time is still shown before being replaced', async () => {
	const file = await addNote(app, 'a', SKILL, 'one');
	await sync(file);
	fs.appendFileSync(skillFile('a'), 'mine\n');
	const mark = Object.values(settings.targetMarks?.['claude-skills'] ?? {})[0];
	if (!mark) throw new Error('no mark');
	mark.mtimeMs = fs.statSync(skillFile('a')).mtimeMs;
	expect((await sync(file)).ok).toBe(false);
	expect(shown).toHaveLength(1);
	expect(read(skillFile('a'))).toContain('mine');
});

describe('H5: import', () => {
	const importDeps = () => {
		const vaultStorage = new VaultStorage(asApp(app));
		return { app: asApp(app), vaultStorage, settings, saveSettings: () => Promise.resolve(), folder: 'S' };
	};

	it('refuses a file that changed after it was listed, then imports it from a new list', async () => {
		fs.mkdirSync(path.join(dir, 'i'));
		fs.writeFileSync(skillFile('i'), '---\nname: i\ndescription: d\n---\nold\n');
		const { candidates } = scanForImport(settings);
		fs.appendFileSync(skillFile('i'), 'new\n');
		const refused = await importItems(importDeps(), candidates);
		expect([refused.created.length, refused.failed.length]).toEqual([0, 1]);
		expect(app.vault.getMarkdownFiles()).toEqual([]);
		const { created } = await importItems(importDeps(), scanForImport(settings).candidates);
		expect(await app.vault.read(created[0] as never)).toContain('new');
	});
});

describe('H8: external changelog', () => {
	it('is not shared by two agents with the same name', async () => {
		jest.useFakeTimers();
		const recorder = createChangelogRecorder({
			app: asApp(app),
			vaultStorage: new VaultStorage(asApp(app)),
			getSettings: () => ({ changelogTarget: 'external', changelogFolder: 'Log' }),
		});
		const body = (text: string) => replaceSectionContent(generateAgentBody(), 'system-prompt', `## System Prompt\n\n${text}\n`);
		for (const folder of ['A', 'B']) {
			const file = await addAt(folder, 'x', { type: 'agent' }, body('one'));
			await recorder.seed(file);
			await app.vault.process(file, (raw: string) => raw.replace('one', 'two'));
			await recorder.handleSettled(file);
		}
		jest.useRealTimers();
		const log = await app.vault.read(app.vault.getAbstractFileByPath('Log/x-changelog.md') as never);
		expect(log.match(/^- /gm)).toHaveLength(1);
		expect(Notice.instances.map(({ message }) => message).join()).toContain('A/x.md');
	});
});

describe('L1: the key of the compatible server', () => {
	it.each([
		['https://openrouter.ai/api/v1', true],
		['http://localhost:11434/v1', true],
		['http://127.0.0.1:1234/v1', true],
		['http://[::1]:1234/v1', true],
		['http://192.168.0.10:11434/v1', false],
		['http://localhost.example.com/v1', false],
		['http://127.example.com/v1', false],
	])('%s may receive it: %s', (url, allowed) => {
		expect(isPrivateAddress(url)).toBe(allowed);
		const withUrl = makeSettings({ customBaseUrl: url });
		expect(getProviderAccess(asApp(app), withUrl, 'custom').ok).toBe(true);
		setProviderKey(asApp(app), 'custom', 'k');
		expect(getProviderAccess(asApp(app), withUrl, 'custom').ok).toBe(allowed);
	});

	it('is removed when the server changes, not when only the path does', () => {
		const plugin = {
			settings: { ...DEFAULT_SETTINGS, customBaseUrl: 'https://a.com/v1' },
			saveSettings: () => Promise.resolve(),
		} as unknown as PromptAgentStudioPlugin;
		const tab = new StudioSettingTab(asApp(app), plugin);
		tab.display();
		setProviderKey(asApp(app), 'custom', 'k');
		const change = (url: string) => {
			const row = (tab.containerEl as unknown as ElementStub).children.find(
				(child): child is Setting => child instanceof Setting && child.nameText.startsWith('Address of the')
			);
			row?.components[0]?.setValue(url);
			row?.components[0]?.inputEl.dispatch('blur');
			return peekProviderKey(asApp(app), plugin.settings, 'custom');
		};
		expect(change('https://a.com/v2')).toBe('k');
		expect(change('https://b.com/v2')).toBeNull();
	});
});

it('L3: stopping starts no judge call and keeps the answer', async () => {
	const model = { provider: 'openai', model: 'm' } as const;
	let calls = 0;
	const [result] = await runEval(
		{
			type: 'prompt',
			cases: [{ name: '1', input: '', variables: new Map(), criteria: [{ kind: 'json' }, { kind: 'judge', question: 'q' }] }],
			versions: [{ label: 'v1', text: 't' }],
			models: [model],
			repetitions: 1,
			judge: model,
		},
		{
			call: () => Promise.resolve({ ok: true, text: `${++calls}`, truncated: false, usage: {} }),
			isStopped: () => calls > 0,
			onProgress: () => undefined,
		}
	);
	expect(calls).toBe(1);
	expect(result?.attempts[0]?.verdicts.map(({ passed }) => passed)).toEqual([true, undefined]);
});

it('L4: a pattern that never ends is stopped without blocking', async () => {
	expect(await testRegex('^a', 'i', 'Abc')).toBe(true);
	expect(await testRegex('^b', '', 'Abc')).toBe(false);
	let ticks = 0;
	const timer = setInterval(() => ticks++, 10);
	expect(await testRegex('^(a+)+$', '', `${'a'.repeat(60)}!`, 400)).toBeUndefined();
	clearInterval(timer);
	expect(ticks).toBeGreaterThan(5);
});

it('L6: a note edited while its copy is being saved is not restored over', async () => {
	const vaultStorage = new VaultStorage(asApp(app));
	const versionDeps = { app: asApp(app), vaultStorage };
	const file = await addNote(app, 'p', { type: 'prompt' }, 'one');
	await saveSnapshot(versionDeps, file, '');
	const [first] = await listSnapshots(asApp(app), file.path);
	const edit = (from: string, to: string) =>
		app.vault.process(file, (raw: string) => raw.replace(from, to));
	await edit('one', 'two');
	const create = vaultStorage.createNote.bind(vaultStorage);
	jest.spyOn(vaultStorage, 'createNote').mockImplementationOnce(async (...args) => {
		const note = await create(...args);
		await edit('two', 'three');
		return note;
	});
	await expect(restoreSnapshot(versionDeps, file, first!)).rejects.toThrow('changed');
	expect(await app.vault.read(file)).toContain('three');
	await restoreSnapshot(versionDeps, file, first!);
	expect(await app.vault.read(file)).toContain('one');
});
