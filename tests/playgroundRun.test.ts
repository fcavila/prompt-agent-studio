import type { App as ObsidianApp, TFile } from 'obsidian';
import { playgroundRun } from '../src/playground/playgroundRun';
import { PlaygroundWidget } from '../src/playground/PlaygroundWidget';
import type { PlaygroundWidgetDeps } from '../src/playground/PlaygroundWidget';
import { VaultStorage } from '../src/storage/vaultStorage';
import { closeAnchor, generateAgentBody, openAnchor, replaceSectionContent } from '../src/agents/agentAnchors';
import { PLAYGROUND_FENCE_CLOSE, PLAYGROUND_FENCE_OPEN } from '../src/playground/playgroundFence';
import { obfuscate } from '../src/settings/secretStore';
import type { PluginSettings, ProviderId } from '../src/settings/settingsSchema';
import { App, Component, ElementStub, MarkdownRenderer, Notice, requestUrl } from './__mocks__/obsidian';
import type { RequestUrlResponseStub } from './__mocks__/obsidian';

/**
 * 07-01-PLAN.md Task 3 — covers every `<behavior>` bullet: the tracer's
 * happy path, the D-15/D-16 refusal guards, D-11 concurrency (both halves —
 * the second call refused AND the first releasing its key on completion),
 * the three requestUrl error branches, and the widget's own render/discard
 * behavior (D-07/D-09/D-12/D-18, UI-SPEC #7/#10).
 */

const RAW_KEY = 'sk-test-secret-key';

function makeApp(): { app: App; storage: VaultStorage } {
	const app = new App();
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

function makeSettingsWithKey(provider: ProviderId = 'openai', rawKey = RAW_KEY): PluginSettings {
	return {
		providerKeys: { [provider]: obfuscate(rawKey) },
		categoryMigrationComplete: false,
		claudeCodeSyncFolder: '',
		claudeCodeSyncMarks: {},
	};
}

function makeSettingsNoKey(): PluginSettings {
	return { providerKeys: {}, categoryMigrationComplete: false, claudeCodeSyncFolder: '', claudeCodeSyncMarks: {} };
}

/** Builds a raw agent note: frontmatter block + the D-06/D-07 anchored skeleton body, optionally with a System Prompt filled in / provider+model pre-set / a broken anchor contract / the playground section stripped or its fence malformed (07-06). */
function makeAgentRaw(
	opts: {
		type?: string;
		systemPrompt?: string;
		provider?: ProviderId;
		model?: string;
		brokenAnchors?: boolean;
		noPlaygroundSection?: boolean;
		brokenFence?: 'unclosed' | 'duplicate';
	} = {}
): string {
	const fmLines = ['---', `type: ${opts.type ?? 'agent'}`, 'platform: claude-code', 'descricao: test agent'];
	if (opts.provider) fmLines.push(`llm_provider: ${opts.provider}`);
	if (opts.model) fmLines.push(`llm_model: ${opts.model}`);
	fmLines.push('---');
	const fmBlock = fmLines.join('\n') + '\n';

	let body = generateAgentBody();
	if (opts.systemPrompt !== undefined) {
		body = replaceSectionContent(body, 'system-prompt', `## System Prompt\n\n${opts.systemPrompt}`);
	}
	if (opts.brokenAnchors) {
		body = body.replace('<!-- /pas:changelog -->\n', '');
	}
	if (opts.noPlaygroundSection) {
		const lines = body.split('\n');
		const openIdx = lines.indexOf(openAnchor('playground'));
		const closeIdx = lines.indexOf(closeAnchor('playground'));
		body = [...lines.slice(0, openIdx), ...lines.slice(closeIdx + 1)].join('\n');
	}
	if (opts.brokenFence === 'unclosed') {
		const lines = body.split('\n');
		const closeFenceIdx = lines.lastIndexOf(PLAYGROUND_FENCE_CLOSE);
		lines.splice(closeFenceIdx, 1);
		body = lines.join('\n');
	}
	if (opts.brokenFence === 'duplicate') {
		const lines = body.split('\n');
		const openFenceIdx = lines.indexOf(PLAYGROUND_FENCE_OPEN);
		lines.splice(openFenceIdx, 0, PLAYGROUND_FENCE_OPEN);
		body = lines.join('\n');
	}
	return fmBlock + body;
}

/** The empty-fence substring `generateAgentBody()`'s playground section is born with (D-02) — the exact target `replaceFenceContent()` rewrites. */
const EMPTY_FENCE = `${PLAYGROUND_FENCE_OPEN}\n\n${PLAYGROUND_FENCE_CLOSE}`;
function filledFence(input: string): string {
	return `${PLAYGROUND_FENCE_OPEN}\n${input}\n${PLAYGROUND_FENCE_CLOSE}`;
}

function rejectingOpenModal(): Promise<{ provider: ProviderId; model: string }> {
	return Promise.reject(new Error('openModal should not be called — frontmatter already carries a choice'));
}

/** Flushes a handful of microtask ticks — enough for the read -> parse -> D-08 write-back -> requestUrl chain to settle. */
async function flushMicrotasks(): Promise<void> {
	for (let i = 0; i < 20; i++) {
		await Promise.resolve();
	}
}

describe('playgroundRun', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
	});

	it('happy path: System Prompt + input + configured key + frontmatter provider/model returns ok:true with the reply text, and the system prompt reaches buildRequest', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/happy-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é um assistente útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello from the agent.' }] }] },
		});

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'a test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toEqual({ ok: true, text: 'Hello from the agent.' });
		expect(requestUrl).toHaveBeenCalledTimes(1);
		const requestParam = requestUrl.mock.calls[0]?.[0] as { body: string };
		expect(JSON.parse(requestParam.body)).toMatchObject({
			instructions: 'Você é um assistente útil.',
			input: 'a test input',
		});
	});

	it('D-15: empty System Prompt refuses with Notice before spending a call — requestUrl is never invoked', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/no-system-prompt-agent.md',
			makeAgentRaw({ provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'a test input',
			openModal: rejectingOpenModal,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.reason).toBe('no-system-prompt');
		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances.some((n) => n.message.includes('no System Prompt yet'))).toBe(true);
	});

	it('D-15 symmetric guard: whitespace-only System Prompt is treated the same as empty', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/blank-system-prompt-agent.md',
			makeAgentRaw({ systemPrompt: '   \n  ', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'a test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toMatchObject({ ok: false, reason: 'no-system-prompt' });
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('empty test input refuses with Notice before spending a call — requestUrl is never invoked', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/empty-input-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: '   ',
			openModal: rejectingOpenModal,
		});

		expect(result).toMatchObject({ ok: false, reason: 'empty-input' });
		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances.some((n) => n.message.includes('enter a test input'))).toBe(true);
	});

	it('a note without type: agent (warm cache) refuses with reason not-agent and no call', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create('Agentes de IA/Studio/some-prompt.md', '---\ntype: prompt\n---\nSome body.\n');
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toMatchObject({ ok: false, reason: 'not-agent' });
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('a note with type: agent resolved via a cold metadataCache (cache-miss fallback) still proceeds correctly', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/cold-cache-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		// Deliberately no setFileCache() call — cold cache, exercises the
		// getFrontMatterInfo/parseYaml fallback path (never processFrontMatter).

		requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK.' }] }] } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toEqual({ ok: true, text: 'OK.' });
	});

	it('a broken anchor contract refuses with reason anchors-broken, naming the offending marker', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/broken-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra', brokenAnchors: true })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.reason).toBe('anchors-broken');
			expect(result.message).toContain('pas:changelog');
		}
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('D-14: missing llm_provider/llm_model opens the injected modal once, writes the choice to frontmatter, and the run proceeds', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/no-provider-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Chosen.' }] }] } });

		let openModalCalls = 0;
		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: async () => {
				openModalCalls += 1;
				return { provider: 'openai', model: 'gpt-5.6-terra' };
			},
		});

		expect(openModalCalls).toBe(1);
		expect(result).toEqual({ ok: true, text: 'Chosen.' });

		const raw = await app.vault.read(file);
		expect(raw).toContain('llm_provider: openai');
		expect(raw).toContain('llm_model: gpt-5.6-terra');
	});

	it('WR-02 fix (07-REVIEW.md): a rejected openModal() returns reason no-provider with its own Notice, instead of an unhandled rejection', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/wr02-modal-rejects.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: async () => {
				throw new Error('modal dismissed');
			},
		});

		expect(result).toMatchObject({ ok: false, reason: 'no-provider' });
		if (!result.ok) {
			expect(result.message).toContain('modal dismissed');
		}
		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances.some((n) => n.message.includes('could not resolve a provider/model'))).toBe(true);
	});

	it('WR-02 fix (07-REVIEW.md): a rejected updateFrontMatter() after the modal resolves also returns reason no-provider, never throwing out of playgroundRun()', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/wr02-update-frontmatter-rejects.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		jest.spyOn(storage, 'updateFrontMatter').mockRejectedValueOnce(new Error('disk full'));

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: async () => ({ provider: 'openai', model: 'gpt-5.6-terra' }),
		});

		expect(result).toMatchObject({ ok: false, reason: 'no-provider' });
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('D-19: no configured key refuses with a "message + action" Notice and no call, key never echoed', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsNoKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/no-key-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toEqual({
			ok: false,
			reason: 'no-key',
			message: 'No OpenAI key configured. Add one in Settings > Prompt and Agent Studio.',
		});
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('D-11 concurrency: a second playgroundRun() for the same file path while one is in flight returns busy with no second call, and the first releases its key even when it errors', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/concurrent-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		let resolveFirst: (value: RequestUrlResponseStub | PromiseLike<RequestUrlResponseStub>) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise<RequestUrlResponseStub>((resolve) => {
					resolveFirst = resolve;
				})
		);

		const firstPromise = playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'first input',
			openModal: rejectingOpenModal,
		});

		// Let the first call reach its in-flight requestUrl call before firing the second.
		await flushMicrotasks();

		const secondResult = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'second input',
			openModal: rejectingOpenModal,
		});
		expect(secondResult).toMatchObject({ ok: false, reason: 'busy' });
		expect(requestUrl).toHaveBeenCalledTimes(1); // only the first call ever reached requestUrl

		// First call now errors out (a rejected transport) — its `finally` must still release the key.
		resolveFirst(Promise.reject(new Error(`transport failure with ${RAW_KEY} embedded`)));
		const firstResult = await firstPromise;
		expect(firstResult).toMatchObject({ ok: false, reason: 'request-failed' });
		if (!firstResult.ok) {
			expect(firstResult.message).not.toContain(RAW_KEY);
		}

		// The key is released — a third call for the same path now proceeds instead of returning busy.
		requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Third try.' }] }] } });
		const thirdResult = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'third input',
			openModal: rejectingOpenModal,
		});
		expect(thirdResult).toEqual({ ok: true, text: 'Third try.' });
	});

	it('a rejected requestUrl call returns request-failed with the key redacted from the message', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/reject-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		requestUrl.mockRejectedValueOnce(new Error(`network down, key was ${RAW_KEY}`));

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.reason).toBe('request-failed');
			expect(result.message).not.toContain(RAW_KEY);
			expect(result.message).toContain('[REDACTED]');
		}
	});

	it('a non-2xx response returns http-error naming the status', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/http-error-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		requestUrl.mockResolvedValueOnce({ status: 500, json: {} });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toMatchObject({ ok: false, reason: 'http-error', message: 'Test failed (HTTP 500).' });
	});

	it('WR-02 fix (07-REVIEW.md, re-review): a non-2xx response with a recognizable error body surfaces its message, redacted through errorMessage()', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/http-error-body-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		// Shape mirrors Google's `{ error: { message } }` non-2xx body — the
		// exact case confirmed in UAT (a 404 whose body explains the cause
		// in a sentence, versus the bare "HTTP 404" the user saw before this
		// fix). The RAW_KEY appears inside the body text on purpose, to
		// prove D-19 redaction still applies to this new path.
		requestUrl.mockResolvedValueOnce({
			status: 404,
			json: { error: { message: `models/x is not found, key ${RAW_KEY} lacks access` } },
		});

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.reason).toBe('http-error');
			expect(result.message).toContain('HTTP 404');
			expect(result.message).toContain('models/x is not found');
			expect(result.message).not.toContain(RAW_KEY);
			expect(result.message).toContain('[REDACTED]');
		}
	});

	it('WR-02 fix (07-REVIEW.md, re-review): a non-2xx response whose body has no recognizable shape falls back to the bare status code, unchanged from before the fix', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/http-error-unshaped-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		requestUrl.mockResolvedValueOnce({ status: 503, json: { unrelated: 'field' } });

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toMatchObject({ ok: false, reason: 'http-error', message: 'Test failed (HTTP 503).' });
	});

	describe('07-07-PLAN.md Task 2 — input-fence conflict guard, pure provider/model read, percent-encoded key redaction', () => {
		it('an input containing a line that collides with the fence delimiter refuses with reason input-fence-conflict, before any write and before any call', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/fence-conflict-agent.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const editContentSpy = jest.spyOn(storage, 'editContent');

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'here is a snippet:\n```\ncode here\n```',
				openModal: rejectingOpenModal,
			});

			expect(result).toMatchObject({ ok: false, reason: 'input-fence-conflict' });
			expect(editContentSpy).not.toHaveBeenCalled();
			expect(requestUrl).not.toHaveBeenCalled();
		});

		it('the input-fence-conflict Notice text begins with the project prefix', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/fence-conflict-notice.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: '```',
				openModal: rejectingOpenModal,
			});

			expect(Notice.instances).toHaveLength(1);
			expect(Notice.instances[0]?.message.startsWith('Prompt and Agent Studio: ')).toBe(true);
		});

		it('an ordinary (non-colliding) input still writes once and calls the provider once, exactly like before this plan', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/ordinary-input-agent.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }] } });
			const editContentSpy = jest.spyOn(storage, 'editContent');

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'an ordinary test input, no fences here',
				openModal: rejectingOpenModal,
			});

			expect(result).toEqual({ ok: true, text: 'ok' });
			expect(editContentSpy).toHaveBeenCalledTimes(1);
			expect(requestUrl).toHaveBeenCalledTimes(1);
		});

		it('WR-02: with llm_provider/llm_model already valid in frontmatter, updateFrontMatter is never called and editContent is called exactly once', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/pure-read-agent.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }] } });
			const updateFrontMatterSpy = jest.spyOn(storage, 'updateFrontMatter');
			const editContentSpy = jest.spyOn(storage, 'editContent');

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result).toEqual({ ok: true, text: 'ok' });
			expect(updateFrontMatterSpy).not.toHaveBeenCalled();
			expect(editContentSpy).toHaveBeenCalledTimes(1);
		});

		it('WR-02: without llm_provider/llm_model in frontmatter, updateFrontMatter is called exactly once to persist the modal choice', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/pure-read-no-provider-agent.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }] } });
			const updateFrontMatterSpy = jest.spyOn(storage, 'updateFrontMatter');

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: async () => ({ provider: 'openai', model: 'gpt-5.6-terra' }),
			});

			expect(result).toEqual({ ok: true, text: 'ok' });
			expect(updateFrontMatterSpy).toHaveBeenCalledTimes(1);
		});

		it('WR-03: a transport error whose message embeds the percent-encoded form of the key redacts both forms', async () => {
			const { app, storage } = makeApp();
			const rawKey = 'sk-a b'; // contains a space, so encodeURIComponent() differs from the raw form
			const encodedKey = encodeURIComponent(rawKey);
			const settings = makeSettingsWithKey('google', rawKey);
			const file = await app.vault.create(
				'Agentes de IA/Studio/percent-encoded-key-agent.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'google', model: 'gemini-3.0-flash' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockRejectedValueOnce(
				new Error(`request to https://generativelanguage.googleapis.com/...?key=${encodedKey} failed`)
			);

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.message).not.toContain(rawKey);
				expect(result.message).not.toContain(encodedKey);
				expect(result.message).toContain('[REDACTED]');
			}
			expect(Notice.instances.some((n) => n.message.includes(rawKey) || n.message.includes(encodedKey))).toBe(
				false
			);
		});
	});

	it('a response the adapter cannot parse returns parse-failed', async () => {
		const { app, storage } = makeApp();
		const settings = makeSettingsWithKey();
		const file = await app.vault.create(
			'Agentes de IA/Studio/parse-fail-agent.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		requestUrl.mockResolvedValueOnce({ status: 200, json: {} }); // no `output` -> parseResponse throws

		const result = await playgroundRun({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file: file as TFile,
			input: 'test input',
			openModal: rejectingOpenModal,
		});

		expect(result).toMatchObject({ ok: false, reason: 'parse-failed' });
	});

	describe('D-08 write-back (07-06-PLAN.md Task 2)', () => {
		it('happy path: writes the trimmed input into the fence, leaving the rest of the note byte-identical', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const before = makeAgentRaw({
				systemPrompt: 'Você é útil.',
				provider: 'openai',
				model: 'gpt-5.6-terra',
			});
			const file = await app.vault.create('Agentes de IA/Studio/writeback-happy.md', before);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'reply text' }] }] } });

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'hello test',
				openModal: rejectingOpenModal,
			});

			expect(result.ok).toBe(true);
			const after = await app.vault.read(file);
			expect(after).toBe(before.replace(EMPTY_FENCE, filledFence('hello test')));
		});

		it('the write happens exactly once, before the provider call, and is not repeated when the response arrives', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/writeback-once.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'reply text' }] }] } });
			const editContentSpy = jest.spyOn(storage, 'editContent');

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'once only',
				openModal: rejectingOpenModal,
			});

			expect(result.ok).toBe(true);
			expect(editContentSpy).toHaveBeenCalledTimes(1);
		});

		it('the write happens even when the provider call itself fails afterward — the input is user content, independent of test success', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const before = makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' });
			const file = await app.vault.create('Agentes de IA/Studio/writeback-provider-fails.md', before);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockRejectedValueOnce(new Error('network down'));
			const editContentSpy = jest.spyOn(storage, 'editContent');

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'still saved',
				openModal: rejectingOpenModal,
			});

			expect(result).toMatchObject({ ok: false, reason: 'request-failed' });
			expect(editContentSpy).toHaveBeenCalledTimes(1);
			const after = await app.vault.read(file);
			expect(after).toBe(before.replace(EMPTY_FENCE, filledFence('still saved')));
		});

		it('a note without a playground section refuses with reason no-playground-section, a Notice pointing at Adopt Agent Note Structure, no write, and no call', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const before = makeAgentRaw({
				systemPrompt: 'Você é útil.',
				provider: 'openai',
				model: 'gpt-5.6-terra',
				noPlaygroundSection: true,
			});
			const file = await app.vault.create('Agentes de IA/Studio/writeback-no-section.md', before);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result).toMatchObject({ ok: false, reason: 'no-playground-section' });
			expect(requestUrl).not.toHaveBeenCalled();
			expect(Notice.instances.some((n) => n.message.includes('Adopt agent note structure'))).toBe(true);
			const after = await app.vault.read(file);
			expect(after).toBe(before);
		});

		it('a playground section with an unclosed fence refuses with reason fence-malformed, naming the problem, with no write and no call', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const before = makeAgentRaw({
				systemPrompt: 'Você é útil.',
				provider: 'openai',
				model: 'gpt-5.6-terra',
				brokenFence: 'unclosed',
			});
			const file = await app.vault.create('Agentes de IA/Studio/writeback-unclosed-fence.md', before);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.reason).toBe('fence-malformed');
				expect(result.message).toContain('unclosed');
			}
			expect(requestUrl).not.toHaveBeenCalled();
			const after = await app.vault.read(file);
			expect(after).toBe(before);
		});

		it('a playground section with a duplicated fence refuses with reason fence-malformed, naming the problem, with no write and no call', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const before = makeAgentRaw({
				systemPrompt: 'Você é útil.',
				provider: 'openai',
				model: 'gpt-5.6-terra',
				brokenFence: 'duplicate',
			});
			const file = await app.vault.create('Agentes de IA/Studio/writeback-duplicate-fence.md', before);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.reason).toBe('fence-malformed');
				expect(result.message).toContain('duplicate');
			}
			expect(requestUrl).not.toHaveBeenCalled();
			const after = await app.vault.read(file);
			expect(after).toBe(before);
		});

		it('a write failure (e.g. a rejected Vault.process) refuses with reason write-failed and a Notice, with no call to the provider', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/writeback-write-failed.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			jest.spyOn(storage, 'editContent').mockRejectedValueOnce(new Error('disk full'));

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result).toMatchObject({ ok: false, reason: 'write-failed' });
			expect(requestUrl).not.toHaveBeenCalled();
			expect(Notice.instances.some((n) => n.message.includes('could not save your test input'))).toBe(true);
		});

		it('running twice with the same input leaves the note no different than after the first run', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/writeback-idempotent.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValue({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'reply' }] }] } });

			await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'same input',
				openModal: rejectingOpenModal,
			});
			const afterFirst = await app.vault.read(file);

			await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'same input',
				openModal: rejectingOpenModal,
			});
			const afterSecond = await app.vault.read(file);

			expect(afterSecond).toBe(afterFirst);
		});

		it('D-05 preserved alongside D-08: the response text is never written to the note at any point', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const file = await app.vault.create(
				'Agentes de IA/Studio/writeback-response-ephemeral.md',
				makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
			);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const replyText = 'this exact reply text must never touch disk';
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: replyText }] }] } });

			const result = await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			expect(result).toEqual({ ok: true, text: replyText });
			const after = await app.vault.read(file);
			expect(after).not.toContain(replyText);
		});

		it('the frontmatter block is character-for-character identical before and after the write', async () => {
			const { app, storage } = makeApp();
			const settings = makeSettingsWithKey();
			const before = makeAgentRaw({
				systemPrompt: 'Você é útil.',
				provider: 'openai',
				model: 'gpt-5.6-terra',
			});
			const frontmatterBlock = before.slice(0, before.indexOf('\n---\n') + '\n---\n'.length);
			const file = await app.vault.create('Agentes de IA/Studio/writeback-frontmatter-identical.md', before);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'reply' }] }] } });

			await playgroundRun({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file: file as TFile,
				input: 'test input',
				openModal: rejectingOpenModal,
			});

			const after = await app.vault.read(file);
			expect(after.slice(0, frontmatterBlock.length)).toBe(frontmatterBlock);
		});
	});
});

describe('PlaygroundWidget', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
		MarkdownRenderer.reset();
	});

	function buildWidget(deps: Partial<PlaygroundWidgetDeps> & Pick<PlaygroundWidgetDeps, 'app' | 'vaultStorage' | 'settings' | 'file'>): {
		widget: PlaygroundWidget;
		containerEl: ElementStub;
		textarea: ElementStub;
		button: ElementStub;
		responseEl: ElementStub;
	} {
		const containerEl = new ElementStub('div');
		const widget = new PlaygroundWidget(containerEl as unknown as HTMLElement, {
			sourcePath: deps.file.path,
			source: '',
			openModal: rejectingOpenModal,
			...deps,
		});
		widget.render();

		const textarea = containerEl.children[0] as unknown as ElementStub;
		const actions = containerEl.children[1] as unknown as ElementStub;
		const button = actions.children[0] as unknown as ElementStub;
		const responseEl = containerEl.children[2] as unknown as ElementStub;
		return { widget, containerEl, textarea, button, responseEl };
	}

	it('UI-SPEC #8: an empty textarea shows the placeholder text', () => {
		const { app, storage } = makeApp();
		const { textarea } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: {} as TFile,
		});
		expect(textarea.placeholder).toBe('Enter a test input for this agent…');
	});

	it('UI-SPEC #11: pre-filled source text populates the textarea value and it stays enabled', () => {
		const { app, storage } = makeApp();
		const { textarea } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: {} as TFile,
			source: 'previous test input',
		});
		expect(textarea.value).toBe('previous test input');
		expect(textarea.disabled).toBe(false);
	});

	it('UI-SPEC #10: clicking Run with an empty textarea is refused with a Notice, and never enters the running state (input stays enabled, no requestUrl call)', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create(
			'Agentes de IA/Studio/widget-empty-input.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: file as TFile,
		});

		textarea.value = '   ';
		button.dispatch('click');
		await flushMicrotasks();

		expect(requestUrl).not.toHaveBeenCalled();
		expect(textarea.disabled).toBe(false);
		expect(responseEl.text).toBe('Response will appear here.');
		expect(Notice.instances.some((n) => n.message.includes('enter a test input'))).toBe(true);
	});

	it('D-07/UI-SPEC #27: a successful run renders the reply as markdown via MarkdownRenderer.render(), replacing the response area', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create(
			'Agentes de IA/Studio/widget-success.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: '**bold reply**' }] }] },
		});

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: file as TFile,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(MarkdownRenderer.render).toHaveBeenCalledWith(
			app,
			'**bold reply**',
			responseEl,
			file.path,
			expect.anything()
		);
	});

	it('D-18/D-19: a failed run writes the message + action text into the response area via setText (never innerHTML)', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create(
			'Agentes de IA/Studio/widget-error.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsNoKey(),
			file: file as TFile,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(responseEl.text).toBe('No OpenAI key configured. Add one in Settings > Prompt and Agent Studio.');
	});

	it('D-09/D-12: a widget destroyed mid-flight discards the late response — no render, response area untouched', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create(
			'Agentes de IA/Studio/widget-discard.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		let resolveRequest: (value: RequestUrlResponseStub | PromiseLike<RequestUrlResponseStub>) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise<RequestUrlResponseStub>((resolve) => {
					resolveRequest = resolve;
				})
		);

		const { widget, textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: file as TFile,
		});

		const parent = new Component();
		parent.addChild(widget);

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();
		expect(responseEl.text).toBe('Running...');

		// Note closes / tab switches / plugin unloads mid-flight (D-12).
		parent.unload();

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Too late.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).not.toHaveBeenCalled();
		expect(responseEl.text).toBe('Running...');
	});

	it('UI-SPEC #7: the same note opened in two panes gets two independent widgets, and a second Run from either pane is refused while the first is in flight (inFlight keyed by file path)', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create(
			'Agentes de IA/Studio/two-panes.md',
			makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
		);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		let resolveRequest: (value: RequestUrlResponseStub | PromiseLike<RequestUrlResponseStub>) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise<RequestUrlResponseStub>((resolve) => {
					resolveRequest = resolve;
				})
		);

		const paneA = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: file as TFile,
		});
		const paneB = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: file as TFile,
		});

		expect(paneA.widget).not.toBe(paneB.widget);
		expect(paneA.containerEl).not.toBe(paneB.containerEl);

		paneA.textarea.value = 'from pane A';
		paneA.button.dispatch('click');
		await flushMicrotasks();

		paneB.textarea.value = 'from pane B';
		paneB.button.dispatch('click');
		await flushMicrotasks();

		expect(requestUrl).toHaveBeenCalledTimes(1); // pane B's Run was refused, never reached requestUrl
		expect(paneB.responseEl.text).toBe('A test is already running for this agent — wait for it to finish or discard it first.');

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Pane A reply.' }] }] } });
		await flushMicrotasks();
	});
});
