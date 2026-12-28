import type { App as ObsidianApp, TFile } from 'obsidian';
import { copyPrompt } from '../src/commands/copyPrompt';
import { VaultStorage } from '../src/storage/vaultStorage';
import { buildPromptFrontmatter } from '../src/storage/frontmatterSchema';
import type { OpenFillModal } from '../src/prompts/variables';
import { App, Notice, splitFrontmatter } from './__mocks__/obsidian';

/**
 * `copyPrompt()` is the Copy orchestrator extracted out of `main.ts` (Plan
 * 05-01, D-18) — tested directly here with a fake `openFillModal`, the same
 * injected-callback discipline `runPrompt.ts`'s `openModal` already uses.
 * `navigator.clipboard` is stubbed via `beforeAll()`, mirroring
 * `tests/runPrompt.test.ts`'s `window.moment` stub (05-RESEARCH.md
 * Pitfall 6 — Jest's node test environment has no real clipboard).
 */

// Typed at the source (od4 lint debt closure) so `.mock.calls` is a real
// tuple instead of `any` — that's what was causing the `no-unsafe-member-access`
// errors at the two call sites below.
const writeText = jest.fn<void, [string]>();

beforeAll(() => {
	(globalThis as unknown as { navigator: unknown }).navigator = {
		clipboard: { writeText },
	};
	// `window.moment` is bundled globally by Obsidian at runtime (same
	// Pitfall 4 stub as tests/runPrompt.test.ts) — buildPromptFrontmatter()
	// (used by seedPromptNote()) calls it to stamp created/updated dates.
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => '2026-07-25' }),
	};
});

function writeTextMock(): jest.Mock<void, [string]> {
	return writeText;
}

afterEach(() => {
	Notice.instances = [];
	writeTextMock().mockReset();
});

function makeApp(): { app: App; storage: VaultStorage } {
	const app = new App();
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

async function seedPromptNote(storage: VaultStorage, app: App, body: string): Promise<TFile> {
	const file = (await storage.createNote(
		'Agentes de IA/Studio',
		'copy-note',
		body,
		buildPromptFrontmatter
	));
	app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });
	return file;
}

/** Fake `openFillModal` — records the args it was called with and resolves `resolveWith`. */
function fakeModal(resolveWith: Map<string, string> | undefined): {
	openFillModal: OpenFillModal;
	calls: Array<{ names: string[]; promptBody: string; confirmLabel: string }>;
} {
	const calls: Array<{ names: string[]; promptBody: string; confirmLabel: string }> = [];
	const openFillModal: OpenFillModal = (names, promptBody, confirmLabel) => {
		calls.push({ names, promptBody, confirmLabel });
		return Promise.resolve(resolveWith);
	};
	return { openFillModal, calls };
}

describe('copyPrompt', () => {
	it('happy path: substitutes the variable, excludes the Response section/frontmatter from the clipboard, syncs variaveis, and leaves the template intact', async () => {
		const { app, storage } = makeApp();
		const body = 'Escreva para {{cliente}}.\n\n## Response\n\n### OpenAI / m — 2026-07-01 10:00\n\nResposta anterior secreta.';
		const file = await seedPromptNote(storage, app, body);

		const { openFillModal, calls } = fakeModal(new Map([['cliente', 'ACME']]));

		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal });

		expect(writeTextMock()).toHaveBeenCalledTimes(1);
		expect(writeTextMock()).toHaveBeenCalledWith('Escreva para ACME.');
		expect(calls[0]?.names).toEqual(['cliente']);

		const clipboardArg = writeTextMock().mock.calls[0]?.[0] as string;
		expect(clipboardArg).not.toContain('Resposta anterior secreta.');
		expect(clipboardArg).not.toContain('type: prompt');

		const raw = await app.vault.read(file);
		const { frontmatter, body: rawBody } = splitFrontmatter(raw);
		expect(frontmatter.variaveis).toEqual(['cliente']);
		expect(rawBody).toContain('{{cliente}}');

		expect(
			Notice.instances.some((n) => n.message === 'Prompt and Agent Studio: prompt copied to clipboard.')
		).toBe(true);
	});

	it('cancellation: zero clipboard calls, byte-identical note, no success Notice', async () => {
		const { app, storage } = makeApp();
		const body = 'Escreva para {{cliente}}.';
		const file = await seedPromptNote(storage, app, body);
		const rawBefore = await app.vault.read(file);

		const { openFillModal } = fakeModal(undefined);

		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal });

		expect(writeTextMock()).not.toHaveBeenCalled();
		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(rawBefore);
		expect(Notice.instances.some((n) => n.message.includes('copied to clipboard'))).toBe(false);
	});

	it('zero variables: openFillModal is still called (with []), the unchanged body is copied, and variaveis writes []', async () => {
		const { app, storage } = makeApp();
		const body = 'Nada para substituir aqui.';
		const file = await seedPromptNote(storage, app, body);

		const { openFillModal, calls } = fakeModal(new Map());

		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal });

		expect(calls).toHaveLength(1);
		expect(calls[0]?.names).toEqual([]);
		expect(writeTextMock()).toHaveBeenCalledWith(body);

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.variaveis).toEqual([]);
	});

	it('all values blank: the copied text contains neither {{a}} nor {{b}}', async () => {
		const { app, storage } = makeApp();
		const body = '{{a}} e {{b}}';
		const file = await seedPromptNote(storage, app, body);

		const { openFillModal } = fakeModal(
			new Map([
				['a', ''],
				['b', ''],
			])
		);

		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal });

		const clipboardArg = writeTextMock().mock.calls[0]?.[0] as string;
		expect(clipboardArg).not.toContain('{{a}}');
		expect(clipboardArg).not.toContain('{{b}}');
	});

	it('encoding: a non-ASCII value arrives byte-identical in the writeText argument', async () => {
		const { app, storage } = makeApp();
		const body = '{{n}}';
		const file = await seedPromptNote(storage, app, body);

		const { openFillModal } = fakeModal(new Map([['n', 'café 😀 日本語']]));

		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal });

		expect(writeTextMock()).toHaveBeenCalledWith('café 😀 日本語');
	});

	it('variaveis ordering: writes first-occurrence order, and re-running on the same body writes the same list (no churn)', async () => {
		const { app, storage } = makeApp();
		const body = '{{b}} {{a}} {{b}}';
		const file = await seedPromptNote(storage, app, body);

		const { openFillModal: modal1 } = fakeModal(
			new Map([
				['b', '1'],
				['a', '2'],
			])
		);
		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal: modal1 });

		let raw = await app.vault.read(file);
		let parsed = splitFrontmatter(raw);
		expect(parsed.frontmatter.variaveis).toEqual(['b', 'a']);

		const { openFillModal: modal2 } = fakeModal(
			new Map([
				['b', '1'],
				['a', '2'],
			])
		);
		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal: modal2 });

		raw = await app.vault.read(file);
		parsed = splitFrontmatter(raw);
		expect(parsed.frontmatter.variaveis).toEqual(['b', 'a']);
	});

	it('clipboard write failure: resolves without throwing and fires the failure Notice, never the success Notice', async () => {
		const { app, storage } = makeApp();
		const body = 'Sem variaveis.';
		const file = await seedPromptNote(storage, app, body);
		writeTextMock().mockRejectedValueOnce(new Error('denied'));

		const { openFillModal } = fakeModal(new Map());

		await expect(
			copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal })
		).resolves.not.toThrow();

		expect(
			Notice.instances.some((n) => n.message === 'Prompt and Agent Studio: failed to copy prompt to clipboard.')
		).toBe(true);
		expect(
			Notice.instances.some((n) => n.message === 'Prompt and Agent Studio: prompt copied to clipboard.')
		).toBe(false);
	});

	it('note is not type: prompt — no openFillModal call, no clipboard write, wrong-type Notice fired', async () => {
		const { app, storage } = makeApp();
		const file = (await storage.createNote('Agentes de IA/Studio', 'agent-note', 'body', () => ({
			type: 'agent',
		})));
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const { openFillModal, calls } = fakeModal(new Map());

		await copyPrompt({ app: app as unknown as ObsidianApp, vaultStorage: storage, file, openFillModal });

		expect(calls).toHaveLength(0);
		expect(writeTextMock()).not.toHaveBeenCalled();
		expect(Notice.instances.some((n) => n.message.includes('type: prompt'))).toBe(true);
	});

	// --- WR-04 (05-REVIEW.md): same-note concurrency backstop, mirroring runPrompt.ts's inFlight guard ---

	it('WR-04 concurrency: a second Copy triggered while one is in flight for the same note is rejected, and the guard releases once the first completes', async () => {
		const { app, storage } = makeApp();
		const body = '{{a}}';
		const file = await seedPromptNote(storage, app, body);

		let resolveFirstModal: (value: Map<string, string> | undefined) => void = () => {
			/* replaced below */
		};
		const openFillModal1: OpenFillModal = () =>
			new Promise((resolve) => {
				resolveFirstModal = resolve;
			});

		const firstCopy = copyPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			file,
			openFillModal: openFillModal1,
		});

		// Let the first call's promise chain (metadataCache read -> cachedRead ->
		// openFillModal) fully drain the microtask queue before firing the
		// second — same macrotask-flush pattern as runPrompt.test.ts's
		// concurrency backstop test.
		await new Promise((resolve) => setImmediate(resolve));

		const { openFillModal: openFillModal2, calls: calls2 } = fakeModal(new Map());
		await copyPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			file,
			openFillModal: openFillModal2,
		});

		// The second call never even opened its fill modal — it was rejected
		// by the inFlight guard before reaching that point.
		expect(calls2).toHaveLength(0);
		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(true);
		expect(writeTextMock()).not.toHaveBeenCalled();

		resolveFirstModal(new Map([['a', 'X']]));
		await firstCopy;
		expect(writeTextMock()).toHaveBeenCalledTimes(1);

		// Guard released after the first call's finally block — a third Copy
		// on the same note now succeeds without the "already in progress" Notice.
		Notice.instances = [];
		const { openFillModal: openFillModal3 } = fakeModal(new Map([['a', 'Y']]));
		await copyPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			file,
			openFillModal: openFillModal3,
		});
		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(false);
		expect(writeTextMock()).toHaveBeenCalledTimes(2);
	});

	it('WR-04: the concurrency guard is also released after a cancelled Copy, letting an immediate second Copy through', async () => {
		const { app, storage } = makeApp();
		const body = '{{a}}';
		const file = await seedPromptNote(storage, app, body);

		const { openFillModal: cancelModal } = fakeModal(undefined);
		await copyPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			file,
			openFillModal: cancelModal,
		});
		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(false);

		const { openFillModal: confirmModal } = fakeModal(new Map([['a', 'X']]));
		await copyPrompt({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			file,
			openFillModal: confirmModal,
		});
		expect(Notice.instances.some((n) => n.message.includes('already in progress'))).toBe(false);
		expect(writeTextMock()).toHaveBeenCalledTimes(1);
	});
});
