import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { TFile as ObsidianTFile } from 'obsidian';
import { buildComparableSnapshot } from '../src/agents/changelogDiff';
import { setGate } from '../src/gate';
import { Governance, readGovernanceSettings } from '../src/governance';
import type { GovernanceSettings } from '../src/governance';
import { detectTraits } from '../src/governance/detect';
import { generateInventoryBase } from '../src/governance/inventoryBase';
import { DATA_TYPES, TRAITS, readRecord, riskOf, writeRecord } from '../src/governance/record';
import type { RecordDraft } from '../src/governance/record';
import { RecordModal } from '../src/governance/RecordModal';
import { simulatedSeller } from '../src/governance/simulatedSeller';
import { setLanguage } from '../src/i18n';
import { loadLibrary } from '../src/library/library';
import { BlockedError, openRun } from '../src/privacy/outgoing';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { setNoteFormat } from '../src/storage/paths';
import { readNote } from '../src/storage/readNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import { FileHistory } from '../src/sync/fileHistory';
import { SyncPreviewModal, needsDecision } from '../src/sync/SyncPreviewModal';
import { previewUndo, undo } from '../src/sync/undo';
import { runSync } from '../src/targets/applySync';
import { removeBlock, writeBlock } from '../src/targets/instructionBlock';
import type { PlanItem } from '../src/targets/planSync';
import { App, ElementStub, Notice, Setting, parseYaml } from './__mocks__/obsidian';
import { memoryStore } from './helpers/sync';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';

beforeAll(useMoment);
beforeEach(() => {
	setLanguage('en');
	setNoteFormat({ root: 'Agentes de IA', language: 'pt' });
	Notice.instances = [];
});
afterEach(() => jest.restoreAllMocks());

const DRAFT: RecordDraft = { owner: 'Ana', purpose: 'Resumir', data: ['internal'], traits: [], riskReason: '', status: 'draft' };

describe('record', () => {
	it.each([
		[[], ['public'], 'low'],
		[[], ['internal'], 'low'],
		[[], ['public', 'personal'], 'medium'],
		[[], ['confidential'], 'medium'],
		[['files'], ['public'], 'medium'],
		[['published'], ['public'], 'medium'],
		[['people'], ['public'], 'high'],
		[['commands', 'files'], ['personal'], 'high'],
	] as const)('%j with %j is %s', (traits, data, risk) => {
		expect(riskOf({ traits: [...traits], data: [...data] })).toBe(risk);
	});

	it.each(['pt', 'en'] as const)('written in %s, is read back the same in either language', (language) => {
		setNoteFormat({ root: 'Agentes de IA', language });
		const draft: RecordDraft = { ...DRAFT, data: [...DATA_TYPES], traits: [...TRAITS], chosenRisk: 'medium', riskReason: 'só leitura', status: 'review' };
		const frontmatter: Record<string, unknown> = { type: 'prompt', status: 'mine', owner: 'mine' };
		writeRecord(frontmatter, draft);
		expect(frontmatter).toMatchObject({ status: 'mine', owner: 'mine' });
		expect(Object.keys(frontmatter).slice(3).every((key) => key.startsWith('gov_'))).toBe(true);
		setNoteFormat({ root: 'Agentes de IA', language: language === 'pt' ? 'en' : 'pt' });
		expect(readRecord(frontmatter)).toMatchObject({ ...draft, calculatedRisk: 'high', risk: 'medium', isComplete: true });
		writeRecord(frontmatter, DRAFT);
		expect(Object.keys(frontmatter).filter((key) => /reason|motivo/.test(key))).toEqual([]);
		expect(Object.keys(frontmatter)).toHaveLength(9);
	});

	it('what was typed by hand is understood, but approves nothing and lowers no risk without a reason', () => {
		const typed = { gov_dados: 'Publico, PESSOAL, outro', gov_risco: 'Baixo', gov_situacao: 'aprovado' };
		expect(readRecord(typed)).toMatchObject({ data: ['public', 'personal'], risk: 'medium', isComplete: false });
		expect(readRecord({ ...typed, gov_risco_motivo: 'dados fictícios' }).risk).toBe('low');
		expect(readRecord({ gov_risco: 7, gov_dados: { a: 1 }, gov_situacao: null })).toMatchObject({ risk: undefined, status: 'draft' });
	});

	it('a tool added later raises the risk without touching the note', () => {
		const frontmatter: Record<string, unknown> = {};
		writeRecord(frontmatter, DRAFT);
		expect(readRecord(frontmatter).risk).toBe('low');
		expect(readRecord(frontmatter, ['commands']).risk).toBe('high');
	});

	it('is not part of the history of an agent', () => {
		const region = { content: 'x', openLine: 0, closeLine: 0 };
		const sections = { 'system-prompt': region, exemplos: region } as unknown as Parameters<typeof buildComparableSnapshot>[2];
		const frontmatter: Record<string, unknown> = { type: 'agent' };
		const before = buildComparableSnapshot(frontmatter, 'x', sections);
		writeRecord(frontmatter, DRAFT);
		expect(buildComparableSnapshot(frontmatter, 'x', sections)).toEqual(before);
	});
});

describe('what the settings of a note allow', () => {
	const agent = (over: Record<string, unknown>) => detectTraits({ type: 'agent', ...over }, '');
	it.each([
		['no destination', {}, []],
		['no limit', { destinos: ['claude-code'] }, ['commands', 'files']],
		['only reading', { destinos: ['claude-code'], cc_tools: 'Read, Grep' }, []],
		['a list', { destinos: ['claude-code'], cc_tools: ['Read', 'Write'] }, ['files']],
		['some commands', { destinos: ['claude-code'], cc_tools: 'Read, Bash(git log *, git diff *)' }, ['commands']],
		['commands denied', { destinos: ['claude-code'], cc_disallowed_tools: 'Bash' }, ['files']],
		['some commands denied', { destinos: ['claude-code'], cc_disallowed_tools: 'Bash(rm *), Write, Edit' }, ['commands']],
		['one of two without a limit', { destinos: ['claude-code', 'codex'], cc_tools: 'Read' }, ['commands', 'files']],
		['Copilot', { destinos: ['copilot'], copilot_tools: ['read', 'edit'] }, ['files']],
		['every tool of Gemini', { destinos: ['gemini-cli'], gemini_tools: ['*'] }, ['commands', 'files']],
		['Cursor reading only', { destinos: ['cursor'], cursor_readonly: true }, []],
	])('agent: %s', (_name, over, expected) => {
		expect(agent(over).sort()).toEqual(expected);
	});

	it('skills and prompts', () => {
		expect(detectTraits({ type: 'skill', skill_allowed_tools: 'Read Bash(git *)' }, '')).toEqual(['commands']);
		expect(detectTraits({ type: 'skill' }, 'Changes: !`git diff`')).toEqual(['commands']);
		expect(detectTraits({ type: 'skill' }, 'Say `hello`!')).toEqual([]);
		expect(detectTraits({ type: 'prompt', cc_tools: 'Bash' }, '!`x`')).toEqual([]);
	});
});

const rows = (el: unknown) => (el as ElementStub).children.filter((child): child is Setting => child instanceof Setting);
const named = (el: unknown, name: string) => rows(el).find(({ nameText }) => nameText === name)?.components[0];

async function start(app: App, on = true, key = 'TEST-FOREVER') {
	let current: GovernanceSettings = { ...readGovernanceSettings({}), enabled: on };
	const synced: string[] = [];
	const governance = new Governance(
		{
			app: asApp(app),
			getVaultStorage: () => new VaultStorage(asApp(app)),
			syncNote: (file) => (synced.push(file.basename), Promise.resolve()),
			refreshPanel: () => undefined,
			getPluginSettings: () => makeSettings(),
			pickModel: () => Promise.resolve(undefined),
			getSettings: () => current,
			saveSettings: (next) => ((current = next), Promise.resolve()),
		},
		simulatedSeller
	);
	await (governance as unknown as { license: { activate(key: string): Promise<unknown> } }).license.activate(key);
	const forms: RecordModal[] = [];
	jest.spyOn(RecordModal.prototype, 'open').mockImplementation(function (this: RecordModal) {
		forms.push(this);
		this.onOpen();
	});
	return { governance, forms, synced, settings: () => current };
}
const flush = async () => {
	for (let n = 0; n < 5; n++) await new Promise((resolve) => setImmediate(resolve));
};
const save = async (form: RecordModal) => {
	await rows(form.contentEl).flatMap(({ components }) => components).find(({ buttonText }) => buttonText === 'Save')?.onClickHandler?.();
	await flush();
};
const propertiesOf = async (app: App, file: ObsidianTFile) => readNote(await app.vault.read(file)).frontmatter;

describe('form', () => {
	it('records the answers, and creates the inventory once', async () => {
		const app = new App();
		const { governance, forms, settings } = await start(app);
		app.saveLocalStorage('prompt-agent-studio-approver', 'Ana');
		const file = await addNote(app, 'p', { type: 'prompt' }, 'texto');
		await governance.openRecord(file);
		const form = forms[0]!;
		expect(named(form.contentEl, 'Owner')?.value).toBe('Ana');
		named(form.contentEl, 'Purpose')?.onChangeHandler?.('Resumir');
		named(form.contentEl, 'Personal')?.onChangeHandler?.(true as never);
		await save(form);
		expect(await propertiesOf(app, file)).toEqual({
			type: 'prompt', gov_responsavel: 'Ana', gov_finalidade: 'Resumir', gov_dados: ['pessoal'], gov_risco: 'médio',
			gov_risco_respostas: [], gov_situacao: 'rascunho',
		});
		expect(readNote(await app.vault.read(file)).body).toBe('texto');
		const base = app.vault.getAbstractFileByPath('Agentes de IA/inventario-de-ia.base');
		expect(base).toBeTruthy();
		expect(settings().inventoryShipped).toBe(true);
	});

	it('a different risk needs a reason, and what the tools allow cannot be turned off', async () => {
		const app = new App();
		const { governance, forms } = await start(app);
		const file = await addNote(app, 'a', { type: 'agent', destinos: ['claude-code'] }, 'x');
		await governance.openRecord(file);
		const { contentEl } = forms[0]!;
		expect(named(contentEl, 'Runs commands or programs')).toMatchObject({ value: true, disabled: true });
		named(contentEl, 'Public')?.onChangeHandler?.(true as never);
		named(contentEl, 'Risk to record')?.onChangeHandler?.('low');
		await save(forms[0]!);
		expect(await propertiesOf(app, file)).not.toHaveProperty('gov_risco');
		named(contentEl, 'Reason for the change')?.onChangeHandler?.('só lê');
		await save(forms[0]!);
		expect(await propertiesOf(app, file)).toMatchObject({ gov_risco: 'baixo', gov_risco_motivo: 'só lê' });
	});

	it('does not open with governance off, nor for a note without a record', async () => {
		const app = new App();
		const off = await start(app, false);
		const prompt = await addNote(app, 'p', { type: 'prompt' }, 'x');
		await off.governance.openRecord(prompt);
		expect(off.forms).toEqual([]);
		const on = await start(app);
		await on.governance.openRecord(await addNote(app, 't', { type: 'eval' }, 'x'));
		expect(on.forms).toEqual([]);
	});

	it('the panel gets a summary only while it is on', async () => {
		const app = new App();
		await addNote(app, 'vazia', { type: 'prompt' }, 'x');
		await addNote(app, 'feita', { type: 'prompt', gov_responsavel: 'A', gov_finalidade: 'B', gov_dados: ['público'], gov_risco: 'baixo' }, 'x');
		await addNote(app, 'velha', { type: 'prompt', gov_situacao: 'aposentado' }, 'x');
		await addNote(app, 'teste', { type: 'eval' }, 'x');
		const items = await loadLibrary(asApp(app), makeSettings());
		const { governance } = await start(app);
		const described = await governance.describeItems(items);
		expect(described.map(({ file, record }) => [file.basename, record?.label, record?.state])).toEqual([
			['feita', 'Low risk · Draft', 'recorded'], ['teste', undefined, undefined],
			['vazia', 'Incomplete record', 'incomplete'], ['velha', 'Risk not set · Retired', 'retired'],
		]);
		expect(await (await start(app, false)).governance.describeItems(items)).toEqual(items);
	});

	it('the inventory is valid YAML in both languages', () => {
		for (const language of ['pt', 'en'] as const) {
			setNoteFormat({ root: 'X', language });
			const base = parseYaml(generateInventoryBase()) as { views: unknown[] };
			expect(base.views).toHaveLength(3);
		}
	});
});

describe('retired', () => {
	let dir: string;
	let app: App;
	let settings: PluginSettings;
	let history: FileHistory;
	let store: ReturnType<typeof memoryStore>;
	beforeEach(() => {
		dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pas-gov-')));
		app = new App();
		settings = makeSettings({ targetFolders: { 'claude-skills': dir } });
		store = memoryStore();
		history = new FileHistory(store);
	});
	afterEach(() => {
		setGate({ retirementOf: () => undefined });
		fs.rmSync(dir, { recursive: true, force: true });
	});
	const offered: PlanItem[][] = [];
	beforeEach(() => void offered.splice(0));
	const sync = (file: ObsidianTFile) =>
		runSync(
			{
				app: asApp(app), settings, history, saveSettings: () => Promise.resolve(),
				choose: (items) => (offered.push(items), Promise.resolve(items.filter(({ state }) => state !== 'blocked'))),
			},
			[file]
		);
	const retire = (file: ObsidianTFile, status = 'aposentado') =>
		new VaultStorage(asApp(app)).updateFrontMatter(file, (fm) => void (fm.gov_situacao = status));
	const SKILL = { type: 'skill', descricao: 'Resume contratos longos quando receber um PDF.', destinos: ['claude-skills'] };

	it('offers to remove its file, can be undone, and is written again when it is back in use', async () => {
		setGate((await start(app)).governance);
		const file = await addNote(app, 'resumir', SKILL, 'Resuma.');
		await sync(file);
		const target = path.join(dir, 'resumir', 'SKILL.md');
		expect(fs.existsSync(target)).toBe(true);

		await retire(file);
		const result = await sync(file);
		expect(result.written).toMatchObject([{ state: 'remove', retired: true, path: target }]);
		expect(needsDecision(result.written[0]!)).toBe(true);
		expect(fs.existsSync(target)).toBe(false);
		expect((await sync(file)).problem?.reason).toBe('retired');

		const [copy] = await history.list();
		expect(await undo(history, settings, copy!, previewUndo(copy!))).toBe(true);
		expect(fs.existsSync(target)).toBe(true);
		expect((await sync(file)).written).toHaveLength(1);

		await retire(file, 'rascunho');
		await sync(file);
		expect(fs.existsSync(target)).toBe(true);
	});

	it('a file changed outside the plugin is not removed', async () => {
		setGate((await start(app)).governance);
		const file = await addNote(app, 'resumir', SKILL, 'Resuma.');
		await sync(file);
		const target = path.join(dir, 'resumir', 'SKILL.md');
		fs.appendFileSync(target, 'meu');
		await retire(file);
		const result = await sync(file);
		expect(result.written).toEqual([]);
		expect(result.blocked[0]?.problem?.reason).toBe('retired');
		expect(fs.readFileSync(target, 'utf8')).toContain('meu');
	});

	it('takes only its own block out of a shared file', async () => {
		setGate((await start(app)).governance);
		const target = path.join(dir, 'AGENTS.md');
		fs.writeFileSync(target, '# Meu\n\ntexto\n');
		const file = await addNote(app, 'regras', { type: 'instructions' }, 'Responda em português.');
		settings.instructionFiles = { [file.path]: { [target]: '' } };
		await sync(file);
		fs.appendFileSync(target, '\n## Depois\n');
		await retire(file);
		expect((await sync(file)).written).toHaveLength(1);
		expect(fs.readFileSync(target, 'utf8')).toBe('# Meu\n\ntexto\n\n## Depois\n');
	});

	it('removing a block undoes writing it', () => {
		for (const text of ['', 'a\n', 'a\r\n\r\nb\r\n']) expect(removeBlock(writeBlock(text, 'x', 'c'), 'x')).toBe(text);
	});

	it('does not run, but can be tested', async () => {
		setGate((await start(app)).governance);
		const file = await addNote(app, 'p', { type: 'prompt', gov_situacao: 'aposentado' }, 'x');
		const plan = { app: asApp(app), settings, sources: [file], destinations: [], texts: [] };
		await expect(openRun({ ...plan, purpose: 'use' })).rejects.toThrow(BlockedError);
		expect(await openRun({ ...plan, purpose: 'test' })).toBeDefined();
	});

	it('with the license ended only warns, and leaves the writing off', async () => {
		const { governance } = await start(app);
		app.saveLocalStorage('prompt-agent-studio-license', { ...(app.loadLocalStorage('prompt-agent-studio-license') as object), expiresAt: 1 });
		expect(governance.isActive).toBe(false);
		setGate(governance);
		const file = await addNote(app, 'resumir', { ...SKILL, gov_situacao: 'aposentado' }, 'Resuma.');
		await sync(file);
		expect(offered[0]).toMatchObject([{ state: 'missing', undecided: true }]);
		expect(needsDecision(offered[0]![0]!)).toBe(true);
		await openRun({ app: asApp(app), settings, purpose: 'use', sources: [file], destinations: [], texts: [] });
		expect(Notice.instances.at(-1)?.message).toContain('license is not active');
	});

	it('without a license or with governance off, the Property means nothing', async () => {
		setGate((await start(app, false)).governance);
		const file = await addNote(app, 'resumir', { ...SKILL, gov_situacao: 'aposentado' }, 'Resuma.');
		expect((await sync(file)).written).toHaveLength(1);
	});

	it('the preview lists it in a group of its own', async () => {
		const item = { file: { basename: 'x' }, label: 'Skills', path: '/x', state: 'remove', retired: true, notes: [], current: 'a', next: '' };
		const modal = new SyncPreviewModal(asApp(app), [item as unknown as PlanItem], false, () => undefined);
		modal.onOpen();
		expect(rows(modal.contentEl).map(({ nameText }) => nameText)).toEqual(['Files of retired notes (1)', 'x → Skills', '']);
	});
});
