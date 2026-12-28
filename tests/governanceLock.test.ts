import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { TFile as ObsidianTFile } from 'obsidian';
import { exportPromptAsFile } from '../src/commands/exportPrompt';
import { OPEN_GATE, setGate } from '../src/gate';
import { readGovernanceSettings } from '../src/governance';
import type { GovernanceSettings } from '../src/governance';
import { allows, readRuleTable } from '../src/governance/dataRules';
import { License } from '../src/governance/licenseKey';
import { governanceSection } from '../src/governance/settingsSection';
import { drawSections, prepared } from '../src/settings/rows';
import { setLanguage } from '../src/i18n';
import { BlockedError, openRun } from '../src/privacy/outgoing';
import type { Destination } from '../src/privacy/outgoing';
import { executeRun } from '../src/runs/executeRun';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { setNoteFormat } from '../src/storage/paths';
import { readNote } from '../src/storage/readNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import { FileHistory } from '../src/sync/fileHistory';
import { runSync } from '../src/targets/applySync';
import { planNote } from '../src/targets/planSync';
import type { PlanItem } from '../src/targets/planSync';
import { marksOf } from '../src/targets/targetState';
import { ElementStub, Notice, Setting } from './__mocks__/obsidian';
import { HIGH, PROMPT, flush, named, startGovernance } from './helpers/governance';
import { memoryStore } from './helpers/sync';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';

jest.mock('../src/runs/executeRun', () => ({
	executeRun: jest.fn(() => Promise.resolve({ ok: true, text: 'ok', usage: {}, truncated: false })),
}));
const sent = executeRun as jest.Mock;

const CLOUD: Destination = { profile: { id: 'openai', name: 'OpenAI', format: 'openai' }, apiKey: 'k', model: 'gpt' };
const OTHER: Destination = { profile: { id: 'anthropic', name: 'Anthropic', format: 'anthropic' }, apiKey: 'k', model: 'claude' };
const LOCAL: Destination = {
	profile: { id: 'ollama', name: 'Ollama', format: 'compatible', baseUrl: 'http://localhost:11434/v1' }, apiKey: '', model: 'llama',
};

beforeAll(useMoment);
beforeEach(() => {
	setLanguage('en');
	setNoteFormat({ root: 'Agentes de IA', language: 'pt' });
	Notice.instances = [];
	sent.mockClear();
});
afterEach(() => {
	setGate(OPEN_GATE);
	jest.restoreAllMocks();
	jest.useRealTimers();
});

const notices = () => Notice.instances.map(({ message }) => String(message)).join('\n');

async function start(change: Partial<GovernanceSettings> = {}, pluginSettings = makeSettings({ sensitiveData: 'off' })) {
	const base = await startGovernance(pluginSettings);
	Object.assign(base.settings(), change);
	setGate(base.governance);
	const { app } = base;
	const open = (sources: ObsidianTFile[], destinations = [CLOUD], purpose: 'use' | 'test' = 'use', text = 'x') =>
		openRun({ app: asApp(app), settings: pluginSettings, purpose, sources, destinations, texts: [text] });
	const endLicense = (over: object = { ended: 'expired' }) =>
		app.saveLocalStorage('prompt-agent-studio-license', { ...(app.loadLocalStorage('prompt-agent-studio-license') as object), ...over });
	const kinds = async () => Promise.all(base.decisions().map(async (file) => readNote(await app.vault.read(file)).frontmatter.gov_decisao));
	return { ...base, open, endLicense, kinds, pluginSettings };
}

describe('lock: running', () => {
	it('high risk does not run without an approval, and runs with one', async () => {
		const { app, open, approve, edit, kinds } = await start();
		const file = await addNote(app, 'p', HIGH, 'Rode.');
		await expect(open([file])).rejects.toThrow(BlockedError);
		await expect(open([file], [LOCAL])).rejects.toThrow('has no valid approval (High risk · Draft)');
		await approve(file, 'Approve as an exception');
		expect(await open([file])).toBeDefined();
		await edit(file, (raw) => raw.replace('Rode.', 'Rode tudo.'));
		await expect(open([file])).rejects.toThrow('Changed after the approval');
		expect(await kinds()).toEqual(expect.arrayContaining(['bloqueio', 'exceção']));
	});

	it('typing "approved" does not open it', async () => {
		const { app, open } = await start();
		const file = await addNote(app, 'p', { ...HIGH, gov_situacao: 'aprovado', gov_valido_ate: '2999-01-01' }, 'x');
		await expect(open([file])).rejects.toThrow(BlockedError);
	});

	it('an expired approval holds it back again', async () => {
		const { app, open, approve, endLicense } = await start();
		const file = await addNote(app, 'p', HIGH, 'x');
		await approve(file, 'Approve as an exception');
		const later = Date.now() + 100 * 24 * 60 * 60 * 1000;
		jest.useFakeTimers({ now: later, doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
		endLicense({ checkedAt: later });
		await expect(open([file])).rejects.toThrow('expired');
	});

	it('testing is allowed; medium, low and unclassified only warn', async () => {
		const { app, open } = await start();
		expect(await open([await addNote(app, 'alto', HIGH, 'x')], [CLOUD], 'test')).toBeDefined();
		expect(notices()).toBe('');
		expect(await open([await addNote(app, 'baixo', PROMPT, 'x')])).toBeDefined();
		expect(notices()).toContain('"baixo" has no valid approval');
		expect(await open([await addNote(app, 'novo', { type: 'prompt' }, 'x')])).toBeDefined();
		expect(notices()).toContain('"novo" has no risk set yet');
	});

	it('each level can be changed', async () => {
		const { app, open } = await start({ lock: { low: 'block', medium: 'warn', high: 'off' } });
		await expect(open([await addNote(app, 'baixo', PROMPT, 'x')])).rejects.toThrow(BlockedError);
		expect(await open([await addNote(app, 'alto', HIGH, 'x')])).toBeDefined();
		expect(notices()).toBe('');
	});

	it('a license that ended only warns, and without governance nothing changes', async () => {
		const { app, open, endLicense, settings } = await start();
		const file = await addNote(app, 'p', HIGH, 'x');
		endLicense();
		expect(await open([file])).toBeDefined();
		expect(notices()).toContain('was not held back because the governance license is not active');
		Notice.instances = [];
		settings().enabled = false;
		expect(await open([file])).toBeDefined();
		expect(notices()).toBe('');
	});

	it('the same block is recorded once a day, and the history stays clean', async () => {
		const { app, open, kinds, log } = await start();
		const file = await addNote(app, 'p', HIGH, 'x');
		for (let n = 0; n < 3; n++) await expect(open([file])).rejects.toThrow();
		expect(await kinds()).toEqual(['bloqueio']);
		expect(await log.check()).toEqual({ count: 1, altered: [], afterMissing: [] });
	});

	it('stays blocked when the block cannot be recorded', async () => {
		const { app, open } = await start();
		const file = await addNote(app, 'p', HIGH, 'x');
		jest.spyOn(VaultStorage.prototype, 'createNote').mockRejectedValue(new Error('disk'));
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		await expect(open([file])).rejects.toThrow(BlockedError);
	});

	it('exporting only warns', async () => {
		const { app, vaultStorage } = await start();
		const file = await addNote(app, 'p', HIGH, 'texto');
		const copy = await exportPromptAsFile({ app: asApp(app), vaultStorage, file }, 'X');
		expect(await app.vault.read(copy)).toContain('texto');
		expect(notices()).toContain('has no valid approval');
	});
});

describe('lock: syncing', () => {
	let dir: string;
	beforeEach(() => {
		dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pas-lock-')));
	});
	afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
	const SKILL = { ...HIGH, type: 'skill', descricao: 'Resume contratos longos.', destinos: ['claude-skills'] };

	async function startSync() {
		const base = await start({}, makeSettings({ targetFolders: { 'claude-skills': dir } }));
		const offered: PlanItem[][] = [];
		const sync = (file: ObsidianTFile, during: () => Promise<unknown> = () => Promise.resolve()) =>
			runSync(
				{
					app: asApp(base.app), settings: base.pluginSettings, history: new FileHistory(memoryStore()), saveSettings: () => Promise.resolve(),
					choose: async (items, again) => {
						offered.push(items);
						if (again) return undefined;
						await during();
						return items.filter(({ state }) => state !== 'blocked');
					},
				},
				[file]
			);
		return { ...base, sync, offered, target: (name: string) => path.join(dir, name, 'SKILL.md') };
	}

	it('writes only what is approved, and leaves the file already there', async () => {
		const { app, sync, approve, edit, target, kinds } = await startSync();
		const file = await addNote(app, 'resumir', SKILL, 'Um.');
		expect((await sync(file)).blocked[0]?.problem?.reason).toBe('not-approved');
		expect(fs.existsSync(target('resumir'))).toBe(false);
		expect(await kinds()).toEqual(['bloqueio']);

		await approve(file, 'Approve as an exception');
		expect((await sync(file)).written).toHaveLength(1);
		await edit(file, (raw) => raw.replace('Um.', 'Dois.'));
		expect((await sync(file)).written).toEqual([]);
		expect(fs.readFileSync(target('resumir'), 'utf8')).toContain('Um.');
	});

	it('an approval that falls while the preview is open stops the writing', async () => {
		const { app, sync, approve, edit, target } = await startSync();
		const file = await addNote(app, 'resumir', SKILL, 'Um.');
		await approve(file, 'Approve as an exception');
		const result = await sync(file, () => edit(file, (raw) => raw.replace('Resumir', 'Outra')));
		expect(result.written).toEqual([]);
		expect(fs.existsSync(target('resumir'))).toBe(false);
	});

	it('the file of an old name is not removed while the new one is held back', async () => {
		const { app, sync, approve, target, pluginSettings } = await startSync();
		const file = await addNote(app, 'antigo', SKILL, 'Um.');
		await approve(file, 'Approve as an exception');
		await sync(file);
		const renamed = await addNote(app, 'novo', SKILL, 'Dois.');
		const marks = marksOf(pluginSettings, 'claude-skills');
		marks[renamed.path] = marks[file.path]!;
		delete marks[file.path];
		await app.vault.delete(file);
		const { items } = await planNote(asApp(app), pluginSettings, renamed);
		expect(items).toMatchObject([{ state: 'blocked', problem: { reason: 'not-approved' } }]);
		expect(fs.existsSync(target('antigo'))).toBe(true);
	});

	it('medium and low go through with a warning', async () => {
		const { app, sync, offered } = await startSync();
		const file = await addNote(app, 'resumir', { ...SKILL, gov_risco: 'baixo', gov_risco_respostas: [] }, 'Um.');
		expect((await sync(file)).written).toHaveLength(1);
		expect(offered[0]![0]!.notes.join()).toContain('has no valid approval');
	});
});

describe('rules by type of data', () => {
	const CONFIDENTIAL = { ...PROMPT, gov_dados: ['confidencial'], gov_risco: 'médio' };

	it('confidential data only goes to this computer, in tests too, and to the judge as well', async () => {
		const { app, open, kinds } = await start();
		const file = await addNote(app, 'p', CONFIDENTIAL, 'x');
		for (const purpose of ['use', 'test'] as const) {
			await expect(open([file], [CLOUD], purpose)).rejects.toThrow('Confidential, set in "p"');
		}
		await expect(open([file], [LOCAL, CLOUD], 'test')).rejects.toThrow(BlockedError);
		const permit = await open([file], [LOCAL]);
		expect(await permit!.send(LOCAL, 'x')).toMatchObject({ ok: true });
		expect(await permit!.send(CLOUD, 'x')).toMatchObject({ ok: false, reason: 'blocked' });
		expect(sent).toHaveBeenCalledTimes(1);
		expect(await kinds()).toEqual(['bloqueio']);
	});

	it('the type of a linked note, and of the note a test is about, also count', async () => {
		const { app, open } = await start();
		const secret = await addNote(app, 'contrato', { gov_dados: 'confidencial' }, 'x');
		await expect(open([await addNote(app, 'p', PROMPT, 'x'), secret])).rejects.toThrow('set in "contrato"');
		const target = await addNote(app, 'alvo', CONFIDENTIAL, 'x');
		const version = await addNote(app, 'alvo-v1', { type: 'version', versao_de: target.path, version_of: target.path }, 'x');
		await expect(open([version], [CLOUD], 'test')).rejects.toThrow('set in "alvo"');
	});

	it('with several types, all of them have to allow it', async () => {
		const table = readRuleTable({ confidential: { mode: 'chosen', allowed: { openai: ['GPT'] } }, personal: { mode: 'chosen', allowed: { openai: [], anthropic: [] } } });
		const { app, open } = await start({ dataRules: table });
		const file = await addNote(app, 'p', { ...CONFIDENTIAL, gov_dados: ['confidencial', 'pessoal'] }, 'x');
		expect(await open([file])).toBeDefined();
		await expect(open([file], [{ ...CLOUD, model: 'other' }])).rejects.toThrow('Confidential');
		await expect(open([file], [OTHER])).rejects.toThrow('Confidential');
	});

	it('nonsense in data.json never allows more than the default', () => {
		const table = readRuleTable({ public: 7, confidential: { mode: 'everything' }, personal: { mode: 'chosen', allowed: { openai: 'x', anthropic: [1] } } });
		expect(table.public.mode).toBe('any');
		expect(allows(table.confidential, CLOUD)).toBe(false);
		expect(allows(table.personal, CLOUD)).toBe(false);
		expect(allows(table.personal, OTHER)).toBe(false);
		expect(allows(readRuleTable({ personal: { mode: 'chosen' } }).personal, { ...CLOUD, profile: { ...CLOUD.profile, id: 'constructor' } })).toBe(false);
		expect(allows(table.confidential, { ...LOCAL, model: 'big:cloud' })).toBe(false);
		expect(readGovernanceSettings({ lock: { high: 'nothing' }, dataRulesOn: 'no' })).toMatchObject({ lock: { high: 'block' }, dataRulesOn: true });
	});

	it('warns about a note that declares nothing, and about personal data it does not declare', async () => {
		const { app, open } = await start();
		await open([await addNote(app, 'novo', { type: 'prompt' }, 'x')], [CLOUD], 'test');
		expect(notices()).toContain('does not say which types of data');
		Notice.instances = [];
		const file = await addNote(app, 'p', PROMPT, 'x');
		await open([file], [CLOUD], 'test', 'fale com joao@empresa.com');
		expect(notices()).toContain('seems to have personal data');
		Notice.instances = [];
		await open([file], [LOCAL], 'test', 'fale com joao@empresa.com');
		expect(notices()).toBe('');
	});

	it('goes on protecting after the license ends, until it is turned off in the settings', async () => {
		const { app, open, endLicense, governance, kinds } = await start();
		const file = await addNote(app, 'p', CONFIDENTIAL, 'x');
		const section = () => {
			const el = new ElementStub();
			drawSections(el as never, prepared([governanceSection(governance, new License(asApp(app), governance.seller!), () => undefined)]));
			return el.children.filter((row): row is Setting => row instanceof Setting).flatMap(({ components }) => components);
		};
		expect(section().some(({ buttonText }) => buttonText === 'Turn rules off')).toBe(false);
		endLicense();
		await expect(open([file])).rejects.toThrow(BlockedError);
		await section().find(({ buttonText }) => buttonText === 'Turn rules off')?.onClickHandler?.();
		expect(await open([file])).toBeDefined();
		expect(section().some(({ buttonText }) => buttonText === 'Turn rules off')).toBe(false);
		expect(await kinds()).toEqual(expect.arrayContaining(['regras']));
	});

	it('the form edits the lock and the rules, and the change is recorded', async () => {
		const { app, governance, opened, press, settings, decisions } = await start();
		governance.openForm();
		const form = opened[0]!.contentEl as ElementStub;
		named(form, 'Confidential')?.onChangeHandler?.('chosen');
		const lists = form.children.filter((child) => child instanceof ElementStub && child.children.some((row) => row instanceof Setting)) as ElementStub[];
		const openai = lists[2]!.children.find((row): row is Setting => row instanceof Setting && row.nameText === 'OpenAI')!;
		openai.components[0]!.onChangeHandler?.(' gpt , ');
		openai.components[1]!.onChangeHandler?.(true as never);
		expect(settings().dataRules.confidential).toEqual({ mode: 'local', allowed: {} });
		await press('Save');
		await flush();
		expect(settings().dataRules.confidential).toEqual({ mode: 'chosen', allowed: { openai: ['gpt'] } });
		const text = await app.vault.read(decisions()[0]!);
		expect(text).toContain('Confidential: OpenAI (gpt).');
		expect(text).not.toContain('Personal:');
	});
});

it('the panel does not read the history again for each note', async () => {
	const { app, approve, governance } = await start();
	const files: ObsidianTFile[] = [];
	for (let n = 0; n < 3; n++) files.push(await addNote(app, `p${n}`, PROMPT, 'x'));
	for (const file of files) await approve(file);
	const read = jest.spyOn(app.vault, 'cachedRead');
	await Promise.all([...files, ...files].map((file) => governance.checkUse(file)));
	// The other two were read while the next one was being written.
	expect(read).toHaveBeenCalledTimes(1);
	read.mockClear();
	for (const file of files) expect(await governance.checkUse(file)).toBeUndefined();
	expect(read).not.toHaveBeenCalled();
});
