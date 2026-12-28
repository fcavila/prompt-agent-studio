import type { App as ObsidianApp } from 'obsidian';
import PromptAgentStudioPlugin from '../src/main';
import { CHANGELOG_DEBOUNCE_MS } from '../src/changelog/changelogListener';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { App, Notice, splitFrontmatter } from './__mocks__/obsidian';

/**
 * 06-07-PLAN.md Task 1 — the first automated coverage of `main.ts`'s real
 * `onload()` registration path (271 pre-existing tests touch none of it,
 * per `tests/main.test.ts`'s own doc comment). Proves the two-part gap
 * closure: (A) `vault.on('modify')` is registered inside
 * `workspace.onLayoutReady()`, not eagerly in `onload()`'s direct body
 * (WR-01/IN-03); (B) a genuine `metadataCache` cache-miss is forwarded to
 * `changelogRecorder.schedule()` instead of silently discarded (the actual
 * gap — W2 in `06-07-PLAN.md`'s `<gap_context>`).
 */

const FAKE_DATETIME = '2026-07-26 10:32';
const FAKE_DATE = '2026-07-26';

beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({
			format: (fmt: string) => (fmt === 'YYYY-MM-DD HH:mm' ? FAKE_DATETIME : FAKE_DATE),
		}),
	};
});

afterEach(() => {
	Notice.instances = [];
	jest.restoreAllMocks();
});

/** Builds a full raw agent note: frontmatter block + the D-06/D-07 anchored skeleton body — same shape as `tests/changelogListener.test.ts`'s helper. */
function makeAgentRaw(overrides: { platform?: string; systemPrompt?: string } = {}): string {
	const platform = overrides.platform ?? 'claude-code';
	const fmBlock = `---\ntype: agent\nplatform: ${platform}\ndescricao: test agent\ncreated: 2026-07-26\nupdated: 2026-07-26\n---\n`;
	let body = generateAgentBody();
	if (overrides.systemPrompt !== undefined) {
		body = replaceSectionContent(body, 'system-prompt', overrides.systemPrompt);
	}
	return fmBlock + body;
}

function makePromptRaw(): string {
	return '---\ntype: prompt\n---\nUm prompt qualquer, sem âncoras.\n';
}

/** Flushes a handful of microtask ticks — enough for the read → parse → write chain to settle after a fake-timer-driven debounce fire. */
async function flushMicrotasks(): Promise<void> {
	for (let i = 0; i < 5; i++) {
		await Promise.resolve();
	}
}

/** Reads the private `listeners` map metadataCache mock keeps — no public accessor was added for it (only Vault got `listenerCount()`, per 06-07-PLAN.md's "exactly four additions" constraint), so this test reads it via an unsafe cast rather than growing the mock's public surface further. */
function metadataChangedListenerCount(app: App): number {
	const cache = app.metadataCache as unknown as { listeners?: Record<string, unknown[]> };
	return cache.listeners?.changed?.length ?? 0;
}

describe('main.ts — vault.on(\'modify\') registration + cache-miss policy (06-07 gap closure)', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	async function buildPlugin(): Promise<{ app: App; plugin: PromptAgentStudioPlugin }> {
		const app = new App();
		const plugin = new PromptAgentStudioPlugin(app as unknown as ObsidianApp, {} as never);
		await plugin.onload();
		return { app, plugin };
	}

	it('case 1 — registration is deferred to layout-ready: listenerCount is 0 right after onload(), 1 after triggerLayoutReady()+flush', async () => {
		const { app, plugin } = await buildPlugin();

		expect(app.vault.listenerCount('modify')).toBe(0);

		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(app.vault.listenerCount('modify')).toBe(1);

		plugin.onunload();
	});

	it('case 2 — the four vault/metadataCache listeners (IN-03) all come alive at the same instant', async () => {
		const { app, plugin } = await buildPlugin();

		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(app.vault.listenerCount('modify')).toBe(1);
		expect(app.vault.listenerCount('delete')).toBe(1);
		expect(app.vault.listenerCount('rename')).toBe(1);
		expect(metadataChangedListenerCount(app)).toBe(1);

		plugin.onunload();
	});

	it('case 3 — the gap, end-to-end: a cold-cache agent note edit is never lost, and converges to exactly one changelog entry', async () => {
		const { app, plugin } = await buildPlugin();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		const path = 'Agentes de IA/Studio/cold-cache-agent.md';
		const file = await app.vault.create(path, makeAgentRaw());
		// Deliberately no setFileCache() call — the cache is cold for this file.

		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		// First settled observation ever for this path — silent seed, no write,
		// no entry (D-11's silent-seeding rule), and the edit was NOT dropped:
		// it's still pending as the baseline for the next comparison.
		expect(app.vault.processCallCount).toBe(0);

		await app.vault.process(file, () => makeAgentRaw({ systemPrompt: 'Você é um assistente útil.' }));
		const beforeWrite = app.vault.processCallCount;
		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(beforeWrite + 1);

		const raw = await app.vault.read(file);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(body).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(frontmatter.updated).toBe(FAKE_DATE);

		plugin.onunload();
	});

	it('case 4 — a non-agent note reached via the cache-miss path is never written to and never triggers a Notice', async () => {
		const { app, plugin } = await buildPlugin();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		const path = 'Agentes de IA/Studio/cold-cache-prompt.md';
		const raw = makePromptRaw();
		const file = await app.vault.create(path, raw);
		// Deliberately no setFileCache() call — cold cache, and this note has
		// `type: prompt`, no anchors at all.

		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(0);
		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);
		expect(Notice.instances.length).toBe(0);

		plugin.onunload();
	});

	it('case 5 — the fast path is preserved: a warm cache (authoritative, non-agent) never triggers a vault read, whether or not frontmatter is present', async () => {
		const { app, plugin } = await buildPlugin();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		const readSpy = jest.spyOn(app.vault, 'read');

		const path1 = 'Agentes de IA/Studio/warm-prompt.md';
		const file1 = await app.vault.create(path1, makePromptRaw());
		app.metadataCache.setFileCache(path1, { frontmatter: { type: 'prompt' } });

		app.vault.trigger('modify', file1);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		expect(readSpy).not.toHaveBeenCalled();

		// DL-02's boundary case: the cache HAS processed the file and found no
		// frontmatter at all — also authoritative "not an agent", zero reads.
		const path2 = 'Agentes de IA/Studio/warm-no-frontmatter.md';
		const file2 = await app.vault.create(path2, 'Corpo sem frontmatter nenhum.');
		app.metadataCache.setFileCache(path2, {});

		app.vault.trigger('modify', file2);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		expect(readSpy).not.toHaveBeenCalled();

		plugin.onunload();
	});

	it('case 6 — extension gate: a non-markdown file with a cold cache never reaches a vault read or a write', async () => {
		const { app, plugin } = await buildPlugin();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		const readSpy = jest.spyOn(app.vault, 'read');

		const path = 'Agentes de IA/prompt-agent-studio.base';
		const file = await app.vault.create(path, 'some: yaml\n');
		// Deliberately no setFileCache() call — cold cache, non-md extension.

		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		expect(readSpy).not.toHaveBeenCalled();
		expect(app.vault.processCallCount).toBe(0);

		plugin.onunload();
	});

	it('case 7 (CR-01, 06-09 gap closure) — an edit pending inside the debounce window survives a rename and lands in the renamed file, never the old path', async () => {
		const { app, plugin } = await buildPlugin();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		const oldPath = 'Agentes de IA/Studio/rename-gap-agent.md';
		const file = await app.vault.create(oldPath, makeAgentRaw());
		// Deliberately no setFileCache() — cold cache, same pattern as case 3.

		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();
		expect(app.vault.processCallCount).toBe(0); // silent seed, zero writes

		await app.vault.process(file, () => makeAgentRaw({ systemPrompt: 'Edição pendente ao renomear.' }));
		const beforeRename = app.vault.processCallCount;
		app.vault.trigger('modify', file);
		// Deliberately NOT advancing the timer — the debounce stays pending,
		// simulating the rename arriving inside the ~4s window.

		const newPath = 'Agentes de IA/Studio/rename-gap-agent-renamed.md';
		await app.vault.rename(file, newPath);
		app.vault.trigger('rename', file, oldPath);
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(beforeRename + 1);

		const raw = await app.vault.read(file);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(body).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(frontmatter.updated).toBe(FAKE_DATE);
		expect(app.vault.getAbstractFileByPath(oldPath)).toBeNull();

		plugin.onunload();
	});

	it('case 8 (CR-01 easy manifestation, 06-09 gap closure) — the first edit right after any rename produces an entry instead of being silently re-seeded', async () => {
		const { app, plugin } = await buildPlugin();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		const oldPath = 'Agentes de IA/Studio/rename-then-edit-agent.md';
		const file = await app.vault.create(oldPath, makeAgentRaw());

		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();
		expect(app.vault.processCallCount).toBe(0); // silent seed

		const newPath = 'Agentes de IA/Studio/rename-then-edit-agent-renamed.md';
		await app.vault.rename(file, newPath);
		app.vault.trigger('rename', file, oldPath);
		await flushMicrotasks();

		await app.vault.process(file, () => makeAgentRaw({ systemPrompt: 'Primeira edição pós-rename.' }));
		const beforeSettle = app.vault.processCallCount;
		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(beforeSettle + 1);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(app.vault.getAbstractFileByPath(oldPath)).toBeNull();

		plugin.onunload();
	});
});

describe('main.ts — changelogTarget "external" wired end-to-end', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	async function buildExternalPlugin(): Promise<{ app: App; plugin: PromptAgentStudioPlugin }> {
		const app = new App();
		const plugin = new PromptAgentStudioPlugin(app as unknown as ObsidianApp, {} as never);
		await plugin.saveData({ changelogTarget: 'external', changelogFolder: 'Agentes de IA/Versionamento' });
		await plugin.onload();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();
		return { app, plugin };
	}

	async function settle(app: App, file: unknown): Promise<void> {
		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flushMicrotasks();
		await flushMicrotasks();
	}

	it('case 9 — persisted "external" setting is loaded and honored: stamp lands in the external changelog, agent note untouched', async () => {
		const { app, plugin } = await buildExternalPlugin();
		expect(plugin.settings.changelogTarget).toBe('external');

		const file = await app.vault.create('Agentes de IA/Studio/agentes/wired.md', makeAgentRaw());
		await settle(app, file); // silent seed

		await app.vault.process(file, () => makeAgentRaw({ systemPrompt: 'Prompt novo.' }));
		const noteAfterEdit = await app.vault.read(file);
		await settle(app, file);

		expect(await app.vault.read(file)).toBe(noteAfterEdit);
		const log = app.vault.getAbstractFileByPath('Agentes de IA/Versionamento/wired-changelog.md');
		expect(log).not.toBeNull();
		expect(await app.vault.read(log as never)).toContain(`- ${FAKE_DATETIME} — System Prompt`);

		plugin.onunload();
	});

	it('case 9b — updating from 1.1.2: the changelog settings survive the move of keys and folder, and the first edit after opening is stamped', async () => {
		const app = new App();
		const plugin = new PromptAgentStudioPlugin(app as unknown as ObsidianApp, {} as never);
		await plugin.saveData({
			providerKeys: {},
			categoryMigrationComplete: true,
			claudeCodeSyncFolder: 'C:/agents',
			claudeCodeSyncMarks: {},
			changelogTarget: 'external',
			changelogFolder: 'Historico/Agentes',
		});
		await plugin.onload();
		const saved = (await plugin.loadData()) as Record<string, unknown>;
		expect(saved).toMatchObject({ changelogTarget: 'external', changelogFolder: 'Historico/Agentes' });
		expect(saved).not.toHaveProperty('claudeCodeSyncFolder');
		expect(plugin.settings.claudeCodeSyncFolder).toBe('C:/agents');
		app.workspace.triggerLayoutReady();

		const file = await app.vault.create('Agentes de IA/Studio/agentes/wired.md', makeAgentRaw());
		app.workspace.trigger('file-open', file);
		await flushMicrotasks();
		await flushMicrotasks();
		await app.vault.process(file, () => makeAgentRaw({ systemPrompt: 'Prompt novo.' }));
		const noteAfterEdit = await app.vault.read(file);
		await settle(app, file); // the only settle: no silent seed needed

		expect(await app.vault.read(file)).toBe(noteAfterEdit);
		const log = app.vault.getAbstractFileByPath('Historico/Agentes/wired-changelog.md');
		expect(log).not.toBeNull();
		expect(await app.vault.read(log as never)).toContain('System Prompt');
		plugin.onunload();
	});

	it('case 10 — a modify event on the external changelog itself (type: changelog, cold cache) produces no write and no Notice', async () => {
		const { app, plugin } = await buildExternalPlugin();
		const log = await app.vault.create(
			'Agentes de IA/Versionamento/solto-changelog.md',
			'---\ntype: changelog\n---\n\n## Histórico\n'
		);
		const before = app.vault.processCallCount;
		await settle(app, log);
		await settle(app, log);
		expect(app.vault.processCallCount).toBe(before);
		expect(Notice.instances).toHaveLength(0);

		plugin.onunload();
	});

	it('loadSettings: an unknown target falls back to "note", an empty folder to the default', async () => {
		const app = new App();
		const plugin = new PromptAgentStudioPlugin(app as unknown as ObsidianApp, {} as never);
		await plugin.saveData({ changelogTarget: 'whatever', changelogFolder: '   ' });
		await plugin.loadSettings();
		expect(plugin.settings.changelogTarget).toBe('note');
		expect(plugin.settings.changelogFolder).toBe('Agentes de IA/Versionamento');
	});
});