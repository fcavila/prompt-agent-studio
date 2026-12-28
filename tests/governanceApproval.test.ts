import type { TFile as ObsidianTFile } from 'obsidian';
import { TestIndex } from '../src/evals/testState';
import { Governance, readGovernanceSettings } from '../src/governance';
import type { GovernanceSettings } from '../src/governance';
import { ApprovalModal } from '../src/governance/ApprovalModal';
import { daysFromNow } from '../src/governance/dates';
import { DecisionLog } from '../src/governance/decisions';
import { GovernanceModal } from '../src/governance/GovernanceModal';
import { HistoryCheckModal } from '../src/governance/HistoryCheckModal';
import { RecordModal } from '../src/governance/RecordModal';
import { simulatedSeller } from '../src/governance/simulatedSeller';
import { setLanguage } from '../src/i18n';
import { loadLibrary } from '../src/library/library';
import { setNoteFormat } from '../src/storage/paths';
import { readNote } from '../src/storage/readNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import { updateNoteReferences } from '../src/versions/snapshots';
import { App, ElementStub, Notice, Setting } from './__mocks__/obsidian';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';

beforeAll(useMoment);
beforeEach(() => {
	setLanguage('en');
	setNoteFormat({ root: 'Agentes de IA', language: 'pt' });
	Notice.instances = [];
});
afterEach(() => {
	jest.restoreAllMocks();
	jest.useRealTimers();
});

const RECORD = { gov_responsavel: 'Ana', gov_finalidade: 'Resumir', gov_dados: ['interno'], gov_risco: 'baixo', gov_risco_respostas: [], gov_situacao: 'rascunho' };
const PROMPT = { type: 'prompt', llm_provider: 'openai', llm_model: 'm', ...RECORD };
const HIGH = { ...PROMPT, gov_risco: 'alto', gov_risco_respostas: ['executa comandos'] };

const rows = (el: unknown) => (el as ElementStub).children.filter((child): child is Setting => child instanceof Setting);
const named = (el: unknown, name: string) => rows(el).find(({ nameText }) => nameText === name)?.components[0];
const textOf = (el: unknown): string => {
	const node = el as ElementStub;
	return [node.text ?? '', ...(node.children ?? []).map(textOf)].join('\n');
};
const flush = async () => {
	for (let n = 0; n < 20; n++) await new Promise((resolve) => setImmediate(resolve));
};

async function start() {
	const app = new App();
	const vaultStorage = new VaultStorage(asApp(app));
	let current: GovernanceSettings = { ...readGovernanceSettings({}), enabled: true };
	const pickModel = jest.fn(() => Promise.resolve<{ provider: string; model: string } | undefined>(undefined));
	const governance = new Governance(
		{
			app: asApp(app),
			getVaultStorage: () => vaultStorage,
			syncNote: () => Promise.resolve(),
			refreshPanel: () => undefined,
			getPluginSettings: () => makeSettings(),
			pickModel,
			getSettings: () => current,
			saveSettings: (next) => ((current = next), Promise.resolve()),
		},
		simulatedSeller
	);
	await (governance as unknown as { license: { activate(key: string): Promise<unknown> } }).license.activate('TEST-FOREVER');
	app.saveLocalStorage('prompt-agent-studio-approver', 'Ana');
	const opened: Array<{ contentEl: unknown }> = [];
	for (const Form of [ApprovalModal, RecordModal, HistoryCheckModal, GovernanceModal]) {
		jest.spyOn(Form.prototype as ApprovalModal, 'open').mockImplementation(function (this: ApprovalModal) {
			opened.push(this);
			this.onOpen();
		});
	}
	const press = async (text: string) => {
		await rows(opened.at(-1)!.contentEl).flatMap(({ components }) => components).find(({ buttonText }) => buttonText === text)?.onClickHandler?.();
		await flush();
	};
	const approve = async (file: ObsidianTFile, button = 'Approve') => {
		await governance.openApproval(file);
		named(opened.at(-1)!.contentEl, 'Reason')?.onChangeHandler?.('serve ao time');
		await press(button);
	};
	const labelOf = async (file: ObsidianTFile) => {
		const items = await governance.describeItems(await loadLibrary(asApp(app), makeSettings()));
		return items.find((item) => item.file.path === file.path)?.record;
	};
	const edit = (file: ObsidianTFile, change: (raw: string) => string) => app.vault.process(file, change);
	const decisions = () => app.vault.getMarkdownFiles().filter(({ path }) => path.startsWith('Agentes de IA/Decisoes/'));
	const log = new DecisionLog(asApp(app), () => vaultStorage);
	return { app, vaultStorage, governance, opened, press, approve, labelOf, edit, decisions, log, pickModel, settings: () => current };
}
const UNTIL = () => daysFromNow(365);

describe('approval', () => {
	it('saves the version and the decision, and shows until when it is valid', async () => {
		const { app, approve, labelOf, decisions } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		expect(await labelOf(file)).toMatchObject({ label: 'Low risk · Draft', state: 'recorded' });
		await approve(file);
		expect(await labelOf(file)).toEqual({ label: `Low risk · Approved until ${UNTIL()}`, hint: 'Governance record', state: 'approved', isExpiring: false });
		const [decision] = decisions();
		expect(readNote(await app.vault.read(decision!)).frontmatter).toMatchObject({
			type: 'decision', gov_decisao: 'aprovação', gov_nota: file.path, gov_decidido_por: 'Ana', gov_motivo: 'serve ao time',
			gov_risco: 'baixo', gov_valido_ate: UNTIL(), gov_versao: 1, gov_anteriores: [],
		});
		expect(app.vault.getMarkdownFiles().some(({ path }) => path.endsWith('p-v1.md'))).toBe(true);
	});

	it.each<[string, (raw: string) => string]>([
		['the text', (raw) => raw.replace('Resuma.', 'Resuma bem.')],
		['the model', (raw) => raw.replace('llm_model: m', 'llm_model: other')],
		['the purpose', (raw) => raw.replace('Resumir', 'Traduzir')],
		['the types of data', (raw) => raw.replace('interno', 'público')],
		['the risk', (raw) => raw.replace('gov_risco_respostas: []', 'gov_risco_respostas: [grava arquivos]')],
	])('changing %s ends it, and undoing the change brings it back', async (_name, change) => {
		const { app, approve, labelOf, edit } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await approve(file);
		const before = await app.vault.read(file);
		await edit(file, change);
		expect(await app.vault.read(file)).not.toBe(before);
		expect(await labelOf(file)).toMatchObject({ state: 'outdated', label: expect.stringContaining('Changed after the approval') as string });
		await edit(file, () => before);
		expect(await labelOf(file)).toMatchObject({ state: 'approved' });
	});

	it('a linked note is part of it; the owner and the destinations are not', async () => {
		const { app, approve, labelOf, edit } = await start();
		const linked = await addNote(app, 'tom', {}, 'Formal.');
		app.metadataCache.getFirstLinkpathDest = () => linked;
		const file = await addNote(app, 'p', PROMPT, 'Use {{[[tom]]}}.');
		await approve(file);
		await edit(file, (raw) => raw.replace('gov_responsavel: Ana', 'gov_responsavel: Bia\ndestinos: [codex]'));
		expect(await labelOf(file)).toMatchObject({ state: 'approved' });
		await edit(linked, (raw) => raw.replace('Formal', 'Informal'));
		expect(await labelOf(file)).toMatchObject({ state: 'outdated' });
	});

	it('typing "approved" or a later date in the note approves nothing', async () => {
		const { app, labelOf, approve, edit } = await start();
		const typed = await addNote(app, 'typed', { ...PROMPT, gov_situacao: 'aprovado', gov_valido_ate: '2999-01-01' }, 'x');
		expect(await labelOf(typed)).toMatchObject({ label: 'Low risk · In review', state: 'recorded' });

		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await approve(file);
		await edit(file, (raw) => raw.replace(UNTIL(), '2999-01-01'));
		expect((await labelOf(file))?.label).toContain(UNTIL());
	});

	it('a decision changed by hand does not count', async () => {
		const { app, approve, labelOf, edit, decisions } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await approve(file);
		await edit(decisions()[0] as never, (raw) => raw.replace(UNTIL(), '2999-01-01'));
		expect(await labelOf(file)).toMatchObject({ label: 'Low risk · In review' });
	});

	it('expires, and warns before that', async () => {
		const { app, approve, labelOf } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await approve(file);
		const day = 24 * 60 * 60 * 1000;
		const now = Date.now();
		const at = (days: number) => {
			jest.useFakeTimers({ now: now + days * day, doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
			const license = app.loadLocalStorage('prompt-agent-studio-license') as object;
			app.saveLocalStorage('prompt-agent-studio-license', { ...license, checkedAt: Date.now() });
		};
		at(340);
		expect(await labelOf(file)).toMatchObject({ state: 'approved', isExpiring: false });
		at(355);
		expect(await labelOf(file)).toMatchObject({ state: 'approved', isExpiring: true });
		at(367);
		expect(await labelOf(file)).toMatchObject({ state: 'outdated', isExpiring: true, label: expect.stringContaining('expired') as string });
	});

	it('high risk needs a passed test, or becomes an exception', async () => {
		const { app, governance, opened, approve, labelOf, decisions } = await start();
		const file = await addNote(app, 'p', HIGH, 'Rode.');
		await governance.openApproval(file);
		expect(textOf(opened[0]!.contentEl)).toContain('can only be approved as an exception');
		await approve(file);
		expect(decisions()).toEqual([]);
		await approve(file, 'Approve as an exception');
		expect(readNote(await app.vault.read(decisions()[0]!)).frontmatter).toMatchObject({ gov_decisao: 'exceção', gov_valido_ate: daysFromNow(90) });
		expect(await labelOf(file)).toMatchObject({ state: 'approved' });
	});

	it('high risk with a passed test is a normal approval', async () => {
		const { app, approve, decisions } = await start();
		const file = await addNote(app, 'p', HIGH, 'Rode.');
		jest.spyOn(TestIndex.prototype, 'stateOf').mockResolvedValue('passed');
		await approve(file);
		expect(readNote(await app.vault.read(decisions()[0]!)).frontmatter).toMatchObject({ gov_decisao: 'aprovação', gov_teste: 'Test: passed' });
	});

	it('needs a reason, a complete record and a model', async () => {
		const { app, governance, opened, press, decisions, pickModel } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await governance.openApproval(file);
		await press('Approve');
		expect(textOf(opened[0]!.contentEl)).toContain('Enter the name and the reason.');

		await governance.openApproval(await addNote(app, 'vazio', { type: 'prompt' }, 'x'));
		expect(opened.at(-1)).toBeInstanceOf(RecordModal);

		const count = opened.length;
		const noModel = await addNote(app, 'sem', { ...PROMPT, llm_model: undefined }, 'x');
		await governance.openApproval(noModel);
		expect(opened).toHaveLength(count);
		pickModel.mockResolvedValue({ provider: 'openai', model: 'novo' });
		await governance.openApproval(noModel);
		expect(readNote(await app.vault.read(noModel)).frontmatter).toMatchObject({ llm_model: 'novo' });
		expect(opened.at(-1)).toBeInstanceOf(ApprovalModal);
		expect(decisions()).toEqual([]);
	});

	it('does not approve what changed while the screen was open', async () => {
		const { app, governance, opened, press, edit, decisions } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await governance.openApproval(file);
		named(opened[0]!.contentEl, 'Reason')?.onChangeHandler?.('ok');
		await edit(file, (raw) => raw.replace('Resuma.', 'Outra coisa.'));
		await press('Approve');
		expect(decisions()).toEqual([]);
	});

	it('the second time shows what changed', async () => {
		const { app, governance, opened, approve, edit } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await approve(file);
		await edit(file, (raw) => raw.replace('Resuma.', 'Resuma bem.'));
		await governance.openApproval(file);
		const text = textOf(opened.at(-1)!.contentEl);
		expect(text).toContain('- Resuma.');
		expect(text).toContain('+ Resuma bem.');
	});

	it('leaving the approved status ends it for good', async () => {
		const { app, governance, opened, approve, press, labelOf, edit, decisions } = await start();
		const file = await addNote(app, 'p', PROMPT, 'Resuma.');
		await approve(file);
		jest.useFakeTimers({ now: Date.now() + 5000, doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
		await governance.openRecord(file);
		named(opened.at(-1)!.contentEl, 'Status')?.onChangeHandler?.('draft');
		await press('Save');
		expect(decisions()).toHaveLength(2);
		expect(await app.vault.read(file)).not.toContain('gov_valido_ate');
		await edit(file, (raw) => raw.replace('gov_situacao: rascunho', 'gov_situacao: aprovado'));
		expect(await labelOf(file)).toMatchObject({ label: 'Low risk · In review' });
	});
});

describe('history', () => {
	const add = (log: DecisionLog, note: ObsidianTFile, by: string) => log.add({ kind: 'status', note, by, newValue: 'x', text: 'mudou' });

	it('is clean after a rename, and finds what was changed or removed', async () => {
		const { app, vaultStorage, log, decisions, edit } = await start();
		const file = await addNote(app, 'p', PROMPT, 'x');
		await Promise.all([add(log, file, 'A'), add(log, file, 'B'), add(log, file, 'C')]);
		expect(await log.check()).toEqual({ count: 3, altered: [], afterMissing: [] });

		for (const decision of decisions()) {
			app.metadataCache.setFileCache(decision.path, { frontmatter: readNote(await app.vault.read(decision)).frontmatter });
		}
		await updateNoteReferences({ app: asApp(app), vaultStorage }, file.path, 'novo.md');
		expect(await app.vault.read(decisions()[0]!)).toContain('novo.md');
		expect((await log.check()).altered).toEqual([]);

		const byName = async (name: string) => {
			for (const decision of decisions()) if ((await app.vault.read(decision)).includes(`gov_decidido_por: ${name}`)) return decision;
			throw new Error(name);
		};
		const [second, third] = [await byName('B'), await byName('C')];
		const original = await app.vault.read(second);
		await edit(second as never, (raw) => raw.replace('gov_decidido_por: B', 'gov_decidido_por: Z'));
		expect((await log.check()).altered.map(({ path }) => path)).toEqual([second.path]);
		await edit(second as never, () => original);
		await app.vault.delete(second);
		expect((await log.check()).afterMissing.map(({ path }) => path)).toEqual([third.path]);
	});

	it('two computers at the same time are a fork, not a problem, and the next decision joins them', async () => {
		const { app, log, decisions } = await start();
		const file = await addNote(app, 'p', PROMPT, 'x');
		await add(log, file, 'A');
		const known = [...decisions()];
		const list = jest.spyOn(app.vault, 'getMarkdownFiles');
		await add(log, file, 'B');
		list.mockImplementationOnce(() => known);
		await add(log, file, 'C');
		list.mockRestore();
		expect(await log.check()).toMatchObject({ count: 3, altered: [], afterMissing: [] });
		await add(log, file, 'D');
		const last = decisions().at(-1)!;
		expect(readNote(await app.vault.read(last)).frontmatter.gov_anteriores).toHaveLength(2);
	});

	it('the screen lists the problems and states its limits', async () => {
		const { app, governance, log, opened, decisions, edit } = await start();
		await governance.checkHistory();
		expect(textOf(opened[0]!.contentEl)).toContain('No decision recorded yet.');
		await add(log, await addNote(app, 'p', PROMPT, 'x'), 'A');
		await edit(decisions()[0] as never, (raw) => raw.replace('mudou', 'nada'));
		await governance.checkHistory();
		expect(textOf(opened[1]!.contentEl)).toContain(decisions()[0]!.path);
		expect(textOf(opened[1]!.contentEl)).toContain('does not prevent them');
	});

	it('changes in the rules are recorded, and a wrong period is refused', async () => {
		const { app, governance, opened, press, settings, decisions } = await start();
		governance.openForm();
		const { contentEl } = opened[0]!;
		named(contentEl, 'High risk')?.onChangeHandler?.('0');
		await press('Save');
		expect(textOf(contentEl)).toContain('whole number of days');
		named(contentEl, 'High risk')?.onChangeHandler?.('30');
		await press('Save');
		expect(settings().validityDays).toEqual({ low: 365, medium: 180, high: 30 });
		expect(decisions()).toHaveLength(1);
		expect(await app.vault.read(decisions()[0]!)).toContain('High risk: approval valid for 30 days.');
		governance.openForm();
		await press('Save');
		expect(decisions()).toHaveLength(1);
	});

	it('data.json with nonsense takes the defaults', () => {
		expect(readGovernanceSettings({ validityDays: { low: -1, medium: '9', high: 5 } }).validityDays).toEqual({ low: 365, medium: 180, high: 5 });
	});
});
