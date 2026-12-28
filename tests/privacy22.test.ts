import fs from 'fs';
import path from 'path';
import { runPrompt } from '../src/commands/runPrompt';
import { exportPromptAsSkill } from '../src/commands/exportPrompt';
import { reportBody } from '../src/evals/report';
import { estimateCost, plannedTexts, runEval } from '../src/evals/runEval';
import type { EvalPlan } from '../src/evals/runEval';
import { playgroundRun } from '../src/playground/playgroundRun';
import { openRun } from '../src/privacy/outgoing';
import type { Destination, RunPlan } from '../src/privacy/outgoing';
import { isPrivateNote, movePrivateFolder, staysOnThisComputer } from '../src/privacy/privateNotes';
import { Codes, findSensitive, preview } from '../src/privacy/sensitive';
import type { FilledValues } from '../src/prompts/variables';
import { findProfile } from '../src/providers/profiles';
import type { ProviderProfile } from '../src/providers/profiles';
import { condensePrices, priceLookup, updatePriceList } from '../src/runs/pricing';
import { addSpending, limitReached, spent } from '../src/runs/spending';
import { VaultStorage } from '../src/storage/vaultStorage';
import { generateAgentBody } from '../src/agents/agentAnchors';
import { ChoiceModal } from '../src/views/ChoiceModal';
import { App, ElementStub, Notice, Setting, requestUrl } from './__mocks__/obsidian';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';

const CPF = '529.982.247-25';
const OPENAI: Destination = { profile: findProfile([], 'openai')!, apiKey: 'k', model: 'm' };
const localProfile: ProviderProfile = { id: 'ollama', name: 'Ollama', format: 'compatible', baseUrl: 'http://localhost:11434/v1' };
const LOCAL: Destination = { profile: localProfile, apiKey: '', model: 'llama' };

const openAiReply = (text: string, usage?: object) => ({
	status: 200,
	json: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }], usage },
});
const localReply = (text: string) => ({ status: 200, json: { choices: [{ message: { content: text } }] } });

/** Answers every question with the button of that label and records what was asked. */
function answerWith(label: string): string[] {
	const asked: string[] = [];
	jest.spyOn(ChoiceModal.prototype, 'open').mockImplementation(function (this: ChoiceModal) {
		this.onOpen();
		const children = (this.contentEl as unknown as ElementStub).children;
		asked.push(
			children
				.flatMap((child) => (child instanceof ElementStub ? [child, ...child.children] : []))
				.map((child) => (child as ElementStub).text)
				.join('\n')
		);
		const buttons = children.flatMap((child) => (child instanceof Setting ? child.components : []));
		buttons.find(({ buttonText }) => buttonText === label)?.onClickHandler?.();
	});
	return asked;
}

const sentBodies = () => requestUrl.mock.calls.map(([request]) => String(request.body));

function open(app: App, over: Partial<RunPlan> = {}) {
	const plan = { settings: makeSettings(), purpose: 'use' as const, sources: [], destinations: [OPENAI], texts: [], ...over };
	return openRun({ app: asApp(app), ...plan });
}

beforeAll(useMoment);
afterEach(() => {
	Notice.instances = [];
	requestUrl.mockReset();
	jest.restoreAllMocks();
});

describe('sensitive data', () => {
	it.each([
		['me escreva: ana.silva+x@exemplo.com.br.', 'EMAIL', 'ana.silva+x@exemplo.com.br'],
		[`cpf ${CPF}`, 'CPF', CPF],
		['cpf 52998224725', 'CPF', '52998224725'],
		['11.222.333/0001-81', 'CNPJ', '11.222.333/0001-81'],
		['12.ABC.345/01DE-35', 'CNPJ', '12.ABC.345/01DE-35'],
		['Senha: hunter22', 'PASSWORD', 'hunter22'],
		['{"password": "abc12345"}', 'PASSWORD', 'abc12345'],
		['postgres://user:s3nh#4@db.exemplo.com/x', 'PASSWORD', 's3nh#4'],
		['use sk-abcdefghijklmnopqrstuvwx', 'SECRET', 'sk-abcdefghijklmnopqrstuvwx'],
	])('finds the value in "%s"', (text, kind, value) => {
		expect(findSensitive(text)).toEqual([{ kind, value, start: text.indexOf(value) }]);
	});

	it.each(['cpf 529.982.247-26', '111.111.111-11', '11.222.333/0001-82', 'pedido 12345678901234', '@ana', 'v1.2.3'])(
		'leaves "%s" alone',
		(text) => expect(findSensitive(text)).toEqual([])
	);

	it('swaps each value for the same code everywhere, and puts it back', () => {
		const codes = new Codes();
		const text = `ana@x.com, bia@x.com, ana@x.com e [EMAIL_1]`;
		const hidden = codes.hide(text);
		expect(hidden).toBe('[EMAIL_2], [EMAIL_3], [EMAIL_2] e [EMAIL_1]');
		expect(codes.restore(`Oi [EMAIL_2], [EMAIL_9]`)).toBe('Oi ana@x.com, [EMAIL_9]');
	});

	it('a private key is hidden whole', () => {
		const key = '-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----';
		expect(new Codes().hide(`a ${key} b`)).toBe('a [SECRET_1] b');
	});

	it('the preview never shows a whole value', () => {
		for (const text of [CPF, 'a@b.co', 'senha: 1234']) {
			const [item] = findSensitive(text);
			expect(item && preview(item).length).toBeLessThan(item!.value.length);
		}
	});

	it('stays fast on a long text made to be slow', () => {
		const startedAt = Date.now();
		for (const piece of ['a.', 'a@a.', 'senha ', '1', 'a:', '-----BEGIN PRIVATE KEY-----']) {
			findSensitive(piece.repeat(20_000));
		}
		expect(Date.now() - startedAt).toBeLessThan(3000);
	});
});

describe('what is sent', () => {
	it('with codes, the real value reaches neither the request nor the record, and comes back in the answer', async () => {
		const asked = answerWith('Replace with codes and send');
		requestUrl.mockResolvedValue(openAiReply('Feito para [EMAIL_1]'));
		const permit = await open(new App(), { texts: ['ana@x.com'] });
		const outcome = await permit!.send(OPENAI, 'Escreva para ana@x.com', `Regras ${CPF}`);
		expect(asked).toHaveLength(1);
		expect(asked[0]).toContain('OpenAI');
		expect(asked[0]).not.toContain('ana@x.com');
		expect(sentBodies()[0]).not.toContain('ana@x.com');
		expect(sentBodies()[0]).not.toContain(CPF);
		expect(outcome).toMatchObject({ ok: true, text: 'Feito para ana@x.com' });
		expect(permit!.forRecord('ana@x.com')).toBe('[EMAIL_1]');
	});

	it('"Send anyway" sends the text as it is, and cancelling sends nothing', async () => {
		answerWith('Send anyway');
		requestUrl.mockResolvedValue(openAiReply('ok'));
		const permit = await open(new App(), { texts: ['ana@x.com'] });
		await permit!.send(OPENAI, 'ana@x.com');
		expect(sentBodies()[0]).toContain('ana@x.com');
		jest.restoreAllMocks();
		answerWith('Cancel');
		expect(await open(new App(), { texts: ['ana@x.com'] })).toBeUndefined();
	});

	it('data nobody asked about, such as in an answer sent to the judge, goes as a code', async () => {
		const asked = answerWith('Cancel');
		requestUrl.mockResolvedValue(openAiReply('ok'));
		const permit = await open(new App(), { texts: ['nada'] });
		await permit!.send(OPENAI, 'resposta com ana@x.com');
		expect(asked).toEqual([]);
		expect(sentBodies()[0]).not.toContain('ana@x.com');
	});

	it('follows the setting, and does not ask for a model on this computer', async () => {
		const asked = answerWith('Cancel');
		requestUrl.mockResolvedValue(openAiReply('ok'));
		const texts = ['ana@x.com'];
		const always = await open(new App(), { texts, settings: makeSettings({ sensitiveData: 'codes' }) });
		await always!.send(OPENAI, 'ana@x.com');
		const never = await open(new App(), { texts, settings: makeSettings({ sensitiveData: 'off' }) });
		await never!.send(OPENAI, 'ana@x.com');
		requestUrl.mockResolvedValue(localReply('ok'));
		const local = await open(new App(), { texts, destinations: [LOCAL] });
		await local!.send(LOCAL, 'ana@x.com');
		expect(sentBodies().map((body) => body.includes('ana@x.com'))).toEqual([false, true, true]);
		expect(local!.forRecord('ana@x.com')).toBe('ana@x.com');
		expect(asked).toEqual([]);
	});

	it('only the gate calls the transport, and only known places use the network', () => {
		const files = (fs.readdirSync('src', { recursive: true }) as string[]).filter((file) => file.endsWith('.ts'));
		const using = (pattern: RegExp) =>
			files
				.filter((file) => pattern.test(fs.readFileSync(path.join('src', file), 'utf8')))
				.map((file) => file.split(path.sep).join('/'))
				.sort();
		expect(using(/(?<!function )\bexecuteRun\(/)).toEqual(['privacy/outgoing.ts']);
		expect(using(/\brequestUrl\(/)).toEqual(['governance/serverSeller.ts', 'providers/models.ts', 'runs/executeRun.ts', 'runs/pricing.ts']);
		expect(using(/\bfetch\(|XMLHttpRequest|WebSocket/)).toEqual([]);
	});
});

describe('private notes', () => {
	const settings = makeSettings({ privateFolders: 'Clientes\n/RH/', privateTags: '#sigilo, interno' });

	it.each([
		['by property', { private: true }, 'x', true],
		['by property in Portuguese', { privado: true }, 'x', true],
		['by tag in Properties', { tags: ['Sigilo/caso'] }, 'x', true],
		['by tag in the text', {}, 'x #interno.', true],
		['not by a similar tag', { tags: ['interno2'] }, '#sigiloso', false],
		['not when false', { private: false }, 'x', false],
	])('%s', async (_name, frontmatter, body, expected) => {
		const app = new App();
		expect(await isPrivateNote(asApp(app), settings, await addNote(app, 'n', frontmatter, body))).toBe(expected);
	});

	it('by folder, and through every copy the plugin made of it', async () => {
		const app = new App();
		const secret = await app.vault.create('clientes/A/p.md', 'x');
		expect(await isPrivateNote(asApp(app), settings, secret as never)).toBe(true);
		const inFolder = await addNote(app, 'v1', { type: 'version', versao_de: 'Clientes/apagada.md' }, 'x');
		expect(await isPrivateNote(asApp(app), settings, inFolder)).toBe(true);
		const prompt = await addNote(app, 'p', { type: 'prompt', private: true }, 'x');
		const version = await addNote(app, 'v2', { type: 'version', version_of: prompt.path }, 'x');
		const test = await addNote(app, 't', { type: 'eval', eval_alvo: version.path }, 'x');
		expect(await isPrivateNote(asApp(app), settings, test)).toBe(true);
		const loop = await addNote(app, 'loop', { version_of: 'Agentes de IA/Studio/loop.md' }, 'x');
		expect(await isPrivateNote(asApp(app), settings, loop)).toBe(false);
	});

	it('a private folder that is renamed stays private', () => {
		expect(movePrivateFolder('Clientes/A\nRH', 'clientes', 'Contas')).toBe('Contas/A\nRH');
		expect(movePrivateFolder('/RH/', 'RH', 'Pessoas')).toBe('Pessoas');
		expect(movePrivateFolder('Clientes2', 'Clientes', 'X')).toBeUndefined();
	});

	it('a model of Ollama Cloud is not local, even at the local address', () => {
		expect(staysOnThisComputer(localProfile, 'llama3')).toBe(true);
		expect(staysOnThisComputer(localProfile, 'gpt-oss:120b-cloud')).toBe(false);
		expect(staysOnThisComputer({ ...localProfile, baseUrl: 'http://192.168.0.2:11434/v1' }, 'llama3')).toBe(false);
		expect(staysOnThisComputer(OPENAI.profile, 'm')).toBe(false);
	});

	it('goes to a local model and to no other, whatever is asked of the permit', async () => {
		const app = new App();
		const note = await addNote(app, 'n', { private: true }, 'x');
		await expect(open(app, { sources: [note] })).rejects.toThrow('private note');
		const permit = await open(app, { sources: [note], destinations: [LOCAL] });
		expect(await permit!.send(OPENAI, 'x')).toMatchObject({ ok: false, reason: 'blocked' });
		expect(requestUrl).not.toHaveBeenCalled();
		requestUrl.mockResolvedValue(localReply('ok'));
		expect(await permit!.send(LOCAL, 'x')).toMatchObject({ ok: true });
	});

	it('"Run prompt" sends nothing when {{note}} came from a private note, and leaves no answer', async () => {
		const app = new App();
		app.secretStorage.setSecret('prompt-agent-studio-openai', 'k');
		const secret = await addNote(app, 'cliente', { private: true }, 'segredo');
		const prompt = await addNote(app, 'p', { type: 'prompt', llm_provider: 'openai', llm_model: 'm' }, 'Resuma {{note}}');
		const values: FilledValues = Object.assign(new Map([['note', 'segredo']]), { sources: [secret] });
		await runPrompt({
			app: asApp(app),
			vaultStorage: new VaultStorage(asApp(app)),
			settings: makeSettings(),
			file: prompt,
			openModal: () => Promise.resolve(undefined),
			openFillModal: () => Promise.resolve(values),
		});
		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances.at(-1)?.message).toContain('private note');
		expect(await app.vault.read(prompt)).not.toContain('pas:response');
	});

	it('neither does the playground of a private agent', async () => {
		const app = new App();
		app.secretStorage.setSecret('prompt-agent-studio-openai', 'k');
		const body = generateAgentBody().replace(/(## System Prompt\n)/, '$1\nSeja breve.\n');
		const file = await addNote(app, 'a', { type: 'agent', private: true, llm_provider: 'openai', llm_model: 'm' }, body);
		const result = await playgroundRun({
			app: asApp(app),
			vaultStorage: new VaultStorage(asApp(app)),
			settings: makeSettings(),
			file,
			input: 'oi',
			openModal: () => Promise.resolve(undefined),
		});
		expect(result).toMatchObject({ ok: false, reason: 'blocked' });
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('a skill made from a private prompt is private too', async () => {
		const app = new App();
		const file = await addNote(app, 'p', { type: 'prompt', tags: ['sigilo'] }, 'x');
		const deps = { app: asApp(app), vaultStorage: new VaultStorage(asApp(app)), file };
		const skill = await exportPromptAsSkill(deps, 'Agentes de IA/Studio', 'd', settings);
		expect(await isPrivateNote(asApp(app), makeSettings(), skill)).toBe(true);
	});
});

describe('prices and limits', () => {
	const LIST = {
		'gpt-x': { litellm_provider: 'openai', mode: 'chat', input_cost_per_token: 0.000002, output_cost_per_token: 0.00001 },
		'gemini/gem': { litellm_provider: 'gemini', mode: 'chat', input_cost_per_token: 1e-7, output_cost_per_token: 4e-7 },
		'groq/a/b': { litellm_provider: 'groq', mode: 'chat', input_cost_per_token: 1e-6, output_cost_per_token: 1e-6 },
		image: { litellm_provider: 'openai', mode: 'image_generation', input_cost_per_token: 1, output_cost_per_token: 1 },
		empty: { litellm_provider: 'openai', mode: 'chat', input_cost_per_token: 0, output_cost_per_token: 0 },
		bad: { litellm_provider: 'openai', mode: 'chat', input_cost_per_token: '1', output_cost_per_token: -1 },
		other: { litellm_provider: 'constructor', mode: 'chat', input_cost_per_token: 1, output_cost_per_token: 1 },
	};
	const priced = (over = {}) => makeSettings({ modelPrices: 'm: 1 / 1', ...over });

	it('keeps from the public list only what it can use, and typed prices win', async () => {
		expect(condensePrices(LIST)).toEqual({ 'openai:gpt-x': [2, 10], 'gemini:gem': [0.1, 0.4], 'groq:a/b': [1, 1] });
		const app = new App();
		requestUrl.mockResolvedValueOnce({ status: 200, text: JSON.stringify(LIST) });
		expect(await updatePriceList(asApp(app))).toBe(3);
		const { url, headers, body } = requestUrl.mock.calls[0]![0];
		expect([url.startsWith('https://raw.githubusercontent.com/'), headers, body]).toEqual([true, undefined, undefined]);

		const groq = { ...localProfile, id: 'mine', baseUrl: 'https://api.groq.com/openai/v1' };
		const priceOf = priceLookup(asApp(app), { modelPrices: 'gem: 9 / 9', providers: [groq, localProfile] });
		expect(priceOf({ provider: 'openai', model: 'gpt-x-2026-01-31' })).toEqual({ input: 2, output: 10 });
		expect(priceOf({ provider: 'google', model: 'gem' })).toEqual({ input: 9, output: 9 });
		expect(priceOf({ provider: 'mine', model: 'a/b' })).toEqual({ input: 1, output: 1 });
		expect(priceOf({ provider: 'ollama', model: 'llama' })).toEqual({ input: 0, output: 0 });
		expect(priceOf({ provider: 'anthropic', model: 'gpt-x' })).toBeUndefined();
	});

	it('a failed update keeps the previous list', async () => {
		const app = new App();
		requestUrl.mockResolvedValueOnce({ status: 200, text: JSON.stringify(LIST) });
		await updatePriceList(asApp(app));
		requestUrl.mockResolvedValueOnce({ status: 200, text: '{}' });
		await expect(updatePriceList(asApp(app))).rejects.toThrow();
		expect(priceLookup(asApp(app), {})({ provider: 'openai', model: 'gpt-x' })).toBeDefined();
	});

	it('adds up by day and by month', () => {
		const app = asApp(new App());
		addSpending(app, 1, new Date(2026, 10, 30));
		addSpending(app, 2, new Date(2026, 11, 1));
		addSpending(app, 3, new Date(2026, 11, 2));
		expect(spent(app, new Date(2026, 11, 2))).toEqual({ today: 3, month: 5 });
		expect(limitReached(app, {})).toBeUndefined();
	});

	it('stops at the limit, before the request', async () => {
		const app = new App();
		requestUrl.mockResolvedValue(openAiReply('ok', { input_tokens: 500_000, output_tokens: 500_000 }));
		const permit = await open(app, { settings: priced({ dailyLimitUsd: 1 }) });
		expect(await permit!.send(OPENAI, 'x')).toMatchObject({ ok: true });
		expect(spent(asApp(app)).today).toBe(1);
		expect(await permit!.send(OPENAI, 'x')).toMatchObject({ ok: false, reason: 'limit' });
		expect(requestUrl).toHaveBeenCalledTimes(1);
		await expect(open(app, { settings: priced({ monthlyLimitUsd: 0.5 }) })).rejects.toThrow('monthly limit');
		// A model on this computer costs nothing.
		expect(await open(app, { settings: priced({ dailyLimitUsd: 1 }), destinations: [LOCAL] })).toBeDefined();
	});

	it('calls in flight count, so parallel ones do not all pass', async () => {
		let answer: (value: unknown) => void = () => undefined;
		requestUrl.mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
		const permit = await open(new App(), { settings: priced({ dailyLimitUsd: 0.0005 }) });
		const first = permit!.send(OPENAI, 'x');
		expect(await permit!.send(OPENAI, 'x')).toMatchObject({ reason: 'limit' });
		answer(openAiReply('ok', { input_tokens: 1, output_tokens: 1 }));
		expect(await first).toMatchObject({ ok: true });
	});

	it('an answer without a token count is still counted', async () => {
		const app = new App();
		requestUrl.mockResolvedValue(openAiReply('resposta'));
		const permit = await open(app, { settings: priced() });
		await permit!.send(OPENAI, 'x');
		expect(spent(asApp(app)).today).toBeGreaterThan(0);
	});

	it('warns that a limit cannot be guaranteed without a price', async () => {
		const asked = answerWith('Cancel');
		expect(await open(new App(), { settings: makeSettings({ dailyLimitUsd: 1 }) })).toBeUndefined();
		expect(asked[0]).toContain('no price for m');
		expect(await open(new App(), { settings: makeSettings() })).toBeDefined();
	});
});

describe('tests', () => {
	const model = { provider: 'openai', model: 'm' };
	const plan: EvalPlan = {
		type: 'prompt',
		cases: [
			{
				name: 'segredo-do-caso',
				input: '',
				variables: new Map([['x', 'ana@x.com']]),
				criteria: [
					{ kind: 'contains', text: 'criterio-secreto', negated: false } as never,
					{ kind: 'judge', question: 'tom bom?' },
				],
			},
		],
		versions: [{ label: 'v1', text: 'Oi {{x}}' }],
		models: [model],
		repetitions: 2,
		judge: model,
	};

	it('the estimate covers answers, judge and repetitions, and is unknown without a price', () => {
		const once = estimateCost({ ...plan, repetitions: 1 }, () => ({ input: 1, output: 1 }))!;
		expect(once).toBeGreaterThan(0.0018);
		expect(estimateCost(plan, () => ({ input: 1, output: 1 }))).toBeCloseTo(once * 2);
		expect(estimateCost(plan, () => undefined)).toBeUndefined();
		expect(plannedTexts(plan)).toEqual(['Oi ana@x.com', 'tom bom?']);
	});

	it('a call stopped by the limit is not a failure of the model', async () => {
		let calls = 0;
		const [result] = await runEval(
			{ ...plan, cases: [{ ...plan.cases[0]!, criteria: [] }] },
			{
				call: () =>
					Promise.resolve(
						++calls === 1
							? { ok: true as const, text: 'a', truncated: false, usage: {} }
							: { ok: false as const, reason: 'limit' as const, error: 'x' }
					),
				isStopped: () => false,
				onProgress: () => undefined,
			}
		);
		expect(result?.attempts).toHaveLength(1);
	});

	it('"numbers only" leaves every text out of the report', async () => {
		const [result] = await runEval(plan, {
			call: (_choice, _prompt, system) =>
				Promise.resolve({ ok: true, text: system ? 'PASS motivo-secreto' : 'resposta-secreta', truncated: false, usage: {} }),
			isStopped: () => false,
			onProgress: () => undefined,
		});
		expect(reportBody(result!, [])).toContain('resposta-secreta');
		const numbers = reportBody(result!, [], { metricsOnly: true });
		expect(numbers).not.toMatch(/secret|segredo|tom bom/);
		expect(numbers).toContain('## Case 1 (2)');
	});
});
