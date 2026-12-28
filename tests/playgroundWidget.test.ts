import type { App as ObsidianApp, TFile } from 'obsidian';
import { PlaygroundWidget } from '../src/playground/PlaygroundWidget';
import type { PlaygroundWidgetDeps } from '../src/playground/PlaygroundWidget';
import { VaultStorage } from '../src/storage/vaultStorage';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { obfuscate } from '../src/settings/secretStore';
import type { PluginSettings, ProviderId } from '../src/settings/settingsSchema';
import { App, Component, ElementStub, MarkdownRenderer, Notice, requestUrl } from './__mocks__/obsidian';

/**
 * 07-04-PLAN.md — Task 1 (generation token, click-discard, silent
 * destruction abandon) and Task 2 (the four visual states: idle/running/
 * result/error). Kept as a separate file from tests/playgroundRun.test.ts
 * (07-01's tracer suite, untouched by this plan) per this plan's own
 * files_modified scope.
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

/** Builds a raw agent note: frontmatter block + the D-06/D-07 anchored skeleton body, with a System Prompt and provider/model pre-set so playgroundRun() reaches requestUrl(). */
function makeAgentRaw(opts: { systemPrompt?: string; provider?: ProviderId; model?: string } = {}): string {
	const fmLines = ['---', 'type: agent', 'platform: claude-code', 'descricao: test agent'];
	if (opts.provider) fmLines.push(`llm_provider: ${opts.provider}`);
	if (opts.model) fmLines.push(`llm_model: ${opts.model}`);
	fmLines.push('---');
	const fmBlock = fmLines.join('\n') + '\n';

	let body = generateAgentBody();
	if (opts.systemPrompt !== undefined) {
		body = replaceSectionContent(body, 'system-prompt', `## System Prompt\n\n${opts.systemPrompt}`);
	}
	return fmBlock + body;
}

function rejectingOpenModal(): Promise<{ provider: ProviderId; model: string }> {
	return Promise.reject(new Error('openModal should not be called — frontmatter already carries a choice'));
}

/** Flushes a handful of microtask ticks — enough for the read -> parse -> D-08 write-back -> requestUrl chain to settle (07-06 added the write-back's extra await hop). */
async function flushMicrotasks(): Promise<void> {
	for (let i = 0; i < 20; i++) {
		await Promise.resolve();
	}
}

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

async function makeRunningAgentFile(app: App, name: string): Promise<TFile> {
	const file = await app.vault.create(
		`Agentes de IA/Studio/${name}.md`,
		makeAgentRaw({ systemPrompt: 'Você é útil.', provider: 'openai', model: 'gpt-5.6-terra' })
	);
	app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
	return file as TFile;
}

describe('PlaygroundWidget — Task 1: generation token, discard, and silent abandonment', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
		MarkdownRenderer.reset();
	});

	it('clicking "Stop waiting" during a run resets the widget to idle immediately: textarea re-enabled, button back to Run, response caption restored, no extra Notice', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'discard-click');

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		// Now running.
		expect(textarea.disabled).toBe(true);
		expect(button.text).toBe('Stop waiting');
		expect(responseEl.text).toBe('Running...');
		const noticeCountBeforeDiscard = Notice.instances.length;

		// Click the same button — now in the discard role.
		button.dispatch('click');

		expect(textarea.disabled).toBe(false);
		expect(button.text).toBe('Run');
		expect(responseEl.text).toBe('Response will appear here.');
		expect(Notice.instances.length).toBe(noticeCountBeforeDiscard); // no additional Notice from the discard click itself

		// The in-flight request settles later — must never reach the DOM.
		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Too late.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).not.toHaveBeenCalled();
		expect(responseEl.text).toBe('Response will appear here.');
	});

	it('D-12: a widget destroyed mid-flight (onunload fires) discards the late response — no render, no Notice, response area untouched', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'discard-unload');

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const { widget, textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		const parent = new Component();
		parent.addChild(widget);

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();
		expect(responseEl.text).toBe('Running...');
		const noticeCountBeforeUnload = Notice.instances.length;

		// Note closes / tab switches / plugin unloads mid-flight (D-12).
		parent.unload();

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Too late.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).not.toHaveBeenCalled();
		expect(Notice.instances.length).toBe(noticeCountBeforeUnload);
		expect(responseEl.text).toBe('Running...'); // widget is gone — nothing left to update it to idle
	});

	it('the same guarantee holds when onunload() is NEVER called — a stale generation from a second click alone is enough to discard the first response', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'discard-generation-only');

		let resolveFirstRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveFirstRequest = resolve;
				})
		);

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'first input';
		button.dispatch('click');
		await flushMicrotasks();
		expect(responseEl.text).toBe('Running...');

		// Discard via a second click — no onunload() involved anywhere in this test.
		button.dispatch('click');
		expect(responseEl.text).toBe('Response will appear here.');

		resolveFirstRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Stale reply.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).not.toHaveBeenCalled();
		expect(responseEl.text).toBe('Response will appear here.');
	});

	it('clicking Run twice in sequence (the second click after the first run was discarded) works normally', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'run-twice');

		let resolveFirstRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveFirstRequest = resolve;
				})
		);

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'first input';
		button.dispatch('click');
		await flushMicrotasks();

		// Discard immediately.
		button.dispatch('click');

		// Let the first (now-discarded) request settle so playgroundRun()'s
		// inFlight guard for this file path releases before the second Run.
		resolveFirstRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Stale reply.' }] }] } });
		await flushMicrotasks();

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Second reply.' }] }] },
		});

		textarea.value = 'second input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(requestUrl).toHaveBeenCalledTimes(2);
		expect(MarkdownRenderer.render).toHaveBeenCalledWith(
			app,
			'Second reply.',
			responseEl,
			file.path,
			expect.anything()
		);
	});
});

describe('PlaygroundWidget — Task 2: the four visual states', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
		MarkdownRenderer.reset();
	});

	it('idle: textarea enabled and pre-filled from source, button is Run, response area shows the idle caption', () => {
		const { app, storage } = makeApp();
		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file: {} as TFile,
			source: 'previous test input',
		});

		expect(textarea.disabled).toBe(false);
		expect(textarea.value).toBe('previous test input');
		expect(button.text).toBe('Run');
		expect(responseEl.text).toBe('Response will appear here.');
	});

	it('running: textarea disabled, button shows Stop waiting, response area shows the status text, no new top-level child inserted', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'state-running');

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const { containerEl, textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		const childCountBefore = containerEl.children.length;

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(textarea.disabled).toBe(true);
		expect(button.text).toBe('Stop waiting');
		expect(responseEl.text).toBe('Running...');
		expect(containerEl.children.length).toBe(childCountBefore);

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done.' }] }] } });
		await flushMicrotasks();
	});

	it('result: textarea re-enabled, button back to Run, response area replaced by the rendered markdown reply — a second Run replaces it again (D-06 single-shot)', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'state-result');

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'First reply.' }] }] },
		});

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'first input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(textarea.disabled).toBe(false);
		expect(button.text).toBe('Run');
		expect(MarkdownRenderer.render).toHaveBeenCalledWith(app, 'First reply.', responseEl, file.path, expect.anything());

		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Second reply.' }] }] },
		});
		textarea.value = 'second input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(MarkdownRenderer.render).toHaveBeenLastCalledWith(
			app,
			'Second reply.',
			responseEl,
			file.path,
			expect.anything()
		);
	});

	it('error: textarea re-enabled, button back to Run, response area shows the orchestrator\'s exact message, and a matching Notice was raised', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'state-error');

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsNoKey(),
			file,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		const expectedMessage = 'No OpenAI key configured. Add one in Settings > Prompt and Agent Studio.';
		expect(textarea.disabled).toBe(false);
		expect(button.text).toBe('Run');
		expect(responseEl.text).toBe(expectedMessage);
		expect(Notice.instances.some((n) => n.message.includes(expectedMessage))).toBe(true);
	});

	it('the error message persists in the response area until the next Run — no auto-clear', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'state-error-persists');

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsNoKey(),
			file,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		const errorMessage = responseEl.text;
		expect(errorMessage).toBeTruthy();

		// Time passes, nothing else happens — the message stays exactly as it was.
		await flushMicrotasks();
		expect(responseEl.text).toBe(errorMessage);
	});

	it('structural: the card has the same number of top-level children, in the same order, across all four states', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'state-structure');

		const { containerEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		const idleCount = containerEl.children.length;
		const idleOrder = containerEl.children.map((c) => (c as ElementStub).tag);

		const textarea = containerEl.children[0] as unknown as ElementStub;
		const actions = containerEl.children[1] as unknown as ElementStub;
		const button = actions.children[0] as unknown as ElementStub;

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();
		expect(containerEl.children.length).toBe(idleCount);
		expect(containerEl.children.map((c) => (c as ElementStub).tag)).toEqual(idleOrder);

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Reply.' }] }] } });
		await flushMicrotasks();
		expect(containerEl.children.length).toBe(idleCount);
		expect(containerEl.children.map((c) => (c as ElementStub).tag)).toEqual(idleOrder);
	});
});

describe('PlaygroundWidget — Task 3: safety net in onRunClick() (07-07-PLAN.md)', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
		MarkdownRenderer.reset();
		jest.restoreAllMocks();
	});

	it('an unhandled exception (e.g. a failing vault read) returns the widget to the error state: textarea re-enabled, button back to Run, response area shows the exception text', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'safety-net-error');
		jest.spyOn(app.vault, 'read').mockRejectedValueOnce(new Error('disk read exploded'));

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(textarea.disabled).toBe(false);
		expect(button.text).toBe('Run');
		expect(responseEl.text).toBe('disk read exploded');
	});

	it('emits exactly one Notice, prefixed with the project convention, for the same exception', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'safety-net-notice');
		jest.spyOn(app.vault, 'read').mockRejectedValueOnce(new Error('disk read exploded'));

		const { textarea, button } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(Notice.instances).toHaveLength(1);
		expect(Notice.instances[0]?.message).toBe('Prompt and Agent Studio: disk read exploded');
	});

	it('the card keeps the same top-level children, in the same order, before and after the exception — the structure is never remounted', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'safety-net-structure');
		jest.spyOn(app.vault, 'read').mockRejectedValueOnce(new Error('boom'));

		const { containerEl, textarea, button } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		const idleCount = containerEl.children.length;
		const idleOrder = containerEl.children.map((c) => (c as ElementStub).tag);

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(containerEl.children.length).toBe(idleCount);
		expect(containerEl.children.map((c) => (c as ElementStub).tag)).toEqual(idleOrder);
	});

	it('an exception arriving after the widget was destroyed is ignored in silence: no Notice, response area untouched', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'safety-net-destroyed');

		let rejectRead: (error: unknown) => void = () => {};
		jest.spyOn(app.vault, 'read').mockImplementationOnce(
			() =>
				new Promise<string>((_resolve, reject) => {
					rejectRead = reject;
				})
		);

		const { widget, textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		const parent = new Component();
		parent.addChild(widget);

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();
		expect(responseEl.text).toBe('Running...');
		const noticeCountBeforeUnload = Notice.instances.length;

		// Note closes / tab switches / plugin unloads mid-flight (D-12), same as the existing discard tests above.
		parent.unload();

		rejectRead(new Error('too late'));
		await flushMicrotasks();

		expect(Notice.instances.length).toBe(noticeCountBeforeUnload);
		expect(responseEl.text).toBe('Running...'); // widget is gone — nothing left to update it to the error state
	});

	it('an exception arriving after a newer Run started (discard-by-generation, no unload involved) is also ignored in silence', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'safety-net-superseded');

		let rejectFirstRead: (error: unknown) => void = () => {};
		jest.spyOn(app.vault, 'read').mockImplementationOnce(
			() =>
				new Promise<string>((_resolve, reject) => {
					rejectFirstRead = reject;
				})
		);

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'first input';
		button.dispatch('click');
		await flushMicrotasks();
		expect(responseEl.text).toBe('Running...');

		// Discard via a second click — same mechanic the Task 1 discard tests use.
		button.dispatch('click');
		expect(responseEl.text).toBe('Response will appear here.');
		const noticeCountAfterDiscard = Notice.instances.length;

		rejectFirstRead(new Error('too late, superseded'));
		await flushMicrotasks();

		expect(Notice.instances.length).toBe(noticeCountAfterDiscard);
		expect(responseEl.text).toBe('Response will appear here.');
	});

	it('every previously-working path is unchanged: a successful run still renders markdown with no extra Notice from the safety net', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'safety-net-success-unaffected');
		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'all good' }] }] },
		});

		const { textarea, button, responseEl } = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		textarea.value = 'a real test input';
		button.dispatch('click');
		await flushMicrotasks();

		expect(MarkdownRenderer.render).toHaveBeenCalledWith(app, 'all good', responseEl, file.path, expect.anything());
		expect(Notice.instances).toHaveLength(0);
	});
});

/**
 * CR-01 fix (07-REVIEW.md, this pass): reproduces the actual reported
 * mechanism directly at the seam the production fix operates on. The D-08
 * write-back can make Obsidian tear down the widget that started a Run and
 * mount a fresh `PlaygroundWidget` for the same file before the provider
 * responds — the existing mock's `Component`/`addChild()`/`unload()` are
 * already a faithful stand-in for that lifecycle (real Obsidian tears down
 * the OLD `MarkdownRenderChild` via `onunload()` and constructs a NEW one),
 * so no mock changes were needed: `oldParent.unload()` followed by a second
 * `buildWidget()` call for the SAME file is exactly the re-render this
 * finding describes, in the order it actually happens (old torn down, then
 * new mounted).
 */
describe('PlaygroundWidget — CR-01: mid-run remount adoption (07-REVIEW.md)', () => {
	afterEach(() => {
		Notice.instances = [];
		requestUrl.mockReset();
		MarkdownRenderer.reset();
	});

	it('a widget torn down and remounted mid-run adopts the in-flight run — the response reaches the NEW widget instead of being silently discarded', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'cr01-remount');

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const oldParent = new Component();
		const oldWidget = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		oldParent.addChild(oldWidget.widget);

		oldWidget.textarea.value = 'a real test input';
		oldWidget.button.dispatch('click');
		await flushMicrotasks();
		expect(oldWidget.responseEl.text).toBe('Running...');
		expect(requestUrl).toHaveBeenCalledTimes(1);

		// The D-08 write-back already landed by this point (it happens before
		// requestUrl is ever called) — Obsidian tears down the old widget and
		// mounts a fresh one for the same file, exactly like a real
		// post-processor re-render mid-run (CR-01).
		oldParent.unload();

		const newWidget = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		// The fresh instance adopts the in-flight run immediately — no second
		// Run click, no second requestUrl call, no idle state.
		expect(newWidget.textarea.disabled).toBe(true);
		expect(newWidget.button.text).toBe('Stop waiting');
		expect(newWidget.responseEl.text).toBe('Running...');
		expect(requestUrl).toHaveBeenCalledTimes(1);

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Adopted reply.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).toHaveBeenCalledWith(
			app,
			'Adopted reply.',
			newWidget.responseEl,
			file.path,
			expect.anything()
		);
		// The torn-down OLD widget is never touched again — its response area
		// is frozen exactly where it was left, proof the response landed on
		// the NEW widget instead of being discarded by the old one's
		// destroyed/stale-generation guard (D-09/D-12).
		expect(oldWidget.responseEl.text).toBe('Running...');
	});

	it('a genuine "Stop waiting" click on the ADOPTING widget still discards the eventual response — remount adoption reuses the same generation-token discard mechanism, it does not resurrect a cancelled run', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'cr01-remount-then-discard');

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const oldParent = new Component();
		const oldWidget = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		oldParent.addChild(oldWidget.widget);

		oldWidget.textarea.value = 'a real test input';
		oldWidget.button.dispatch('click');
		await flushMicrotasks();
		oldParent.unload();

		const newWidget = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		expect(newWidget.responseEl.text).toBe('Running...');

		// The user clicks "Stop waiting" on the NEW (adopted) widget — this is
		// a genuine cancellation of THIS widget's wait, not a remount, and must
		// still discard the eventual response exactly like it does when the
		// widget itself started the Run.
		newWidget.button.dispatch('click');
		expect(newWidget.responseEl.text).toBe('Response will appear here.');

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Too late.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).not.toHaveBeenCalled();
		expect(newWidget.responseEl.text).toBe('Response will appear here.');
	});

	it('WR-01 fix (07-REVIEW.md, re-review): "Stop waiting" on the ORIGINAL widget, followed by a later remount, never resurrects the cancelled run', async () => {
		const { app, storage } = makeApp();
		const file = await makeRunningAgentFile(app, 'wr01-discard-then-remount');

		let resolveRequest: (value: unknown) => void = () => {};
		requestUrl.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveRequest = resolve;
				})
		);

		const oldParent = new Component();
		const oldWidget = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});
		oldParent.addChild(oldWidget.widget);

		oldWidget.textarea.value = 'a real test input';
		oldWidget.button.dispatch('click');
		await flushMicrotasks();
		expect(oldWidget.responseEl.text).toBe('Running...');

		// The user cancels on the ORIGINAL widget — a genuine "Stop waiting"
		// click, BEFORE any remount happens. Before the WR-01 fix, this only
		// bumped the widget's own generation token and left the shared
		// `runningByPath` entry alive.
		oldWidget.button.dispatch('click');
		expect(oldWidget.responseEl.text).toBe('Response will appear here.');

		// The block remounts AFTER the cancellation — any reason (not just
		// the D-08 write-back; same lifecycle the CR-01 tests above
		// exercise via oldParent.unload() + a second buildWidget() call).
		oldParent.unload();
		const newWidget = buildWidget({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			settings: makeSettingsWithKey(),
			file,
		});

		// WR-01 fix: the discard already invalidated the shared
		// `runningByPath` entry for this file, so the fresh instance finds
		// nothing to adopt and starts idle — it must NOT resurrect the
		// cancelled run into "running".
		expect(newWidget.responseEl.text).toBe('Response will appear here.');
		expect(newWidget.button.text).toBe('Run');

		resolveRequest({ status: 200, json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Too late.' }] }] } });
		await flushMicrotasks();

		expect(MarkdownRenderer.render).not.toHaveBeenCalled();
		expect(newWidget.responseEl.text).toBe('Response will appear here.');
	});
});
