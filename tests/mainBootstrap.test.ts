import type { App as ObsidianApp } from 'obsidian';
import PromptAgentStudioPlugin from '../src/main';
import { App, Plugin } from './__mocks__/obsidian';
import * as backfillCategoryModule from '../src/migrations/backfillCategory';
import { PromptIndex } from '../src/search/promptIndex';

/**
 * 04-08-PLAN.md Task 2 — the first automated coverage of `main.ts`'s
 * `.base`-shipping bootstrap path (`shipExampleBase()`'s call site). This is
 * the gap the G-04-1 root-cause chain traces back to: `shipExampleBase()`
 * used to run as the LAST statement of `onload()`'s own direct body,
 * outside `workspace.onLayoutReady()`. On a cold start, `ensureFolder()`'s
 * index-based guard could return `null` for a folder that genuinely existed
 * on disk (fixed by Task 1's adapter-based catch), and the rejection
 * propagated straight out of `onload()` — which the real Obsidian runtime
 * treats as `Plugin failure`, aborting the load before `Plugin.loadCSS()`
 * ever ran. These three cases prove the fix: (1) the call is deferred to
 * `onLayoutReady()`, (2) it survives the exact cold-start folder/index
 * divergence end-to-end, and (3) any remaining unknown failure on this path
 * is contained (logged, never re-thrown) instead of being able to take
 * `onload()` down a second time.
 */

const BASES_FOLDER = 'AI Studio';
const EXAMPLE_BASE_PATH = 'AI Studio/prompt-agent-studio.base';

/** Since 2.2 the Base waits for the setup guide in a new vault; here the guide was already seen. */
async function buildReadyPlugin(app: App): Promise<PromptAgentStudioPlugin> {
	const plugin = buildPlugin(app);
	await plugin.saveData({ rootFolder: BASES_FOLDER, noteLanguage: 'en', setupDone: true });
	return plugin;
}

/** Flushes a handful of microtask ticks — same helper/convention as tests/mainChangelogWiring.test.ts. */
async function flushMicrotasks(): Promise<void> {
	for (let i = 0; i < 5; i++) {
		await Promise.resolve();
	}
}

/**
 * Drains microtasks AND macrotasks. Needed by the L-04-1 ordering tests below,
 * whose migration mock suspends on a `setTimeout` — a microtask-only flush
 * would never let it resume, and the assertion would fail against correct code.
 */
async function flushTimers(): Promise<void> {
	for (let i = 0; i < 5; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0));
		await flushMicrotasks();
	}
}

function buildPlugin(app: App): PromptAgentStudioPlugin {
	return new PromptAgentStudioPlugin(app as unknown as ObsidianApp, {} as never);
}

afterEach(() => {
	jest.restoreAllMocks();
});

describe('main.ts — shipExampleBase() deferred to onLayoutReady() (04-08 gap closure, G-04-1)', () => {
	it('case 1 — deferência: null right after onload(), a TFile after triggerLayoutReady() + flush', async () => {
		const app = new App();
		const plugin = await buildReadyPlugin(app);

		await plugin.onload();
		expect(app.vault.getAbstractFileByPath(EXAMPLE_BASE_PATH)).toBeNull();

		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(app.vault.getAbstractFileByPath(EXAMPLE_BASE_PATH)).not.toBeNull();

		plugin.onunload();
	});

	it('case 2 — cold start end-to-end: folder created then hidden from index; onload() resolves without rejecting; .base created only after layout-ready', async () => {
		const app = new App();
		// The exact cold-start divergence Task 1 hardened ensureFolder() for:
		// the folder genuinely exists on disk (adapter), but the vault's
		// in-memory file index hasn't caught up yet.
		await app.vault.createFolder(BASES_FOLDER);
		app.vault.hideFromIndex(BASES_FOLDER);

		const plugin = await buildReadyPlugin(app);

		await expect(plugin.onload()).resolves.toBeUndefined();
		expect(app.vault.getAbstractFileByPath(EXAMPLE_BASE_PATH)).toBeNull();

		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(app.vault.getAbstractFileByPath(EXAMPLE_BASE_PATH)).not.toBeNull();

		plugin.onunload();
	});

	it('case 3 — containment: a createFolder failure the adapter cannot justify never escapes onload(), and surfaces via console.error after layout-ready', async () => {
		const app = new App();
		const plugin = await buildReadyPlugin(app);

		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const createFolderSpy = jest
			.spyOn(app.vault, 'createFolder')
			.mockRejectedValueOnce(new Error('EPERM: permission denied'));

		await expect(plugin.onload()).resolves.toBeUndefined();

		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(
			consoleErrorSpy.mock.calls.some(
				(call) => call[0] === 'Prompt and Agent Studio: example base bootstrap failed'
			)
		).toBe(true);

		createFolderSpy.mockRestore();
		plugin.onunload();
	});
});

/**
 * Nyquist gap closure L-04-1 (validate-phase audit, 2026-07-28).
 *
 * `initializePromptIndex()` carries two ORDER guarantees that were, until
 * these tests, verified only by reading `src/main.ts`:
 *
 *   - RESEARCH.md Pitfall 3 — the D-06 migration must fully drain BEFORE
 *     `buildInitial()` reads frontmatter. Inverted, the index is built over
 *     notes that still lack `category`, and the `cat:` filter is blind to
 *     them until each one's next metadataCache change event.
 *   - RESEARCH.md Pitfall 4 — `categoryMigrationComplete` may only be set
 *     AFTER `backfillCategory()` resolves. Set earlier, an interrupted
 *     migration is never retried: the flag says "done" over a half-migrated
 *     vault.
 *
 * Ordering bugs in this exact bootstrap chain escaped automated tests twice
 * in this project (G-04-1 and G-04-3) and were caught only by cold-start UAT
 * in real Obsidian. Asserting the ORDER — not merely that each step runs —
 * is the point.
 */
describe('main.ts — bootstrap ordering guarantees (L-04-1, Pitfalls 3 and 4)', () => {
	it('runs the D-06 migration to completion BEFORE buildInitial() reads frontmatter (Pitfall 3)', async () => {
		const app = new App();
		const plugin = buildPlugin(app);
		const callLog: string[] = [];

		const backfillSpy = jest
			.spyOn(backfillCategoryModule, 'backfillCategory')
			.mockImplementation(async () => {
				callLog.push('backfill:start');
				// Suspend on a MACROTASK, not `await Promise.resolve()`. A single
				// microtask tick is not enough: the `await this.saveSettings()`
				// that follows in initializePromptIndex() yields the microtask
				// queue anyway, so a bare-`void` migration would still finish
				// before buildInitial() and the assertion would pass over a
				// genuinely broken ordering. Verified by mutation: with
				// `void backfillCategory(...)` this test goes red only with the
				// setTimeout form.
				await new Promise<void>((resolve) => setTimeout(resolve, 0));
				callLog.push('backfill:end');
			});
		const buildInitialSpy = jest
			.spyOn(PromptIndex.prototype, 'buildInitial')
			.mockImplementation(async () => {
				callLog.push('buildInitial');
			});

		await plugin.onload();
		app.workspace.triggerLayoutReady();
		await flushTimers();

		expect(callLog).toEqual(['backfill:start', 'backfill:end', 'buildInitial']);

		backfillSpy.mockRestore();
		buildInitialSpy.mockRestore();
		plugin.onunload();
	});

	it('sets categoryMigrationComplete only AFTER the migration resolves — an interrupted migration stays resumable (Pitfall 4)', async () => {
		const app = new App();
		const plugin = buildPlugin(app);
		let flagDuringMigration: boolean | undefined;

		const backfillSpy = jest
			.spyOn(backfillCategoryModule, 'backfillCategory')
			.mockImplementation(async () => {
				// Observed from INSIDE the migration: the flag must still be
				// false here, or a crash at this point would strand the vault
				// half-migrated with the flag already claiming completion.
				flagDuringMigration = plugin.settings.categoryMigrationComplete;
				throw new Error('simulated interruption mid-migration');
			});
		const buildInitialSpy = jest
			.spyOn(PromptIndex.prototype, 'buildInitial')
			.mockResolvedValue(undefined);
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

		await plugin.onload();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(flagDuringMigration).toBe(false);
		// And it must still be false after the failure, so the next start retries.
		expect(plugin.settings.categoryMigrationComplete).toBe(false);

		backfillSpy.mockRestore();
		buildInitialSpy.mockRestore();
		consoleErrorSpy.mockRestore();
		plugin.onunload();
	});
});

/**
 * Task 3 (08-04-PLAN.md): the `sync-claude-code-agent` command registered by
 * Plan 08-01 must still be registered after this plan's changes to
 * `main.ts`/`syncClaudeCodeAgent.ts`, and this plan must not have added any
 * vault/workspace listener anywhere under `src/sync/` (ROADMAP criterion 2 —
 * sync stays command-only).
 */
describe('main.ts — sync-claude-code-agent command registration (08-04)', () => {
	it('registers the sync-claude-code-agent command, and does not register any new vault/workspace listener beyond onload()s existing ones', async () => {
		const app = new App();
		const plugin = buildPlugin(app);
		const addCommandSpy = jest.spyOn(Plugin.prototype, 'addCommand');
		const vaultOnSpy = jest.spyOn(app.vault, 'on');

		await plugin.onload();
		app.workspace.triggerLayoutReady();
		await flushMicrotasks();

		expect(
			addCommandSpy.mock.calls.some((call) => (call[0] as { id: string }).id === 'sync-claude-code-agent')
		).toBe(true);
		// The only vault.on('modify', ...) registration in onload() belongs to
		// Phase 6's changelog listener — this plan registers zero more.
		expect(vaultOnSpy.mock.calls.filter((call) => call[0] === 'modify')).toHaveLength(1);

		addCommandSpy.mockRestore();
		plugin.onunload();
	});
});
