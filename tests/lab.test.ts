import type { TFile as ObsidianTFile } from 'obsidian';
import { VariableFillModal } from '../src/commands/VariableFillModal';
import { EvalModal } from '../src/evals/EvalModal';
import { checkLocally, readJudgement } from '../src/evals/criteria';
import type { Criterion } from '../src/evals/parseEval';
import { evalTemplate, parseEval } from '../src/evals/parseEval';
import { fenced } from '../src/evals/report';
import { countCalls, findPlanProblems, runEval, summarize } from '../src/evals/runEval';
import type { EvalPlan } from '../src/evals/runEval';
import { Lab } from '../src/lab/lab';
import { contextValues } from '../src/lab/noteContext';
import { lastValues, moveLastValues, rememberValues } from '../src/prompts/lastValues';
import { detectVariables, parseVariables, substituteVariables } from '../src/prompts/variables';
import * as compatible from '../src/providers/compatible';
import { ModelCatalog } from '../src/providers/models';
import type { Permit } from '../src/privacy/outgoing';
import { executeRun } from '../src/runs/executeRun';
import { redact } from '../src/runs/redact';
import { costOf, parsePrices } from '../src/runs/pricing';
import { generateRunsBase } from '../src/runs/runLog';
import type { ProviderProfile } from '../src/providers/profiles';
import { getProviderAccess } from '../src/settings/providerKeys';
import { readNote } from '../src/storage/readNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import { listSnapshots, restoreSnapshot, saveSnapshot, updateNoteReferences, versionLabel } from '../src/versions/snapshots';
import { VersionsModal } from '../src/versions/VersionsModal';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { App, ElementStub, Notice, Setting, parseYaml, requestUrl } from './__mocks__/obsidian';
import { addNote, asApp, makeSettings, useMoment, cleared } from './helpers/vault';
import { useWorker } from './helpers/worker';

beforeAll(useWorker);
beforeEach(() => {
	useMoment();
	Notice.instances = [];
	requestUrl.mockReset();
});

const chat = (text: string, usage?: object) => ({
	status: 200,
	json: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage },
});

describe('variables', () => {
	it('reads defaults and options, and keeps plain names as they were', () => {
		expect(parseVariables('{{nome do cliente}} {{tom=formal}} {{idioma|pt|en}} {{x=b|a|b}} {{tom}} {{ }}')).toEqual([
			{ name: 'nome do cliente', options: [] },
			{ name: 'tom', defaultValue: 'formal', options: [] },
			{ name: 'idioma', options: ['pt', 'en'] },
			{ name: 'x', defaultValue: 'b', options: ['a', 'b'] },
		]);
	});

	it('takes the default from any occurrence and fills all of them', () => {
		const text = '{{tom}} / {{tom=formal}}';
		expect(detectVariables(text)).toEqual(['tom']);
		expect(substituteVariables(text, new Map())).toBe('formal / formal');
		expect(substituteVariables(text, new Map([['tom', '']]))).toBe(' / ');
		expect(substituteVariables(text, new Map([['tom', '{{tom}}$&']]))).toBe('{{tom}}$& / {{tom}}$&');
	});

	it('the form starts with known values, defaults and options', () => {
		let result: Map<string, string> | undefined;
		const names = ['a', 'b', 'c', 'd'];
		const modal = new VariableFillModal(
			asApp(new App()),
			names,
			'{{a}} {{b=2}} {{c|x|y}} {{d|x|y}}',
			'Continue',
			(values) => (result = values),
			new Map([
				['a', { value: 'last', hint: 'h' }],
				['d', { value: 'gone from the list', hint: 'h' }],
			])
		);
		modal.open();
		const settings = settingsIn(modal.contentEl);
		expect(settings.find((s) => s.nameText === 'a')?.descText).toBe('h');
		expect(settings.find((s) => s.nameText === 'd')?.descText).toBe('');
		clickIn(modal.contentEl, 'Continue');
		expect([...(result ?? [])]).toEqual([['a', 'last'], ['b', '2'], ['c', 'x'], ['d', 'x']]);
	});

	it('remembers values per note, follows a rename and forgets blanks', () => {
		const app = asApp(new App());
		rememberValues(app, 'p.md', new Map([['a', '1'], ['b', ' '], ['c', 'x'.repeat(3000)]]));
		moveLastValues(app, 'p.md', 'q.md');
		expect([lastValues(app, 'p.md'), lastValues(app, 'q.md')]).toEqual([{}, { a: '1' }]);
		rememberValues(app, 'q.md', new Map([['a', '']]));
		expect(lastValues(app, 'q.md')).toEqual({});
	});

	it('fills {{note}} and {{selection}} from the note given, without its Properties', async () => {
		const app = new App();
		const file = await addNote(app, 'fonte', { type: 'x' }, 'corpo\n');
		app.workspace.getLeavesOfType = () => [{ view: { file, editor: { getSelection: () => 'trecho' } } }];
		const values = await contextValues(asApp(app), file, ['note', 'selection', 'other']);
		expect([...values].map(([name, { value }]) => [name, value])).toEqual([['selection', 'trecho'], ['note', 'corpo']]);
		expect((await contextValues(asApp(app), null, ['note'])).get('note')?.value).toBe('');
	});
});

describe('OpenAI-compatible provider', () => {
	const profile: ProviderProfile = { id: 'custom', name: 'Local', format: 'compatible', baseUrl: 'http://localhost:11434/v1/' };
	const settings = makeSettings({ providers: [profile], providerBindings: { custom: { server: 'http://localhost:11434' } } });

	it('runs without a key and reads text and tokens', async () => {
		requestUrl.mockResolvedValueOnce(chat('oi', { prompt_tokens: 3, completion_tokens: 5 }));
		const outcome = await executeRun({
			profile, model: 'llama', apiKey: '', message: cleared('p', 's'), settings,
		});
		expect(outcome).toEqual({ ok: true, text: 'oi', truncated: false, usage: { inputTokens: 3, outputTokens: 5 } });
		const request = requestUrl.mock.calls[0]?.[0];
		expect(request?.url).toBe('http://localhost:11434/v1/chat/completions');
		expect(request?.headers).toEqual({});
		expect(JSON.parse(request?.body ?? '')).toEqual({
			model: 'llama',
			messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'p' }],
			stream: false,
		});
	});

	it('sends the key when there is one', () => {
		expect(compatible.buildRequest('k', 'm', 'p', undefined, { baseUrl: 'https://x/v1' }).headers).toEqual({
			Authorization: 'Bearer k',
		});
	});

	it('reports a cut answer and an empty one', () => {
		const body = (content: string | null, finish_reason: string) => ({ choices: [{ message: { content }, finish_reason }] });
		expect(compatible.parseResponse(body('a', 'length')).truncated).toBe(true);
		expect(() => compatible.parseResponse(body(null, 'stop'))).toThrow();
		expect(() => compatible.parseResponse({ choices: [] })).toThrow();
	});

	it('an empty key never mangles an error message', () => {
		expect(redact('HTTP 404', '')).toBe('HTTP 404');
	});

	it('needs an address, not a key', () => {
		const app = asApp(new App());
		expect(getProviderAccess(app, makeSettings(), 'custom')).toEqual({ ok: false, missing: 'profile' });
		expect(getProviderAccess(app, settings, 'custom')).toEqual({ ok: true, apiKey: '', profile });
		expect(getProviderAccess(app, settings, 'openai')).toEqual({ ok: false, missing: 'key' });
	});

	it.each([
		['http://localhost:11434/v1', true],
		['https://openrouter.ai/api/v1', true],
		['localhost:11434', false],
		['file:///etc', false],
		['https://user:pass@x.com', false],
	])('address %s is usable: %s', (url, usable) => expect(compatible.isUsableBaseUrl(url)).toBe(usable));

	it('lists the models of the current address only', async () => {
		const app = asApp(new App());
		let url = 'http://a/v1';
		const at = () => ({ ...profile, baseUrl: url });
		const catalog = new ModelCatalog(app, () => ({ profile: at(), apiKey: '' }));
		const list = async (id: string) => {
			requestUrl.mockResolvedValueOnce({ status: 200, json: { data: [{ id }] } });
			return (await catalog.list(at())).map((model) => model.id);
		};
		expect(await list('one')).toEqual(['one']);
		url = 'http://b/v1';
		expect(await list('two')).toEqual(['two']);
		expect((await catalog.list(at())).map((model) => model.id)).toEqual(['two']);
		expect(requestUrl).toHaveBeenCalledTimes(2);
	});
});

describe('prices', () => {
	it('accepts model IDs with colons and decimal commas, and lists what it cannot read', () => {
		const { prices, invalid } = parsePrices('org/model:free: 1,5 / 6\n# note\n\nm = 0 / 0\nbroken 3');
		expect([...prices]).toEqual([['org/model:free', { input: 1.5, output: 6 }], ['m', { input: 0, output: 0 }]]);
		expect(invalid).toEqual(['broken 3']);
		expect(costOf(prices.get('org/model:free'), { inputTokens: 1_000_000, outputTokens: 500_000 })).toBe(4.5);
		expect(costOf(prices.get('other'), { inputTokens: 1, outputTokens: 1 })).toBeUndefined();
		expect(costOf(prices.get('m'), { inputTokens: 1 })).toBeUndefined();
	});
});

function setup(settings = makeSettings()) {
	const app = new App();
	const vaultStorage = new VaultStorage(asApp(app));
	return { app, vaultStorage, settings, deps: { app: asApp(app), vaultStorage } };
}

describe('versions', () => {
	it('saves, skips an unchanged note, and restores keeping the answers and the destinations', async () => {
		const { app, deps } = setup();
		const body = 'texto um\n\n<!-- pas:response -->\n## Response\n\nresposta';
		const file = await addNote(app, 'p', { type: 'prompt', llm_provider: 'openai', llm_model: 'a', destinos: ['x'] }, body);
		expect(await saveSnapshot(deps, file, 'primeira')).toEqual({ created: true, number: 1 });
		expect(await saveSnapshot(deps, file, '')).toEqual({ created: false, number: 1 });
		expect(await versionLabel(deps.app, file)).toBe('v1');

		await app.vault.process(file, (raw: string) =>
			raw.replace('texto um', () => 'texto $& dois').replace('llm_model: a', 'llm_model: b').replace('- x', '- y')
		);
		expect(await versionLabel(deps.app, file)).toBe('current');
		const [v1] = await listSnapshots(deps.app, file.path);
		expect(await restoreSnapshot(deps, file, v1!)).toEqual({ created: true, number: 2 });
		const { frontmatter, body: restored } = readNote(await app.vault.read(file));
		expect(frontmatter).toMatchObject({ type: 'prompt', llm_model: 'a', destinos: ['y'] });
		expect(restored).toBe(body);
		expect((await listSnapshots(deps.app, file.path)).map(({ number, text }) => [number, text])).toEqual([
			[2, 'texto $& dois'],
			[1, 'texto um'],
		]);
	});

	it('restores only the System Prompt of an agent, also with Windows line breaks', async () => {
		const { app, deps } = setup();
		const body = replaceSectionContent(generateAgentBody(), 'system-prompt', '## System Prompt\n\nv1 $& texto\n');
		const file = await addNote(app, 'a', { type: 'agent' }, body.replace(/\n/g, '\r\n'));
		await saveSnapshot(deps, file, '');
		await app.vault.process(file, (raw: string) => raw.replace('v1 $& texto', () => 'v2'));
		const [v1] = await listSnapshots(deps.app, file.path);
		expect(v1?.text).toBe('v1 $& texto');
		await restoreSnapshot(deps, file, v1!);
		expect(readNote(await app.vault.read(file)).body.trim()).toBe(body.trim());
	});

	it('a text that starts with --- survives the round trip', async () => {
		const { app, deps } = setup();
		const text = '---\nchave: valor\n---\nfim';
		const file = await addNote(app, 's', { type: 'skill' }, `\n${text}\n`);
		await saveSnapshot(deps, file, '');
		expect((await listSnapshots(deps.app, file.path))[0]?.text).toBe(text);
	});

	it('refuses notes without versions and empty ones', async () => {
		const { app, deps } = setup();
		await expect(saveSnapshot(deps, await addNote(app, 'x', { type: 'eval' }, 'a'), '')).rejects.toThrow('Only prompt');
		await expect(saveSnapshot(deps, await addNote(app, 'y', { type: 'prompt' }, ' '), '')).rejects.toThrow('no text');
	});

	it('versions and tests follow a renamed note', async () => {
		const { app, deps } = setup();
		const file = await addNote(app, 'p', { type: 'prompt' }, 'texto');
		await saveSnapshot(deps, file, '');
		const [v1] = await listSnapshots(deps.app, file.path);
		app.metadataCache.setFileCache(v1!.file.path, { frontmatter: { versao_de: file.path } });
		await updateNoteReferences(deps, file.path, 'novo.md');
		expect(await listSnapshots(deps.app, 'novo.md')).toHaveLength(1);
	});

	it('the dialog compares two versions and restores the chosen one', async () => {
		const { app, deps } = setup();
		const file = await addNote(app, 'p', { type: 'prompt' }, 'antes');
		await saveSnapshot(deps, file, '');
		const snapshots = await listSnapshots(deps.app, file.path);
		const restore = jest.fn(() => Promise.resolve());
		const current = { type: 'prompt' as const, text: 'depois', config: {} };
		const modal = new VersionsModal(deps.app, 'p', current, snapshots, { open: jest.fn(), restore });
		modal.open();
		expect(texts(modal.contentEl).join('\n')).toMatch(/antes[\s\S]*depois/);
		clickIn(modal.contentEl, 'Restore this version');
		expect(restore).toHaveBeenCalledWith(snapshots[0]);
	});
});

const EVAL = `Intro
## Caso Bom
### Variáveis
- nome: Ana
  Maria
### Critérios
- contém: OLÁ
- não contém: erro
- regex: /^ol/i
- juiz: É educado?
## Case 2
### Input
## título do usuário
texto
### Criteria
- json
`;

describe('test notes', () => {
	it('reads cases in both languages and keeps other headings as text', () => {
		const { cases, problems } = parseEval(EVAL.replace(/\n/g, '\r\n'));
		expect(problems).toEqual([]);
		expect(cases).toEqual([
			{
				name: 'Bom',
				input: '',
				variables: new Map([['nome', 'Ana\nMaria']]),
				criteria: [
					{ kind: 'contains', text: 'OLÁ' },
					{ kind: 'not-contains', text: 'erro' },
					{ kind: 'regex', source: '^ol', flags: 'i' },
					{ kind: 'judge', question: 'É educado?' },
				],
			},
			{ name: '2', input: '## título do usuário\ntexto', variables: new Map(), criteria: [{ kind: 'json' }] },
		]);
	});

	it('says what is wrong instead of ignoring it', () => {
		const { problems } = parseEval('## Case A\n### Criteria\n- regex: (\n- parece: x\n- contains:\n');
		expect(problems).toHaveLength(3);
		expect(parseEval('texto').problems).toHaveLength(1);
	});

	it('the template is readable by the parser and asks for a criterion', () => {
		const { cases, problems } = parseEval(evalTemplate(false, ['a']));
		expect(cases).toHaveLength(1);
		expect(problems).toEqual(['Case 1: the criterion "contains" is empty']);
	});

	it.each<[Exclude<Criterion, { kind: 'judge' }>, string, boolean]>([
		[{ kind: 'contains', text: 'Olá' }, 'olá, mundo', true],
		[{ kind: 'not-contains', text: 'x' }, 'X', false],
		[{ kind: 'regex', source: '\\d', flags: '' }, 'a', false],
		[{ kind: 'json' }, '```json\n{"a":1}\n```', true],
		[{ kind: 'json' }, 'aqui: {"a":1}', false],
	])('%o on %s is %s', async (criterion, answer, passed) =>
		expect((await checkLocally(criterion, answer)).passed).toBe(passed));

	it('an unclear judge counts as neither pass nor fail', () => {
		expect(readJudgement('q', 'claro: {"pass": false, "reason": "r"}')).toMatchObject({ passed: false, detail: 'r' });
		expect(readJudgement('q', 'talvez').passed).toBeUndefined();
		expect(readJudgement('q', '{"pass": "yes"}').passed).toBeUndefined();
	});

	it('an answer with code blocks cannot leave its own block', () => {
		expect(fenced('a\n````\nb')).toBe('`````text\na\n````\nb\n`````');
	});
});

describe('runEval', () => {
	const model = { provider: 'openai', model: 'm' } as const;
	const plan = (over: Partial<EvalPlan> = {}): EvalPlan => ({
		type: 'prompt',
		cases: [
			{
				name: '1',
				input: '',
				variables: new Map([['nome', 'Ana']]),
				criteria: [{ kind: 'contains', text: 'ana' }, { kind: 'judge', question: 'ok?' }],
			},
		],
		versions: [{ label: 'v1', text: 'Oi {{nome}}' }, { label: 'v2', text: 'Olá {{nome}} {{tom=calmo}}' }],
		models: [model],
		repetitions: 2,
		judge: model,
		...over,
	});
	const reply = (text: string) => ({ ok: true as const, text, truncated: false, usage: { inputTokens: 10, outputTokens: 10 } });

	it('makes exactly the calls it announced, and sums only what is known', async () => {
		const call = jest.fn((_c: unknown, prompt: string, system?: string) =>
			Promise.resolve(reply(system ? '{"pass": false, "reason": "r"}' : prompt))
		);
		const progress: string[] = [];
		const results = await runEval(plan(), {
			call,
			isStopped: () => false,
			onProgress: (done, total) => progress.push(`${done}/${total}`),
		});
		const { answers, judge } = countCalls(plan());
		expect([answers, judge, call.mock.calls.length]).toEqual([4, 4, 8]);
		expect(progress).toEqual(['0/4', '1/4', '2/4', '3/4', '4/4']);
		expect(results.map((r) => [r.version, r.attempts.map((a) => a.outcome.ok && a.outcome.text)])).toEqual([
			['v1', ['Oi Ana', 'Oi Ana']],
			['v2', ['Olá Ana calmo', 'Olá Ana calmo']],
		]);
		const { prices } = parsePrices('m: 1 / 1');
		expect(summarize(results[0]!, ({ model }) => prices.get(model))).toMatchObject({ passRate: 50, failures: 0, inputTokens: 20, costUsd: 0.00004 });
		expect(summarize(results[0]!, () => undefined).costUsd).toBeUndefined();
	});

	it('an agent gets its text as system prompt; a failed call has no verdict', async () => {
		const call = jest.fn(() => Promise.resolve({ ok: false as const, reason: 'timeout' as const, error: 'e' }));
		const cases = [{ name: '1', input: 'pergunta', variables: new Map<string, string>(), criteria: [{ kind: 'json' as const }] }];
		const results = await runEval(plan({ type: 'agent', cases, versions: [{ label: 'v1', text: 'sys {{x}}' }], repetitions: 1 }), {
			call, isStopped: () => false, onProgress: () => undefined,
		});
		expect(call).toHaveBeenCalledWith(model, 'pergunta', 'sys {{x}}');
		expect(summarize(results[0]!, () => undefined)).toMatchObject({ passRate: undefined, failures: 1, inputTokens: undefined });
	});

	it('stopping keeps the answers that already arrived', async () => {
		let calls = 0;
		const results = await runEval(plan({ repetitions: 10, judge: undefined }), {
			call: () => Promise.resolve(reply(String(++calls))),
			isStopped: () => calls >= 3,
			onProgress: () => undefined,
		});
		expect(results.flatMap((r) => r.attempts)).toHaveLength(calls);
		expect(calls).toBeLessThan(20);
	});

	it('finds missing variables and inputs before spending', () => {
		const [test] = plan().cases;
		const empty = { ...test!, variables: new Map([['nome', '']]) };
		expect(findPlanProblems(plan({ cases: [empty] }))).toHaveLength(2);
		expect(findPlanProblems(plan())).toEqual([]);
		expect(findPlanProblems(plan({ type: 'agent' }))).toHaveLength(1);
	});
});

describe('Lab, end to end', () => {
	async function start(over = {}) {
		const settings = makeSettings({ modelPrices: 'm: 1 / 1', ...over });
		const { app, vaultStorage } = setup();
		const saveSettings = jest.fn(() => Promise.resolve());
		const openNote = jest.fn((_file: ObsidianTFile) => Promise.resolve());
		const lab = new Lab({
			app: asApp(app), vaultStorage, getSettings: () => settings, saveSettings, openNote,
			pickModel: () => Promise.resolve(undefined),
		});
		const file = await addNote(app, 'saudar', { type: 'prompt', llm_provider: 'openai', llm_model: 'm' }, 'Oi {{nome}}');
		const paths = (part: string) => app.vault.getMarkdownFiles().map((f) => f.path).filter((path) => path.includes(part));
		return { app, lab, file, openNote, paths, saveSettings };
	}

	/** Opens a dialog and hands it back. */
	async function capture(action: () => Promise<void>): Promise<EvalModal> {
		const opened: EvalModal[] = [];
		const spy = jest.spyOn(EvalModal.prototype, 'open').mockImplementation(function (this: EvalModal) {
			opened.push(this);
			this.onOpen();
		});
		await action();
		spy.mockRestore();
		return opened[0]!;
	}

	it('creates a test, asks before spending, runs it and records the result', async () => {
		const { app, lab, file, openNote, paths, saveSettings } = await start();
		app.secretStorage.setSecret('prompt-agent-studio-openai', 'segredo-123');
		await lab.createEval(file);
		const evalFile = openNote.mock.calls[0]![0];
		expect(evalFile.path).toBe('Agentes de IA/Studio/saudar-teste.md');
		await app.vault.process(evalFile, (raw: string) =>
			raw.replace('- nome: ', '- nome: Ana').replace('- contains: ', '- contains: ana')
		);

		const modal = await capture(() => lab.openEval(evalFile));
		expect(texts(modal.contentEl)).toContain('This will make 1 calls to the models. Each one may be charged by the provider.');
		expect(requestUrl).not.toHaveBeenCalled();
		requestUrl.mockResolvedValue({
			status: 200,
			json: {
				status: 'completed',
				output: [{ type: 'message', content: [{ type: 'output_text', text: 'Olá, Ana' }] }],
				usage: { input_tokens: 500_000, output_tokens: 500_000 },
			},
		});
		clickIn(modal.contentEl, 'Run');
		await flush();

		const shown = texts(modal.contentEl);
		expect(shown).toEqual(expect.arrayContaining(['current', 'OpenAI / m', '100%', 'US$ 1.0000', '0']));
		const [runPath] = paths('/Runs/');
		const raw = await app.vault.read(app.vault.getAbstractFileByPath(runPath!) as never);
		expect(readNote(raw).frontmatter).toMatchObject({
			type: 'run', run_alvo: file.path, run_teste: evalFile.path, run_modelo: 'm', run_aprovacao: 100, run_custo_usd: 1,
		});
		expect(raw).toContain('✅ contains: ana');
		expect(raw).not.toContain('segredo');
		expect(app.vault.getAbstractFileByPath('Agentes de IA/execucoes.base')).toBeTruthy();
		expect(saveSettings).toHaveBeenCalledTimes(1);
	});

	it('without a key nothing is sent and the choices stay on screen', async () => {
		const { app, lab, file } = await start();
		const test = await addNote(app, 't', { type: 'eval', eval_alvo: file.path }, '## Case 1\n### Variables\n- nome: A\n');
		const modal = await capture(() => lab.openEval(test));
		clickIn(modal.contentEl, 'Run');
		await flush();
		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances[0]?.message).toContain('no OpenAI key configured');
		expect(texts(modal.contentEl)).toContain('Test saudar');
	});

	it('explains a test whose note is gone', async () => {
		const { app, lab } = await start();
		const test = await addNote(app, 't', { type: 'eval', eval_alvo: 'x.md' }, EVAL);
		await expect(lab.openEval(test)).rejects.toThrow('x.md');
	});

	it('records "Run prompt" only when asked', async () => {
		const run = {
			choice: { provider: 'openai', model: 'org/m:free' },
			outcome: { ok: true, text: 'r', truncated: false, usage: {} },
			text: 'r',
			seconds: 1.26,
			permit: { forRecord: (text: string) => text } as Permit,
		} as const;
		const off = await start();
		await off.lab.recordPromptRun(off.file, run);
		expect(off.paths('/Runs/')).toEqual([]);
		const on = await start({ recordRuns: true, runsBaseShipped: true });
		await on.lab.recordPromptRun(on.file, run);
		await on.lab.recordPromptRun(on.file, run);
		expect(on.paths('/Runs/')).toHaveLength(2);
		expect(on.paths('/Runs/')[0]).toMatch(/\/Runs\/[^/:]*org-m-free\.md$/);
		expect(on.app.vault.getAbstractFileByPath('Agentes de IA/execucoes.base')).toBeNull();
	});

	it('the runs Base is valid YAML', () => {
		expect(parseYaml(generateRunsBase())).toMatchObject({ views: [{ type: 'table' }] });
	});
});

async function flush(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function walk(el: unknown): Array<ElementStub | Setting> {
	return (el as ElementStub).children.flatMap((child) =>
		child instanceof ElementStub ? [child, ...walk(child)] : child instanceof Setting ? [child] : []
	);
}

const settingsIn = (el: unknown) => walk(el).filter((child): child is Setting => child instanceof Setting);
const texts = (el: unknown) =>
	walk(el).flatMap((child) => (child instanceof ElementStub && child.text ? [child.text] : []));

function clickIn(el: unknown, label: string): void {
	const button = settingsIn(el).flatMap((s) => s.components).find((c) => c.buttonText === label);
	if (!button) throw new Error(`no button "${label}"`);
	void button.onClickHandler?.();
}
