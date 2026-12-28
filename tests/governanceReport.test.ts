import { OPEN_GATE, setGate } from '../src/gate';
import { toCsv } from '../src/governance/csv';
import { ReportModal } from '../src/governance/ReportModal';
import { daysFromNow } from '../src/governance/dates';
import { setLanguage } from '../src/i18n';
import { setNoteFormat } from '../src/storage/paths';
import { Notice } from './__mocks__/obsidian';
import { HIGH, PROMPT, flush, named, startGovernance, textOf } from './helpers/governance';
import { addNote, useMoment } from './helpers/vault';

beforeAll(useMoment);
beforeEach(() => {
	setLanguage('en');
	setNoteFormat({ root: 'Agentes de IA', language: 'pt' });
	Notice.instances = [];
});
afterEach(() => {
	setGate(OPEN_GATE);
	jest.restoreAllMocks();
});

async function start() {
	const base = await startGovernance();
	const { app, governance, opened, press } = base;
	jest.spyOn(ReportModal.prototype, 'open').mockImplementation(function (this: ReportModal) {
		opened.push(this);
		this.onOpen();
	});
	Object.assign(app.workspace, { getLeaf: () => ({ openFile: () => Promise.resolve() }) });
	const create = async (from?: string, to?: string) => {
		governance.openReport();
		const form = opened.at(-1)!.contentEl;
		if (from !== undefined) named(form, 'From')?.onChangeHandler?.(from);
		if (to !== undefined) named(form, 'To')?.onChangeHandler?.(to);
		await press('Create report');
		await flush();
		const files = app.vault.getFiles().filter(({ path }) => path.startsWith('Agentes de IA/Relatorios/'));
		const read = async (extension: string) => {
			const file = files.filter(({ path }) => path.endsWith(extension)).at(-1);
			return file ? app.vault.read(file) : '';
		};
		return { files: files.map(({ path }) => path), note: await read('.md'), csv: await read('.csv') };
	};
	return { ...base, create };
}

describe('csv', () => {
	it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '  =1', '＝1'])('%j does not start a formula', (text) => {
		expect(toCsv([[text]], false)).toBe(`\uFEFF"'${text}"\r\n`);
	});
	it('quotes, and numbers in each language', () => {
		expect(toCsv([['a "b"; c\nd', 1.5, undefined]], false)).toBe('\uFEFF"a ""b""; c\nd","1.5",""\r\n');
		expect(toCsv([['x', 1.5, -2]], true)).toBe('\uFEFF"x";"1,5";"-2"\r\n');
	});
});

describe('report', () => {
	const run = (target: string, over: object) => ({
		type: 'run', run_alvo: target, run_provedor: 'OpenAI', run_modelo: 'gpt', run_data: `${daysFromNow(0)}T10:00:00`, run_chamadas: 2, ...over,
	});

	it('has the inventory, decisions and costs, and never the text', async () => {
		const { app, governance, approve, create } = await start();
		setGate(governance);
		const file = await addNote(app, 'baixo', { ...PROMPT, gov_responsavel: '=cmd|x', gov_finalidade: 'a | b [[c]]' }, 'SEGREDO do prompt');
		await approve(file);
		const high = await addNote(app, 'alto', HIGH, 'SEGREDO dois');
		await governance.recordBlock(high, 'was held back');
		await approve(high, 'Approve as an exception');
		await addNote(app, 'velho', { type: 'skill', gov_situacao: 'aposentado' }, 'x');
		await addNote(app, 'novo', { type: 'agent' }, 'x');
		await addNote(app, 'r1', run(file.path, { run_custo_usd: 0.5 }), 'SEGREDO na resposta');
		await addNote(app, 'r2', run(file.path, { run_custo_usd: 0.25 }), 'x');
		await addNote(app, 'r3', run(file.path, { run_modelo: 'sem-preco' }), 'x');
		await addNote(app, 'r4', run(file.path, { run_custo_usd: 9, run_data: '2020-01-01T10:00:00' }), 'x');

		const { files, note, csv } = await create();
		expect(files).toHaveLength(2);
		for (const text of [note, csv]) expect(text).not.toContain('SEGREDO');
		expect(note).toContain('- Items in use: 3');
		expect(note).toContain('- Retired: 1');
		expect(note).toContain('| High risk | 1 | 1 | 0 | 0 |');
		expect(note).toContain('| Low risk | 1 | 1 | 0 | 0 |');
		expect(note).toContain('| Exception | Ana | serve ao time |');
		expect(note).toContain('| Block | Ana | was held back |');
		expect(note).toContain('| OpenAI / gpt | 4 | US$ 0.7500 |');
		expect(note).toContain('| OpenAI / sem-preco | 2 | Unknown |');
		expect(note).toContain('Total: US$ 0.7500.');
		expect(note).toContain('a \\| b \\[\\[c\\]\\]');
		expect(note).toContain('No problem found. Decisions checked: 3.');
		// Every row of a table has as many cells as its heading.
		for (const block of note.split('\n\n').filter((part) => part.startsWith('| '))) {
			const widths = block.trim().split('\n').map((line) => line.replace(/\\\|/g, '').split('|').length);
			expect(new Set(widths).size).toBe(1);
		}
		const lines = csv.trim().split('\r\n');
		expect(lines).toHaveLength(5);
		expect(lines.find((line) => line.startsWith('"baixo"'))).toContain(`"'=cmd|x","a | b [[c]]","Internal","Low risk"`);
		expect(lines.find((line) => line.startsWith('"baixo"'))).toMatch(/"6","0\.75"$/);
		expect(lines.find((line) => line.startsWith('"alto"'))).toContain('"1","1","0","0"');
	});

	it('only counts the period, refuses a wrong one, and never replaces another report', async () => {
		const { app, approve, create, opened } = await start();
		await approve(await addNote(app, 'p', PROMPT, 'x'));
		expect((await create('2020-01-01', '')).files).toEqual([]);
		expect(textOf(opened.at(-1)!.contentEl)).toContain('Enter two valid dates');
		expect((await create('2020-02-01', '2020-01-01')).files).toEqual([]);
		const old = await create('2020-01-01', '2020-12-31');
		expect(old.note).toContain('## Approvals in the period\n\nNone.');
		expect((await create()).files).toHaveLength(4);
	});

	it('a note that cannot be read is listed, and a changed decision is marked', async () => {
		const { app, approve, create, decisions, edit } = await start();
		const file = await addNote(app, 'p', PROMPT, 'x');
		await approve(file);
		await edit(decisions()[0] as never, (raw) => raw.replace('serve ao time', 'outro'));
		const broken = await addNote(app, 'quebrada', { type: 'prompt' }, 'x');
		await edit(broken, () => '---\ntype: [prompt\n---\nx');
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { note } = await create();
		expect(note).toContain('Could not be read');
		expect(note).toContain('**(changed after it was written)**');
		expect(note).toContain('Changed after they were written');
	});

	it('in Portuguese, the spreadsheet opens in columns there', async () => {
		const { app, create, governance, opened, press } = await start();
		await addNote(app, 'p', PROMPT, 'x');
		setLanguage('pt');
		governance.openReport();
		expect(textOf(opened.at(-1)!.contentEl)).toContain('Gerar relatório de governança');
		await press('Gerar relatório');
		await flush();
		const { note, csv } = await create();
		expect(note).toContain('# Relatório de governança de IA');
		expect(csv).toContain('"Nota";"Caminho";"Tipo"');
	});

	it('is not available without a license', async () => {
		const { app, create } = await start();
		app.saveLocalStorage('prompt-agent-studio-license', null);
		expect((await create()).files).toEqual([]);
	});
});
