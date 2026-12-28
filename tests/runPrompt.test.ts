import type { App as ObsidianApp, TFile } from 'obsidian';
import { runPrompt } from '../src/commands/runPrompt';
import { VaultStorage } from '../src/storage/vaultStorage';
import { buildPromptFrontmatter } from '../src/storage/frontmatterSchema';
import { obfuscate } from '../src/settings/secretStore';
import { DEFAULT_SETTINGS } from '../src/settings/settingsSchema';
import type { ProviderId } from '../src/providers/profiles';
import type { PluginSettings } from '../src/settings/settingsSchema';
import type { OpenFillModal } from '../src/prompts/variables';
import { App, Notice, requestUrl, splitFrontmatter } from './__mocks__/obsidian';

const FAKE_TIMESTAMP = '2026-07-24 10:32';
const RAW_KEY = 'sk-test-secret-key';
const ANTHROPIC_RAW_KEY = 'sk-ant-test-secret-key';
const GOOGLE_RAW_KEY = 'goog-test-secret-key';

// `window.moment` is bundled globally by Obsidian at runtime (Pitfall 4);
// stub it here since Jest's node test environment has no `window`. Format
// is time-inclusive to match runPrompt.ts's 'YYYY-MM-DD HH:mm' call.
beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => FAKE_TIMESTAMP }),
	};
});

function makeApp(): { app: App; storage: VaultStorage } {
	const app = new App();
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

function makeSettingsWithKey(): PluginSettings {
	return {
		providerKeys: { openai: obfuscate(RAW_KEY) },
		categoryMigrationComplete: false,
		claudeCodeSyncFolder: '',
		claudeCodeSyncMarks: {},
	};
}

function rejectingOpenModal(): Promise<{ provider: 'openai'; model: string }> {
	return Promise.reject(new Error('openModal should not be called — frontmatter already carries a choice'));
}

/**
 * Plan 05-02: pass-through `openFillModal` for every pre-existing suite
 * unrelated to the new "variable fill" behavior — resolves an empty `Map`
 * so `substituteVariables()` is a no-op on these suites' `{{`-free prompt
 * bodies, keeping every existing assertion valid unmodified.
 */
function passthroughOpenFillModal(): Promise<Map<string, string>> {
	return Promise.resolve(new Map<string, string>());
}

async function seedPromptNote(app: App, storage: VaultStorage, body: string): Promise<TFile> {
	const file = (await storage.createNote('Agentes de IA/Studio', 'run-note', body, () => ({
		...buildPromptFrontmatter(),
		llm_provider: 'openai',
		llm_model: 'gpt-5.6-terra',
	})));
	app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });
	return file;
}

/** Cross-provider variant of `seedPromptNote` — Task 2 (03-02) uses this to drive the same orchestrator through Anthropic/Google. */
async function seedPromptNoteFor(
	app: App,
	storage: VaultStorage,
	body: string,
	provider: ProviderId,
	model: string
): Promise<TFile> {
	const file = (await storage.createNote('Agentes de IA/Studio', `run-note-${provider}`, body, () => ({
		...buildPromptFrontmatter(),
		llm_provider: provider,
		llm_model: model,
	})));
	app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });
	return file;
}

function makeSettingsWithProviderKey(provider: ProviderId, rawKey: string): PluginSettings {
	return {
		providerKeys: { [provider]: obfuscate(rawKey) },
		categoryMigrationComplete: false,
		claudeCodeSyncFolder: '',
		claudeCodeSyncMarks: {},
	};
}

describe('runPrompt', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
	});

	it('happy path: a 200 response appends a single ## Response heading and a stacked ### OpenAI / model — timestamp subsection with the reply text', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const settings = makeSettingsWithKey();

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello from OpenAI.' }] }] },
		});

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);

		expect((body.match(/## Response/g) ?? []).length).toBe(1);
		expect(body).toContain(`### OpenAI / gpt-5.6-terra — ${FAKE_TIMESTAMP}`);
		expect(body).toContain('Hello from OpenAI.');

		expect(requestUrl).toHaveBeenCalledTimes(1);
		const requestParam = requestUrl.mock.calls[0]?.[0] as {
			headers?: Record<string, string>;
		};
		expect(requestParam.headers?.Authorization).toBe(`Bearer ${RAW_KEY}`);

		expect(body).not.toContain(RAW_KEY);
		expect(Notice.instances.every((n) => !n.message.includes(RAW_KEY))).toBe(true);
	});

	it('re-run stacks a second subsection without deleting the first (D-06)', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const settings = makeSettingsWithKey();

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'First reply.' }] }] },
		});
		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Second reply.' }] }] },
		});
		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);

		expect((body.match(/## Response/g) ?? []).length).toBe(1);
		expect(body).toContain('First reply.');
		expect(body).toContain('Second reply.');
		expect(requestUrl).toHaveBeenCalledTimes(2);
	});

	it('D-02: refuses to run on a note that is not type: prompt, with no requestUrl call', async () => {
		const { app, storage } = makeApp();
		const file = (await storage.createNote('Agentes de IA/Studio', 'agent-note', 'body', () => ({
			type: 'agent',
		})));
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		const settings = makeSettingsWithKey();

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances.length).toBe(1);
		expect(Notice.instances[0]?.message).toMatch(/type: prompt/i);
	});

	it('D-11: with no configured OpenAI key, fires a Notice mentioning Settings, writes a persistent inline error, and makes no requestUrl call', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const settings: PluginSettings = {
			providerKeys: {},
			categoryMigrationComplete: false,
			claudeCodeSyncFolder: '',
			claudeCodeSyncMarks: {},
		};

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(requestUrl).not.toHaveBeenCalled();
		expect(Notice.instances.some((n) => n.message.includes('Settings'))).toBe(true);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain('## Response');
		expect(body.toLowerCase()).toContain('no openai api key');
		expect(body).not.toContain(RAW_KEY);
	});

	it('D-10: a non-2xx response fires a Notice and leaves a persistent inline error, without ever writing the raw key into the note', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const settings = makeSettingsWithKey();

		requestUrl.mockResolvedValueOnce({ status: 401, json: { error: { message: 'invalid key' } } });

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(Notice.instances.length).toBeGreaterThan(0);
		expect(Notice.instances.every((n) => !n.message.includes(RAW_KEY))).toBe(true);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain('## Response');
		expect(body).toMatch(/failed/i);
		expect(body).not.toContain(RAW_KEY);
	});

	it('network-level failure (requestUrl rejects, e.g. non-JSON error body per Pitfall 4) is treated the same as D-10, never crashing', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const settings = makeSettingsWithKey();

		requestUrl.mockRejectedValueOnce(new Error('Unexpected token < in JSON'));

		await expect(
			runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
			})
		).resolves.not.toThrow();

		expect(Notice.instances.length).toBeGreaterThan(0);
		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toMatch(/failed/i);
		expect(body).not.toContain(RAW_KEY);
	});

	it('concurrency backstop: a second run triggered while one is already in flight for the same note is rejected with a clear Notice', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const settings = makeSettingsWithKey();

		let resolveRequest: (value: { status: number; json: unknown }) => void = () => {
			/* replaced below */
		};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const firstRun = runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		// Let the first run's promise chain (processFrontMatter -> vault.read ->
		// editContent -> requestUrl) fully drain the microtask queue before
		// firing the second — a macrotask flush is more reliable here than a
		// fixed number of `await Promise.resolve()` ticks.
		await new Promise((resolve) => setImmediate(resolve));

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(true);
		expect(requestUrl).toHaveBeenCalledTimes(1);

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] } });
		await firstRun;
	});

	it('renaming the note mid-run does not leak the inFlight guard — a later run on the original path proceeds (WR-03, 04-REVIEW.md)', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNote(app, storage, 'Summarize this note.');
		const originalPath = file.path;
		const settings = makeSettingsWithKey();

		let resolveRequest: (value: { status: number; json: unknown }) => void = () => {
			/* replaced below */
		};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const firstRun = runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});
		await new Promise((resolve) => setImmediate(resolve));

		// Obsidian mutates TFile.path in place on rename — simulate that while
		// the request is still in flight. Pre-fix, the finally block would then
		// delete the NEW path (a no-op) and leave the ORIGINAL path stuck in
		// inFlight forever, rejecting every later run on it.
		file.path = 'Agentes de IA/Studio/renamed-mid-run.md';

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] } });
		await firstRun;

		// Restore the path and run again — the guard must NOT still hold the
		// original path.
		file.path = originalPath;
		Notice.instances.length = 0;
		requestUrl.mockResolvedValueOnce({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Again.' }] }] } });

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(false);
		expect(requestUrl).toHaveBeenCalledTimes(2);
	});

	it('unrecognized frontmatter type never crashes even when DEFAULT_SETTINGS has no keys configured', async () => {
		const { app, storage } = makeApp();
		const file = (await storage.createNote('Agentes de IA/Studio', 'blank-note', 'body', () => ({})));
		app.metadataCache.setFileCache(file.path, { frontmatter: {} });

		await expect(
			runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings: structuredClone(DEFAULT_SETTINGS),
				file,
				openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
			})
		).resolves.not.toThrow();

		expect(requestUrl).not.toHaveBeenCalled();
	});

	// --- Plan 03-02: cross-provider dispatch + failure-hardening + concurrency (success criteria 3 & 4) ---

	it('anthropic dispatch: happy path renders reply under ## Response with x-api-key auth and a max_tokens body field (success criterion 3)', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNoteFor(app, storage, 'Summarize this note.', 'anthropic', 'claude-sonnet-5');
		const settings = makeSettingsWithProviderKey('anthropic', ANTHROPIC_RAW_KEY);

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { content: [{ type: 'text', text: 'Hello from Anthropic.' }] },
		});

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);

		expect((body.match(/## Response/g) ?? []).length).toBe(1);
		expect(body).toContain(`### Anthropic / claude-sonnet-5 — ${FAKE_TIMESTAMP}`);
		expect(body).toContain('Hello from Anthropic.');

		expect(requestUrl).toHaveBeenCalledTimes(1);
		const requestParam = requestUrl.mock.calls[0]?.[0] as {
			headers?: Record<string, string>;
			body?: string;
		};
		expect(requestParam.headers?.['x-api-key']).toBe(ANTHROPIC_RAW_KEY);
		const sentBody = JSON.parse(requestParam.body as string) as { max_tokens?: number };
		expect(typeof sentBody.max_tokens).toBe('number');

		expect(body).not.toContain(ANTHROPIC_RAW_KEY);
		expect(Notice.instances.every((n) => !n.message.includes(ANTHROPIC_RAW_KEY))).toBe(true);
	});

	it('google dispatch: happy path renders reply under ## Response with the key in a header and never in the URL (success criterion 3)', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNoteFor(app, storage, 'Summarize this note.', 'google', 'gemini-2.5-flash');
		const settings = makeSettingsWithProviderKey('google', GOOGLE_RAW_KEY);

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { candidates: [{ content: { parts: [{ text: 'Hello from Google.' }] } }] },
		});

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);

		expect((body.match(/## Response/g) ?? []).length).toBe(1);
		expect(body).toContain(`### Google / gemini-2.5-flash — ${FAKE_TIMESTAMP}`);
		expect(body).toContain('Hello from Google.');

		expect(requestUrl).toHaveBeenCalledTimes(1);
		const requestParam = requestUrl.mock.calls[0]?.[0] as {
			url: string;
			headers?: Record<string, string>;
		};
		expect(requestParam.url).not.toContain(GOOGLE_RAW_KEY);
		expect(requestParam.headers).toEqual({ 'x-goog-api-key': GOOGLE_RAW_KEY });

		// The raw key must never reach the written note text or any Notice — this
		// subsumes the Google key-in-URL leak surface (T-03-02), since the key
		// lives in the request URL itself, not a header.
		expect(body).not.toContain(GOOGLE_RAW_KEY);
		expect(body).not.toContain('?key=');
		expect(Notice.instances.every((n) => !n.message.includes(GOOGLE_RAW_KEY))).toBe(true);
	});

	it('google safety-block: a 200 response with no candidates yields a persistent inline error + Notice, not a crash (Pitfall 5 via D-10)', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNoteFor(app, storage, 'A sensitive prompt.', 'google', 'gemini-2.5-flash');
		const settings = makeSettingsWithProviderKey('google', GOOGLE_RAW_KEY);

		requestUrl.mockResolvedValueOnce({ status: 200, json: {} });

		await expect(
			runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
			})
		).resolves.not.toThrow();

		expect(Notice.instances.length).toBeGreaterThan(0);
		expect(Notice.instances.every((n) => !n.message.includes(GOOGLE_RAW_KEY))).toBe(true);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain('## Response');
		expect(body).toMatch(/blocked|no content/i);
		expect(body).not.toContain(GOOGLE_RAW_KEY);
	});

	it('anthropic failure: a non-2xx status (429) produces a Notice and a persistent inline error, without leaking the raw key', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNoteFor(app, storage, 'Summarize this note.', 'anthropic', 'claude-sonnet-5');
		const settings = makeSettingsWithProviderKey('anthropic', ANTHROPIC_RAW_KEY);

		requestUrl.mockResolvedValueOnce({ status: 429, json: { error: { message: 'rate limited' } } });

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(Notice.instances.length).toBeGreaterThan(0);
		expect(Notice.instances.every((n) => !n.message.includes(ANTHROPIC_RAW_KEY))).toBe(true);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain('## Response');
		expect(body).toMatch(/failed/i);
		expect(body).not.toContain(ANTHROPIC_RAW_KEY);
	});

	it('google failure: a requestUrl rejection (network-level failure, Pitfall 4) produces a Notice and a persistent inline error, with no raw key or ?key= URL ever written', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNoteFor(app, storage, 'Summarize this note.', 'google', 'gemini-2.5-flash');
		const settings = makeSettingsWithProviderKey('google', GOOGLE_RAW_KEY);

		requestUrl.mockRejectedValueOnce(new Error('Unexpected token < in JSON'));

		await expect(
			runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
			})
		).resolves.not.toThrow();

		expect(Notice.instances.length).toBeGreaterThan(0);
		expect(Notice.instances.every((n) => !n.message.includes(GOOGLE_RAW_KEY))).toBe(true);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toMatch(/failed/i);
		expect(body).not.toContain(GOOGLE_RAW_KEY);
		expect(body).not.toContain('?key=');
	});

	it('concurrency backstop holds for a non-OpenAI provider too: a second run while one is in flight for the same note is rejected with a Notice', async () => {
		const { app, storage } = makeApp();
		const file = await seedPromptNoteFor(app, storage, 'Summarize this note.', 'anthropic', 'claude-sonnet-5');
		const settings = makeSettingsWithProviderKey('anthropic', ANTHROPIC_RAW_KEY);

		let resolveRequest: (value: { status: number; json: unknown }) => void = () => {
			/* replaced below */
		};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const firstRun = runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		// Same macrotask-flush pattern as the OpenAI concurrency test above.
		await new Promise((resolve) => setImmediate(resolve));

		await runPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings,
			file,
			openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
		});

		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(true);
		expect(requestUrl).toHaveBeenCalledTimes(1);

		resolveRequest({ status: 200, json: { content: [{ type: 'text', text: 'Done.' }] } });
		await firstRun;
	});

	// --- Plan 04-05: G-04-2 gap closure — heading-level-agnostic Response boundary end-to-end ---

	describe('G-04-2: note with a non-H2 Response marker (already carrying a previous response)', () => {
		const SENTINEL = 'SENTINEL-PREVIOUS-ANSWER-DO-NOT-LEAK';

		function seededBodyWithH1Marker(): string {
			return `Summarize this note.\n\n# Response\n\n### OpenAI / gpt-5.6-terra — 2026-07-01 10:00\n\n${SENTINEL}`;
		}

		it('the payload sent to requestUrl never contains a previous response found below an H1 marker (T-04-08 data-leak regression)', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(app, storage, seededBodyWithH1Marker());
			const settings = makeSettingsWithKey();

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'New reply.' }] }] },
			});

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
			});

			expect(requestUrl).toHaveBeenCalledTimes(1);
			const requestParam = requestUrl.mock.calls[0]?.[0] as { body?: string };
			expect(requestParam.body).toContain('Summarize this note.');
			expect(requestParam.body).not.toContain(SENTINEL);
		});

		it('running on that note leaves exactly one Response marker (of any heading level) — no second marker is created alongside the existing H1', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(app, storage, seededBodyWithH1Marker());
			const settings = makeSettingsWithKey();

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'New reply.' }] }] },
			});

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
			openFillModal: passthroughOpenFillModal,
			});

			const raw = await app.vault.read(file);
			const { body } = splitFrontmatter(raw);

			const markers = body.match(/^#{1,6} Response *$/gm) ?? [];
			expect(markers).toHaveLength(1);
			expect(markers[0]).toBe('# Response');
			expect(body).toContain(`### OpenAI / gpt-5.6-terra — ${FAKE_TIMESTAMP}`);
			expect(body).toContain('New reply.');
		});

		/**
		 * Nyquist gap closure L-04-2 (validate-phase audit, 2026-07-28).
		 *
		 * The sentinel leak assertion above covers the H1 marker — the ANOMALOUS
		 * shape that produced gap G-04-2. The CANONICAL shape the plugin writes
		 * itself is H2 (`## Response`), and that path had no leak assertion at
		 * all: the existing H2 tests only count markers and check the new reply
		 * is present, never that the OLD reply is absent from the payload.
		 *
		 * This is the higher-traffic case by far — every note that has been run
		 * once carries an H2 Response section on its second run.
		 */
		it('the payload never contains a previous response under the canonical H2 marker either (L-04-2)', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(
				app,
				storage,
				`Summarize this note.\n\n## Response\n\n### OpenAI / gpt-5.6-terra — 2026-07-01 10:00\n\n${SENTINEL}`
			);
			const settings = makeSettingsWithKey();

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'New reply.' }] }] },
			});

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
				openFillModal: passthroughOpenFillModal,
			});

			expect(requestUrl).toHaveBeenCalledTimes(1);
			const requestParam = requestUrl.mock.calls[0]?.[0] as { body?: string };
			expect(requestParam.body).toContain('Summarize this note.');
			expect(requestParam.body).not.toContain(SENTINEL);
		});
	});

	// --- Plan 05-02: D-15 reordering — fill modal opens before the provider/model modal ---

	describe('variable fill', () => {
		/** Note carrying no llm_provider/llm_model (D-15 ordering tests need openModal to actually be invocable). */
		async function seedPromptNoteNoProvider(app: App, storage: VaultStorage, body: string): Promise<TFile> {
			const file = (await storage.createNote('Agentes de IA/Studio', 'run-note-no-provider', body, () => ({
				...buildPromptFrontmatter(),
			})));
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });
			return file;
		}

		it('ordering: openFillModal is invoked before openModal, and openModal is never called when the form is cancelled', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNoteNoProvider(app, storage, 'Resuma {{tema}}.');
			const settings = makeSettingsWithKey();

			const log: string[] = [];
			const openFillModal: OpenFillModal = (names) => {
				log.push('fill');
				expect(names).toEqual(['tema']);
				return Promise.resolve(undefined);
			};
			const openModal = () => {
				log.push('modal');
				return Promise.reject(new Error('openModal must not be called when the fill modal is cancelled'));
			};

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal,
				openFillModal,
			});

			expect(log).toEqual(['fill']);
			expect(requestUrl).not.toHaveBeenCalled();
		});

		it('ordering (confirmed): openFillModal resolves before openModal is invoked, in that relative order', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNoteNoProvider(app, storage, 'Resuma {{tema}}.');
			const settings = makeSettingsWithKey();

			const log: string[] = [];
			const openFillModal: OpenFillModal = (names) => {
				log.push('fill');
				expect(names).toEqual(['tema']);
				return Promise.resolve(new Map([['tema', 'IA']]));
			};
			const openModal = () => {
				log.push('modal');
				return Promise.resolve({ provider: 'openai' as const, model: 'gpt-5.6-terra' });
			};

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] },
			});

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal,
				openFillModal,
			});

			expect(log).toEqual(['fill', 'modal']);
		});

		it('cancellation: zero requestUrl calls, the raw note is strictly unchanged, and no llm_provider/variaveis is written', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNoteNoProvider(app, storage, 'Resuma {{tema}}.');
			const settings = makeSettingsWithKey();
			const rawBefore = await app.vault.read(file);

			const openFillModal: OpenFillModal = () => Promise.resolve(undefined);
			const openModal = () => Promise.reject(new Error('openModal must not be called on cancellation'));

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal,
				openFillModal,
			});

			expect(requestUrl).not.toHaveBeenCalled();
			const rawAfter = await app.vault.read(file);
			expect(rawAfter).toBe(rawBefore);

			const { frontmatter } = splitFrontmatter(rawAfter);
			expect(frontmatter.variaveis).toBeUndefined();
			expect(frontmatter.llm_provider).toBeUndefined();
		});

		it('confirmation: the provider receives the substituted body, while the note body and variaveis Property reflect the original template', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(app, storage, 'Resuma {{tema}}.');
			const settings = makeSettingsWithKey();

			const openFillModal: OpenFillModal = (names, promptBody, confirmLabel) => {
				expect(names).toEqual(['tema']);
				expect(promptBody).toBe('Resuma {{tema}}.');
				expect(confirmLabel).toBe('Continue');
				return Promise.resolve(new Map([['tema', 'IA']]));
			};

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] },
			});

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
				openFillModal,
			});

			expect(requestUrl).toHaveBeenCalledTimes(1);
			const requestParam = requestUrl.mock.calls[0]?.[0] as { body?: string };
			expect(requestParam.body).toContain('Resuma IA.');
			expect(requestParam.body).not.toContain('{{tema}}');

			const raw = await app.vault.read(file);
			const { frontmatter, body } = splitFrontmatter(raw);
			expect(body).toContain('{{tema}}');
			expect(frontmatter.variaveis).toEqual(['tema']);
		});

		it('zero-variable prompt: the fill modal still opens (with []), the run proceeds, and variaveis is written as []', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(app, storage, 'Nothing to substitute here.');
			const settings = makeSettingsWithKey();

			const calls: string[][] = [];
			const openFillModal: OpenFillModal = (names) => {
				calls.push(names);
				return Promise.resolve(new Map());
			};

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] },
			});

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
				openFillModal,
			});

			expect(calls).toEqual([[]]);
			expect(requestUrl).toHaveBeenCalledTimes(1);

			const raw = await app.vault.read(file);
			const { frontmatter } = splitFrontmatter(raw);
			expect(frontmatter.variaveis).toEqual([]);
		});

		it('empty prompt body: the pre-existing Notice fires first, and neither openFillModal nor openModal is ever invoked', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(app, storage, '## Response\n\n### OpenAI / m — 2026-07-01 10:00\n\nAlready answered.');
			const settings = makeSettingsWithKey();

			let fillCalled = false;
			let modalCalled = false;
			const openFillModal: OpenFillModal = () => {
				fillCalled = true;
				return Promise.resolve(new Map());
			};
			const openModal = () => {
				modalCalled = true;
				return Promise.reject(new Error('openModal must not be called on an empty prompt body'));
			};

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal,
				openFillModal,
			});

			expect(fillCalled).toBe(false);
			expect(modalCalled).toBe(false);
			expect(requestUrl).not.toHaveBeenCalled();
			expect(
				Notice.instances.some((n) =>
					n.message.includes('nothing to run — add prompt text above the Response section first.')
				)
			).toBe(true);
		});

		it('concurrency release: cancelling the fill modal releases the inFlight guard so an immediate second run reaches the form', async () => {
			const { app, storage } = makeApp();
			const file = await seedPromptNote(app, storage, 'Resuma {{tema}}.');
			const settings = makeSettingsWithKey();

			const fillCalls: number[] = [];
			const cancelThenFill: OpenFillModal = () => {
				fillCalls.push(fillCalls.length);
				return Promise.resolve(undefined);
			};

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
				openFillModal: cancelThenFill,
			});

			expect(fillCalls).toEqual([0]);
			expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(false);

			requestUrl.mockResolvedValueOnce({
				status: 200,
				json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] },
			});
			const confirmFill: OpenFillModal = () => {
				fillCalls.push(fillCalls.length);
				return Promise.resolve(new Map([['tema', 'IA']]));
			};

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
				openFillModal: confirmFill,
			});

			expect(fillCalls).toEqual([0, 1]);
			expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(false);
			expect(requestUrl).toHaveBeenCalledTimes(1);
		});

		it('D-17 byte-identity: cancelling the fill modal leaves a note with a hand-written YAML comment and redundant quotes completely untouched, with zero processFrontMatter calls', async () => {
			const { app, storage } = makeApp();

			// Built directly via app.vault.create (NOT the seed helpers, which
			// route through storage.createNote -> processFrontMatter and would
			// normalise this fixture away before the assertion could observe a
			// difference) — same direct-create idiom as
			// tests/promptIndex.test.ts's seedNote().
			const path = 'Agentes de IA/Studio/byte-identity-note.md';
			const raw = [
				'---',
				'type: prompt',
				'titulo: "Meu Prompt"',
				'# nota pessoal do usuario, nao mexer',
				'---',
				'',
				'Resuma {{tema}}.',
			].join('\n');
			const file = (await app.vault.create(path, raw)) as TFile;
			app.metadataCache.setFileCache(path, { frontmatter: { type: 'prompt' } });

			const rawBefore = await app.vault.read(file);
			const settings = makeSettingsWithKey();

			// Default call-through — the note stays functional if anything does
			// still call processFrontMatter; the assertion below is what proves
			// it never does.
			const processFrontMatterSpy = jest.spyOn(app.fileManager, 'processFrontMatter');

			let recordedNames: string[] | undefined;
			const openFillModal: OpenFillModal = (names) => {
				recordedNames = names;
				return Promise.resolve(undefined);
			};

			await runPrompt({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				settings,
				file,
				openModal: rejectingOpenModal,
				openFillModal,
			});

			// Proves the fixture actually reached the fill modal rather than an
			// earlier return, so a future regression to an earlier return can't
			// make this test pass for the wrong reason.
			expect(recordedNames).toEqual(['tema']);
			expect(await app.vault.read(file)).toBe(rawBefore);
			expect(processFrontMatterSpy).not.toHaveBeenCalled();
			expect(requestUrl).not.toHaveBeenCalled();

			processFrontMatterSpy.mockRestore();
		});
	});
});
