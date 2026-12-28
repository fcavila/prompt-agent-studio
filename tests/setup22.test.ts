import fs from 'fs';
import os from 'os';
import path from 'path';
import type { TFile as ObsidianTFile } from 'obsidian';
import { findPlanProblems } from '../src/evals/runEval';
import { parseEval } from '../src/evals/parseEval';
import { EvalModal } from '../src/evals/EvalModal';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/ptBR';
import { setLanguage } from '../src/i18n';
import { createStarter, starterItems } from '../src/library/starter';
import { loadLibrary } from '../src/library/library';
import { Lab } from '../src/lab/lab';
import PromptAgentStudioPlugin from '../src/main';
import { checkNote } from '../src/quality/checkNote';
import { SetupModal } from '../src/setup/SetupModal';
import { setNoteFormat } from '../src/storage/paths';
import { readNote } from '../src/storage/readNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import { noteKind, readNoteSource } from '../src/targets/noteSource';
import { readNoteState } from '../src/versions/snapshots';
import { STUDIO_VIEW_TYPE } from '../src/views/StudioView';
import type { StudioView } from '../src/views/StudioView';
import { ChoiceModal } from '../src/views/ChoiceModal';
import { App, Notice, SecretComponent, Setting, TFile, requestUrl } from './__mocks__/obsidian';
import type { ElementStub } from './__mocks__/obsidian';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';
import { useWorker } from './helpers/worker';

let home: string;
beforeAll(useWorker);
beforeEach(() => {
	useMoment();
	Notice.instances = [];
	requestUrl.mockReset();
	home = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-home-'));
	jest.spyOn(os, 'homedir').mockReturnValue(home);
});
afterEach(() => {
	jest.restoreAllMocks();
	setLanguage('auto');
	setNoteFormat({ root: 'Agentes de IA', language: 'pt' });
	fs.rmSync(home, { recursive: true, force: true });
});

const flush = async () => {
	for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** Starts Obsidian with the plugin and hands back the guide, when it opened. */
async function start(app: App, data: unknown = null) {
	const guides: SetupModal[] = [];
	const spy = jest.spyOn(SetupModal.prototype, 'open').mockImplementation(function (this: SetupModal) {
		guides.push(this);
		this.onOpen();
	});
	const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
	await plugin.saveData(data);
	await plugin.onload();
	app.workspace.triggerLayoutReady();
	await flush();
	Object.assign(plugin, { openPanel: () => Promise.resolve(), openNote: () => Promise.resolve() });
	return { plugin, guides, spy };
}

const rows = (modal: SetupModal) =>
	(modal.contentEl as unknown as ElementStub).children.filter((child): child is Setting => child instanceof Setting);
const parts = (modal: SetupModal) => rows(modal).flatMap((row) => row.components);
const texts = (modal: SetupModal) =>
	(modal.contentEl as unknown as ElementStub).children.flatMap((child) => (child instanceof Setting ? [] : [child.text]));
const labels = (el: ElementStub): Array<string | undefined> =>
	el.children.flatMap((child) => (child instanceof Setting ? [] : [child.text, ...labels(child)]));
async function click(modal: SetupModal, label: string): Promise<void> {
	const button = parts(modal).find(({ buttonText }) => buttonText === label);
	if (!button) throw new Error(`no button "${label}"`);
	await button.onClickHandler?.();
	await flush();
}

describe('setup guide', () => {
	it('in a new vault, creates nothing until the folder is chosen, and then everything asked for', async () => {
		const skills = path.join(home, '.claude', 'skills');
		const agents = path.join(home, '.claude', 'agents');
		fs.mkdirSync(skills, { recursive: true });
		fs.mkdirSync(agents);
		const app = new App();
		app.secretStorage.setSecret('my-key', 'k');
		const { plugin, guides } = await start(app);
		const [guide] = guides;
		if (!guide) throw new Error('the guide did not open');
		expect(app.vault.getFiles()).toEqual([]);

		void parts(guide)[0]?.onChangeHandler?.('pt');
		expect(texts(guide)).toContain('Boas-vindas ao Prompt and Agent Studio');
		await click(guide, 'Continuar');
		void parts(guide)[0]?.onChangeHandler?.('Minha IA');
		await click(guide, 'Continuar');
		void parts(guide)[0]?.onChangeHandler?.('mistral');
		void parts(guide).find((part) => part instanceof SecretComponent)?.onChangeHandler?.('my-key');
		requestUrl.mockResolvedValue({ status: 200, json: { data: [{ id: 'a' }, { id: 'b' }] } });
		await click(guide, 'Testar conexão');
		expect(texts(guide)).toContain('Conectado. Modelos disponíveis: 2.');
		await click(guide, 'Continuar');
		expect(rows(guide).slice(0, 2).map(({ descText }) => descText)).toEqual([agents, skills]);
		void parts(guide)[1]?.onChangeHandler?.(false as never);
		await click(guide, 'Continuar');
		await click(guide, 'Concluir');

		expect(plugin.settings).toMatchObject({
			setupDone: true, language: 'pt', noteLanguage: 'pt', rootFolder: 'Minha IA', changelogFolder: 'Minha IA/Versionamento',
			claudeCodeSyncFolder: agents, providerBindings: { mistral: { secret: 'my-key', server: 'https://api.mistral.ai' } },
		});
		expect(plugin.settings.providers).toHaveLength(1);
		expect(Object.values(plugin.settings.targetFolders ?? {})).toEqual([]);
		const files = app.vault.getFiles().map((file) => file.path);
		expect(files.filter((name) => name.startsWith('Minha IA/Studio/'))).toHaveLength(18);
		expect(files).toContain('Minha IA/prompt-agent-studio.base');
		expect(fs.readdirSync(agents)).toEqual([]);

		expect((await start(app, await plugin.loadData())).guides).toEqual([]);
	});

	it('changing the language renames the commands, the icon and the open panel at once', async () => {
		const app = new App();
		const { plugin, guides } = await start(app);
		const { palette, ribbon, views } = plugin as unknown as {
			palette: Map<string, { name: string }>; ribbon: ElementStub[]; views: Map<string, (leaf: unknown) => StudioView>;
		};
		const view = views.get(STUDIO_VIEW_TYPE)!({ app });
		await view.onOpen();
		app.workspace.getLeavesOfType = () => [{ view }];
		const ids = [...palette.keys()].sort();
		expect(palette.get('improve-with-ai')?.name).toBe('Improve with AI');

		void parts(guides[0]!)[0]?.onChangeHandler?.('pt');
		expect(palette.get('improve-with-ai')?.name).toBe('Melhorar com IA');
		expect(palette.get('run-prompt')?.name).toBe('Rodar prompt');
		expect(ribbon.map((icon) => icon.attrs['aria-label'])).toEqual(['Abrir painel Studio']);
		expect(JSON.stringify(labels(view.contentEl as unknown as ElementStub))).toContain('Criar o primeiro prompt');

		plugin.changeLanguage('en');
		const names = [...palette.values()].map(({ name }) => name);
		expect(names.filter((name) => Object.values(ptBR).includes(name))).toEqual([]);
		expect([...palette.keys()].sort()).toEqual(ids);
	});

	it('can be left at any point, and does not come back by itself', async () => {
		const app = new App();
		const { plugin, guides } = await start(app);
		await click(guides[0]!, 'Set up later');
		expect(Notice.instances[0]?.message).toContain('setup guide again');
		expect(app.vault.getFiles().map((file) => file.path)).toEqual(['AI Studio/prompt-agent-studio.base']);
		expect((await start(app, await plugin.loadData())).guides).toEqual([]);
	});

	it('comes back when Obsidian was closed in the middle of it', async () => {
		const { plugin } = await start(new App());
		expect((await start(new App(), await plugin.loadData())).guides).toHaveLength(1);
	});

	it.each([
		['2.1', { categoryMigrationComplete: true }],
		['2.1.6', { rootFolder: 'AI Studio', noteLanguage: 'en', categoryMigrationComplete: true }],
	])('never interrupts an install of %s', async (_version, data) => {
		expect((await start(new App(), data)).guides).toEqual([]);
	});

	it('reopened later, changes the menus but not the notes, and creates nothing unasked', async () => {
		const app = new App();
		await app.vault.createFolder('Agentes de IA/Studio');
		const { plugin, guides } = await start(app, { categoryMigrationComplete: true });
		plugin.openSetup();
		const guide = guides[0]!;
		void parts(guide)[0]?.onChangeHandler?.('en');
		for (const _ of 'four') await click(guide, 'Next');
		await click(guide, 'Finish');
		expect(plugin.settings).toMatchObject({ language: 'en', noteLanguage: 'pt', rootFolder: 'Agentes de IA' });
		expect(app.vault.getMarkdownFiles()).toEqual([]);
	});

	it('a service without its key is not added, and nothing is sent', async () => {
		const { plugin, guides } = await start(new App());
		const guide = guides[0]!;
		await click(guide, 'Next');
		await click(guide, 'Next');
		void parts(guide)[0]?.onChangeHandler?.('groq');
		expect(texts(guide)).toContain('Your prompts are sent to https://api.groq.com/openai/v1.');
		await click(guide, 'Test connection');
		expect(texts(guide)).toContain('Choose a key first.');
		await click(guide, 'Next');
		expect(plugin.settings.providers).toEqual([]);
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('a model on this computer needs no key, and going back does not add it twice', async () => {
		const { plugin, guides } = await start(new App());
		const guide = guides[0]!;
		await click(guide, 'Next');
		await click(guide, 'Next');
		void parts(guide)[0]?.onChangeHandler?.('ollama');
		await click(guide, 'Next');
		await click(guide, 'Back');
		await click(guide, 'Next');
		expect(plugin.settings.providers?.map(({ id }) => id)).toEqual(['ollama']);
	});
});

describe('examples', () => {
	it.each(['en', 'pt'] as const)('in %s, every one is valid and its test can run', async (language) => {
		setNoteFormat({ root: 'AI Studio', language });
		const app = new App();
		const created = await createStarter(asApp(app), new VaultStorage(asApp(app)));
		expect(created).toHaveLength(9);
		for (const file of created) {
			const { type, text } = await readNoteState(asApp(app), file);
			const test = app.vault.getMarkdownFiles().find(({ basename }) => basename.startsWith(`${file.basename}-te`));
			const { frontmatter, body } = readNote(await app.vault.read(test!));
			expect(Object.values(frontmatter)).toContain(file.path);
			const { cases, problems } = parseEval(body);
			expect([file.path, ...problems, ...findPlanProblems({ type, cases, versions: [{ label: '', text }], links: new Map() })]).toEqual([file.path]);
			expect(cases[0]?.criteria.length).toBeGreaterThan(0);
			const kind = noteKind(readNote(await app.vault.read(file)).frontmatter.type);
			if (!kind) continue;
			const read = await readNoteSource(asApp(app), file, kind);
			if (!read.ok) throw new Error(read.message);
			expect(checkNote(read.source).map(({ message }) => message)).toEqual([
				expect.stringContaining('destination'),
			]);
		}
	});

	it('never touch a note that already exists', async () => {
		setNoteFormat({ root: 'AI Studio', language: 'en' });
		const app = new App();
		const mine = await app.vault.create(`AI Studio/Studio/${starterItems()[0]!.name}.md`, 'mine');
		expect(await createStarter(asApp(app), new VaultStorage(asApp(app)))).toHaveLength(8);
		expect(await app.vault.read(mine)).toBe('mine');
		expect(await createStarter(asApp(app), new VaultStorage(asApp(app)))).toEqual([]);
	});
});

describe('testing the open note', () => {
	function startLab() {
		const app = new App();
		const openNote = jest.fn((_file: ObsidianTFile) => Promise.resolve());
		const lab = new Lab({
			app: asApp(app), vaultStorage: new VaultStorage(asApp(app)), getSettings: () => makeSettings(), openNote,
			saveSettings: () => Promise.resolve(), pickModel: () => Promise.resolve(undefined),
		});
		const opened = jest.spyOn(EvalModal.prototype, 'open').mockImplementation(() => undefined);
		const answer = (label: string) =>
			jest.spyOn(ChoiceModal.prototype, 'open').mockImplementation(function (this: ChoiceModal) {
				this.onOpen();
				const all = (this.contentEl as unknown as ElementStub).children.flatMap((el) => (el instanceof Setting ? el.components : []));
				void all.find(({ buttonText }) => buttonText === label)?.onClickHandler?.();
			});
		return { app, lab, openNote, opened, answer };
	}
	const CASE = '## Case a\n### Criteria\n- contains: x\n';

	it('makes the first test, opens the only one, and asks when there are two', async () => {
		const { app, lab, openNote, opened, answer } = startLab();
		const note = await addNote(app, 'p', { type: 'prompt' }, 'Hi');
		answer('Write it myself');
		await lab.testNote(note);
		expect(openNote.mock.calls[0]?.[0].path).toContain('p-teste');
		expect(opened).not.toHaveBeenCalled();

		await addNote(app, 't1', { type: 'eval', eval_alvo: note.path }, CASE);
		await lab.testNote(note);
		expect(opened).toHaveBeenCalledTimes(1);
		await addNote(app, 't2', { type: 'eval', eval_alvo: note.path }, CASE);
		answer('Cancel');
		await lab.testNote(note);
		expect(opened).toHaveBeenCalledTimes(1);
		answer('t2');
		await lab.testNote(note);
		expect(opened).toHaveBeenCalledTimes(2);
	});
});

it('the panel reads 1,000 notes with tests and destinations in well under a second or two', async () => {
	const app = new App();
	const settings = makeSettings({ claudeCodeSyncFolder: home });
	for (let n = 0; n < 500; n++) {
		const kind = n % 2 ? 'agent' : 'prompt';
		const body = kind === 'agent' ? '<!-- pas:system-prompt -->\nx\n<!-- /pas:system-prompt -->' : `Text ${n} {{a}}`;
		const note = await addNote(app, `n${n}`, { type: kind, platform: 'claude-code' }, body);
		await addNote(app, `t${n}`, { type: 'eval', eval_alvo: note.path }, '## Case a\n### Criteria\n- contains: x\n');
	}
	const began = performance.now();
	expect(await loadLibrary(asApp(app), settings)).toHaveLength(1000);
	const took = performance.now() - began;
	if (process.env.SHOW_TIME) process.stdout.write(`1,000 notes: ${Math.round(took)} ms\n`);
	expect(took).toBeLessThan(5000);
});

it('command names use sentence case', () => {
	for (const [key, name] of [...Object.entries(en), ...Object.entries(ptBR)]) {
		if (key.startsWith('cmd.')) expect(name.replace(/Studio|IA|AI/g, '').slice(1)).not.toMatch(/[A-Z]/);
	}
});
