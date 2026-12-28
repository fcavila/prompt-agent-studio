import type { Editor, MarkdownFileInfo, TFile as ObsidianTFile } from 'obsidian';
import { readSelection, runOnSelection, withSelection } from '../src/commands/runOnSelection';
import { SelectionResultModal } from '../src/commands/SelectionResultModal';
import { CompareModal } from '../src/evals/CompareModal';
import { countCriteria, parseReport } from '../src/evals/compare';
import { EvalModal } from '../src/evals/EvalModal';
import { parseEval } from '../src/evals/parseEval';
import { reportBody } from '../src/evals/report';
import { TestIndex } from '../src/evals/testState';
import { comparePlaceholders, readCases, readImproved } from '../src/lab/assistant';
import { ImproveModal } from '../src/lab/ImproveModal';
import { Lab } from '../src/lab/lab';
import { readLinkedNotes } from '../src/lab/noteContext';
import { SuggestedCasesModal } from '../src/lab/SuggestedCasesModal';
import { VariableFillModal } from '../src/commands/VariableFillModal';
import PromptAgentStudioPlugin from '../src/main';
import { ItemFormModal } from '../src/commands/ItemFormModal';
import { detectVariables, linkedNotes, substituteVariables } from '../src/prompts/variables';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { readNote } from '../src/storage/readNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import { SyncPreviewModal } from '../src/sync/SyncPreviewModal';
import type { PlanItem } from '../src/targets/planSync';
import { listSnapshots, readNoteState, replaceNoteText } from '../src/versions/snapshots';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { App, ElementStub, Notice, Setting, TFile, requestUrl } from './__mocks__/obsidian';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';
import { useWorker } from './helpers/worker';

beforeAll(useWorker);
beforeEach(() => {
	useMoment();
	Notice.instances = [];
	requestUrl.mockReset();
});

const LOCAL = {
	providers: [{ id: 'local', name: 'Local', format: 'compatible' as const, baseUrl: 'http://localhost:1/v1' }],
	providerBindings: { local: { server: 'http://localhost:1' } },
};
const MODEL = { llm_provider: 'openai', llm_model: 'm' };

const answer = (text: string, status = 'completed') => ({
	status: 200,
	json: {
		status,
		...(status === 'incomplete' ? { incomplete_details: { reason: 'max_output_tokens' } } : {}),
		output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
		usage: { input_tokens: 10, output_tokens: 10 },
	},
});

function start(over: Partial<PluginSettings> = {}) {
	const app = new App();
	app.secretStorage.setSecret('prompt-agent-studio-openai', 'k');
	app.metadataCache.getFirstLinkpathDest = (link) =>
		app.vault.getMarkdownFiles().find((file) => file.basename === link) ?? null;
	const settings = makeSettings({ runsBaseShipped: true, ...LOCAL, ...over });
	const vaultStorage = new VaultStorage(asApp(app));
	const openNote = jest.fn((_file: ObsidianTFile) => Promise.resolve());
	const lab = new Lab({
		app: asApp(app), vaultStorage, getSettings: () => settings, openNote,
		saveSettings: () => Promise.resolve(), pickModel: () => Promise.resolve(undefined),
	});
	/** Obsidian indexes notes by itself; the stand-in needs to be told. */
	const index = async () => {
		for (const file of app.vault.getMarkdownFiles()) {
			app.metadataCache.setFileCache(file.path, { frontmatter: readNote(await app.vault.read(file)).frontmatter });
		}
	};
	const stateOf = async (file: ObsidianTFile) => {
		await index();
		return new TestIndex(asApp(app), settings).stateOf(file);
	};
	const runs = async () => {
		const files = app.vault.getMarkdownFiles().filter((file) => file.path.includes('/Runs/'));
		return Promise.all(files.map(async (file) => readNote(await app.vault.read(file))));
	};
	return { app, settings, vaultStorage, lab, openNote, index, stateOf, runs, deps: { app: asApp(app), vaultStorage } };
}

/** Opens a window and hands it back, already drawn. */
async function capture<T extends { open(): void; onOpen(): void }>(
	type: { prototype: T },
	action: () => Promise<unknown>
): Promise<T[]> {
	const opened: T[] = [];
	const spy = jest.spyOn(type.prototype as { open(): void }, 'open').mockImplementation(function (this: unknown) {
		opened.push(this as T);
		(this as T).onOpen();
	});
	await action();
	await flush();
	spy.mockRestore();
	return opened;
}

async function flush(): Promise<void> {
	for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function walk(el: unknown): Array<ElementStub | Setting> {
	return (el as ElementStub).children.flatMap((child) =>
		child instanceof ElementStub ? [child, ...walk(child)] : child instanceof Setting ? [child] : []
	);
}
const texts = (el: unknown) => walk(el).flatMap((child) => (child instanceof ElementStub && child.text ? [child.text] : []));
const buttons = (el: unknown) => walk(el).flatMap((child) => (child instanceof Setting ? child.components : []));
async function click(el: unknown, label: string): Promise<void> {
	const button = buttons(el).find((item) => item.buttonText === label);
	if (!button) throw new Error(`no button "${label}"`);
	await button.onClickHandler?.();
	await flush();
}
const sentBody = (call = 0) => String(requestUrl.mock.calls[call]?.[0]?.body);
const notices = () => Notice.instances.map(({ message }) => message).join('\n');

describe('linked notes', () => {
	it('are not something to fill in, and the text inside them stays as written', () => {
		const text = 'Use {{[[Guia|o guia]]}} e {{ [[Guia]] }} para {{nome}}';
		expect(detectVariables(text)).toEqual(['nome']);
		expect(linkedNotes(text)).toEqual([{ name: '[[Guia]]', link: 'Guia' }]);
		const values = new Map([['[[Guia]]', 'G {{nome}} {{[[Outra]]}}'], ['nome', 'Ana']]);
		expect(substituteVariables(text, values)).toBe('Use G {{nome}} {{[[Outra]]}} e G {{nome}} {{[[Outra]]}} para Ana');
	});

	it('bring the text without Properties or saved answers, and say what cannot be used', async () => {
		const { app } = start();
		await addNote(app, 'Guia', { a: 1 }, 'corpo\n\n<!-- pas:response -->\n## Response\n\nvelha');
		const linked = await readLinkedNotes(asApp(app), ['{{[[Guia]]}} {{[[Nada]]}} {{[[Guia#Parte]]}}'], 'x.md');
		expect([...linked.values]).toEqual([['[[Guia]]', 'corpo']]);
		expect(linked.sources).toHaveLength(1);
		expect(linked.problems).toHaveLength(2);
	});
});

const CASES = '## Case a\n### Variables\n- nome: Ana\n### Criteria\n- contains: ana\n';

async function runTest(kit: ReturnType<typeof start>, test: ObsidianTFile, change?: (modal: EvalModal) => void) {
	const [modal] = await capture(EvalModal, () => kit.lab.openEval(test));
	change?.(modal!);
	await click(modal!.contentEl, 'Run');
	return modal!;
}

describe('test state', () => {
	it('follows the text, the cases and the linked notes', async () => {
		const kit = start();
		const guide = await addNote(kit.app, 'Guia', {}, 'g1');
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'Oi {{nome}} {{[[Guia]]}}');
		expect(await kit.stateOf(note)).toBeUndefined();
		const test = await addNote(kit.app, 't', { type: 'eval', eval_alvo: note.path }, CASES);
		expect(await kit.stateOf(note)).toBe('untested');

		requestUrl.mockResolvedValue(answer('Olá Ana'));
		await runTest(kit, test);
		expect(sentBody()).toContain('Oi Ana g1');
		expect(await kit.stateOf(note)).toBe('passed');

		const edit = (file: ObsidianTFile, from: string, to: string) =>
			kit.app.vault.process(file, (raw: string) => raw.replace(from, to));
		await edit(guide, 'g1', 'g2');
		expect(await kit.stateOf(note)).toBe('untested');
		await edit(guide, 'g2', 'g1');
		await edit(test, 'contains: ana', 'contains: bia');
		expect(await kit.stateOf(note)).toBe('untested');
		await runTest(kit, test);
		expect(await kit.stateOf(note)).toBe('failed');
		await edit(test, 'contains: bia', 'contains: ana');
		expect(await kit.stateOf(note)).toBe('passed');
		await edit(note, 'Oi', 'Olá');
		expect(await kit.stateOf(note)).toBe('untested');
	});

	it('an undecided or unchecked test is not a pass', async () => {
		const kit = start();
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'Oi');
		const test = await addNote(kit.app, 't', { type: 'eval', eval_alvo: note.path }, '## Case a\n### Criteria\n- contains: ok\n- judge: q?\n');
		requestUrl.mockResolvedValue(answer('ok'));
		await runTest(kit, test);
		expect((await kit.runs())[0]?.frontmatter.run_aprovacao).toBe(100);
		expect(await kit.stateOf(note)).toBe('untested');
		requestUrl.mockResolvedValue(answer('nada'));
		await runTest(kit, test);
		expect(await kit.stateOf(note)).toBe('failed');
	});

	it('the model of the note decides when several were tested', async () => {
		const kit = start();
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'Oi');
		await addNote(kit.app, 't', { type: 'eval', eval_alvo: note.path }, CASES);
		requestUrl.mockResolvedValue({ status: 500, json: {} });
		await runTest(kit, kit.app.vault.getMarkdownFiles().find((file) => file.basename === 't') as unknown as ObsidianTFile);
		expect(await kit.stateOf(note)).toBe('failed');
		const [{ frontmatter }] = (await kit.runs()) as [{ frontmatter: Record<string, unknown> }];
		await addNote(kit.app, 'r2', { ...frontmatter, run_modelo: 'outro', run_falhas: 0, run_aprovacao: 100 }, '');
		expect(await kit.stateOf(note)).toBe('failed');
	});

	it('the sync preview shows it and still lets the file be written', () => {
		const file = new TFile('a.md') as unknown as ObsidianTFile;
		const item = { file, label: 'L', path: '/x', state: 'missing', current: '', next: 'a', notes: [] } as unknown as PlanItem;
		const chosen = jest.fn();
		const modal = new SyncPreviewModal(asApp(new App()), [item], false, chosen, new Map([[file, 'failed']]));
		modal.onOpen();
		expect(texts(modal.contentEl)).toContain('This text failed its last test.');
		void click(modal.contentEl, 'Write (1)');
		expect(chosen).toHaveBeenCalledWith([item]);
	});
});

describe('comparison', () => {
	const attempt = (repetition: number, passed: boolean, detail: string) => ({
		caseName: 'um (dois)', repetition, seconds: 1.5,
		outcome: { ok: true as const, text: '- ✅ falso\n## Case x (1) — 1.0 s\n```\nfim', truncated: false, usage: {} },
		verdicts: [{ label: 'judge: bom?', passed, detail }, { label: 'json', passed: undefined }],
	});
	const result = {
		version: 'v1', choice: { provider: 'openai', model: 'm' }, judgeCalls: 0, judgeUsage: [],
		attempts: [
			attempt(1, true, 'a'), attempt(2, false, 'b'),
			{ caseName: 'erro', repetition: 1, seconds: 0, outcome: { ok: false as const, reason: 'timeout' as const, error: 'E' }, verdicts: [] },
		],
	};

	it('reads back a report, and an answer cannot pass for part of it', () => {
		const attempts = parseReport(reportBody(result, ['nota'], { costOf: () => 0.5 }));
		expect(attempts.map(({ caseName, costUsd }) => [caseName, costUsd])).toEqual([['um (dois)', 0.5], ['um (dois)', 0.5], ['erro', 0.5]]);
		expect(attempts[0]?.answer).toBe(result.attempts[0]!.outcome.ok ? '- ✅ falso\n## Case x (1) — 1.0 s\n```\nfim' : '');
		expect(attempts[2]).toMatchObject({ criteria: [] });
		expect(attempts[2]?.answer).toBeUndefined();
		expect(attempts[2]?.notes.join()).toContain('E');
		expect(countCriteria(attempts.slice(0, 2))).toEqual([
			{ label: 'judge: bom?', passed: 1, total: 2, undecided: 0 },
			{ label: 'json', passed: 0, total: 2, undecided: 2 },
		]);
	});

	it('shows no text when only numbers were recorded', () => {
		const attempts = parseReport(reportBody(result, [], { metricsOnly: true }));
		expect(JSON.stringify(attempts)).not.toMatch(/falso|bom|dois/);
		expect(countCriteria(attempts.slice(0, 2))[0]).toMatchObject({ label: 'Criterion 1', passed: 1, total: 2 });
	});

	it('opens after the test with the answers, and later with what was recorded', async () => {
		const kit = start({ metricsOnly: true });
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'Oi {{nome}}');
		const test = await addNote(kit.app, 't', { type: 'eval', eval_alvo: note.path }, CASES);
		requestUrl.mockResolvedValue(answer('RESPOSTA Ana'));
		const modal = await runTest(kit, test);
		expect(texts(modal.contentEl)).toEqual(expect.arrayContaining(['RESPOSTA Ana', '✅ contains: ana']));

		await expect(kit.lab.openComparison(test)).rejects.toThrow('no test results');
		await kit.index();
		for (const file of [test, note]) {
			const [later] = await capture(CompareModal, () => kit.lab.openComparison(file));
			expect(texts(later!.contentEl)).toContain('✅ Criterion 1');
			expect(texts(later!.contentEl).join()).not.toContain('RESPOSTA');
		}
	});
});

describe('suggested cases', () => {
	it('takes the cases out of what models add around them', () => {
		expect(readCases('Aqui:\n```markdown\n## Caso a\n### Entrada\nx\n```')).toBe('## Caso a\n### Entrada\nx');
		expect(readCases('```\n## Case a\n```')).toBe('## Case a');
		expect(readCases('nada')).toBe('nada');
	});

	it('are understood when the model writes only the name of each case', () => {
		const reply = [
			'# Test cases', '',
			'## Typical question', '', '### Variables', '', '- message: How long does shipping take?', '',
			'### Criteria', '', '- regex: /^question$/', '',
			'### Case sarcastic complaint', '', '### Variables', '### Criteria', '- contains: complaint',
		].join('\n');
		const { cases, problems } = parseEval(readCases(reply));
		expect(problems).toEqual([]);
		expect(cases.map(({ name }) => name)).toEqual(['Typical question', 'sarcastic complaint']);
		expect(cases[0]?.variables.get('message')).toBe('How long does shipping take?');
	});

	it('are saved only when they are right, and nothing else runs', async () => {
		const kit = start();
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'Oi {{nome}}');
		requestUrl.mockResolvedValue(answer('## Case novo\n### Variables\n### Criteria\n- contains: Ana'));
		const [modal] = await capture(SuggestedCasesModal, () => kit.lab.suggestCases(note));
		expect(texts(modal!.contentEl).join()).toContain('no value for nome');
		await click(modal!.contentEl, 'Save');
		expect(kit.openNote).not.toHaveBeenCalled();

		const input = walk(modal!.contentEl).find((el): el is ElementStub => el instanceof ElementStub && el.tag === 'textarea')!;
		input.value = CASES;
		input.dispatch('input');
		await click(modal!.contentEl, 'Save');
		const created = kit.openNote.mock.calls[0]![0];
		const { frontmatter, body } = readNote(await kit.app.vault.read(created));
		expect(frontmatter).toMatchObject({ type: 'eval', eval_alvo: note.path });
		expect(parseEval(body)).toMatchObject({ problems: [], cases: [{ name: 'a' }] });

		requestUrl.mockResolvedValue(answer(CASES.replace('Case a', 'Case b')));
		const [more] = await capture(SuggestedCasesModal, () => kit.lab.suggestCases(created));
		await click(more!.contentEl, 'Save');
		expect(sentBody(1)).toContain('These cases already exist');
		expect(parseEval(readNote(await kit.app.vault.read(created)).body).cases.map(({ name }) => name)).toEqual(['a', 'b']);
		expect(requestUrl).toHaveBeenCalledTimes(2);
	});
});

describe('improve with AI', () => {
	async function improve(kit: ReturnType<typeof start>, note: ObsidianTFile) {
		return capture(ImproveModal, async () => {
			const [form] = await capture(ItemFormModal, () => kit.lab.improve(note));
			await click(form!.contentEl, 'Continue');
		});
	}
	const improved = (text: string) => `Claro!\n<improved_text>\n${text}\n</improved_text>`;

	it('shows the change, warns about lost variables, and keeps the old text as a version', async () => {
		const kit = start();
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'Oi {{nome}}\n\n<!-- pas:response -->\n## Response\n\nr');
		requestUrl.mockResolvedValue(answer(improved('Olá $& {{outro}}')));
		const [modal] = await improve(kit, note);
		expect(sentBody()).not.toContain('## Response');
		expect(texts(modal!.contentEl)).toEqual(
			expect.arrayContaining(['Variables or links that disappeared: nome', 'New variables or links: outro'])
		);
		expect(await kit.app.vault.read(note)).toContain('Oi {{nome}}');
		await click(modal!.contentEl, 'Accept');
		expect(await kit.app.vault.read(note)).toMatch(/Olá \$& \{\{outro\}\}\n\n<!-- pas:response -->\n## Response\n\nr$/);
		expect((await listSnapshots(kit.deps.app, note.path)).map(({ text }) => text)).toEqual(['Oi {{nome}}']);
	});

	it('replaces nothing when the note changed, or the answer is cut or has no text', async () => {
		const kit = start();
		const note = await addNote(kit.app, 'p', { type: 'prompt', ...MODEL }, 'um');
		requestUrl.mockResolvedValue(answer(improved('dois')));
		const [modal] = await improve(kit, note);
		await kit.app.vault.process(note, (raw: string) => raw.replace('um', 'três'));
		await click(modal!.contentEl, 'Accept');
		expect(notices()).toContain('the note changed');
		requestUrl.mockResolvedValue(answer('<improved_text>cortad', 'incomplete'));
		expect(await improve(kit, note)).toHaveLength(0);
		expect(readNote(await kit.app.vault.read(note)).body).toBe('três');
		expect(await listSnapshots(kit.deps.app, note.path)).toEqual([]);
		expect(readImproved('sem marcas')).toBeUndefined();
	});

	it('refuses a text that would break the structure of an agent', async () => {
		const { app, deps } = start();
		const body = replaceSectionContent(generateAgentBody(), 'system-prompt', '## System Prompt\n\nv1\n');
		const file = await addNote(app, 'a', { type: 'agent' }, body);
		const before = await readNoteState(deps.app, file);
		await expect(replaceNoteText(deps, file, before, 'x\n<!-- pas:changelog -->', '')).rejects.toThrow();
		expect((await readNoteState(deps.app, file)).text).toBe('v1');
		await replaceNoteText(deps, file, before, 'v2', '');
		expect((await readNoteState(deps.app, file)).text).toBe('v2');
	});

	it('a private note is not sent to a server elsewhere', async () => {
		const kit = start();
		const note = await addNote(kit.app, 'p', { type: 'prompt', private: true, ...MODEL }, 'um');
		expect(await improve(kit, note)).toHaveLength(0);
		await expect(kit.lab.suggestCases(note)).rejects.toThrow();
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('compares placeholders by name', () => {
		expect(comparePlaceholders('{{a=1}} {{[[N]]}}', '{{a|x}} {{b}}')).toEqual({ lost: ['[[N]]'], added: ['b'] });
	});
});

describe('run on selection', () => {
	const at = (line: number, ch: number) => ({ line, ch });
	function editorWith(line: string, from: number, to: number) {
		let text = line;
		const editor = {
			getSelection: () => text.slice(from, to),
			getCursor: (side: string) => at(0, side === 'from' ? from : to),
			getRange: (a: { ch: number }, b: { ch: number }) => text.slice(a.ch, b.ch),
			replaceRange: (next: string, a: { ch: number }, b = a) => (text = text.slice(0, a.ch) + next + text.slice(b.ch)),
		};
		return { editor: editor as unknown as Editor, read: () => text, type: (next: string) => (text = next) };
	}

	async function run(kit: ReturnType<typeof start>, promptBody: string, properties: object = MODEL) {
		const prompt = await addNote(kit.app, 'traduzir', { type: 'prompt', ...properties }, promptBody);
		const file = await addNote(kit.app, 'nota', {}, 'um dois três');
		const view = { file } as { file: ObsidianTFile | null };
		const page = editorWith('um dois três', 3, 7);
		const selection = readSelection(page.editor, view as MarkdownFileInfo)!;
		const [modal] = await capture(SelectionResultModal, () =>
			runOnSelection({
				...kit, app: asApp(kit.app), file: prompt, selection,
				openModal: () => Promise.resolve(undefined),
				openFillModal: (names) => Promise.resolve(new Map(names.map((name) => [name, name === 'selection' ? selection.text : 'x']))),
				onFinished: (finished) => kit.lab.recordPromptRun(prompt, finished),
			})
		);
		return { modal: modal!, page, view, file };
	}

	it('uses {{selection}}, or the end of the prompt', () => {
		expect(withSelection('a {{selection}}')).toBe('a {{selection}}');
		expect(withSelection('a')).toBe('a\n\n{{selection}}');
	});

	it('replaces only after showing the difference', async () => {
		const kit = start();
		requestUrl.mockResolvedValue(answer('two'));
		const { modal, page } = await run(kit, 'Traduza');
		expect(sentBody()).toContain('Traduza\\n\\ndois');
		await click(modal.contentEl, 'Replace selection');
		expect(texts(modal.contentEl)).toEqual(expect.arrayContaining(['- dois', '+ two']));
		expect(page.read()).toBe('um dois três');
		await click(modal.contentEl, 'Replace');
		expect(page.read()).toBe('um two três');
	});

	it('writes nothing when the text moved or another note is open', async () => {
		const kit = start();
		requestUrl.mockResolvedValue(answer('two'));
		const { modal, page, view, file } = await run(kit, 'Traduza {{selection}}');
		page.type('X um dois três');
		await click(modal.contentEl, 'Insert below');
		expect(page.read()).toBe('X um dois três');
		page.type('um dois três');
		view.file = null;
		await click(modal.contentEl, 'Insert below');
		expect(page.read()).toBe('um dois três');
		view.file = file;
		await click(modal.contentEl, 'Insert below');
		expect(page.read()).toBe('um dois\n\ntwo três');
	});

	it('a selection from a private note stays here, and so does the record of the run', async () => {
		const kit = start({ privateFolders: 'Agentes de IA/Studio', recordRuns: true });
		await expect(run(kit, 'Traduza')).rejects.toThrow();
		expect(requestUrl).not.toHaveBeenCalled();
		const here = start({ privateFolders: 'Agentes de IA/Studio', recordRuns: true });
		requestUrl.mockResolvedValue({ status: 200, json: { choices: [{ message: { content: 'two' }, finish_reason: 'stop' }] } });
		await run(here, 'Traduza', { llm_provider: 'local', llm_model: 'm' });
		expect((await here.runs())[0]?.frontmatter.private).toBe(true);
	});
});

describe('the plugin itself', () => {
	it('a linked note reaches the form and the model; a missing one stops the run', async () => {
		const { app } = start();
		const plugin = new PromptAgentStudioPlugin(app as never, {} as never);
		await plugin.onload();
		plugin.settings.sensitiveData = 'off';
		const run = () => (plugin as unknown as { runActivePrompt(): Promise<void> }).runActivePrompt();
		await addNote(app, 'Guia', {}, 'texto do guia');
		app.workspace.activeFile = await addNote(app, 'bom', { type: 'prompt', ...MODEL }, 'Siga {{[[Guia]]}}');
		requestUrl.mockResolvedValue(answer('ok'));
		let running: Promise<void> = Promise.resolve();
		const [form] = await capture(VariableFillModal, () => {
			running = run();
			return Promise.resolve();
		});
		await click(form!.contentEl, 'Continue');
		await running;
		expect(sentBody()).toContain('Siga texto do guia');

		app.workspace.activeFile = await addNote(app, 'ruim', { type: 'prompt', ...MODEL }, 'Siga {{[[Nada]]}}');
		await run();
		expect(notices()).toContain('[[Nada]] was not found');
		expect(requestUrl).toHaveBeenCalledTimes(1);
	});
});
