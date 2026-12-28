import type { App as ObsidianApp } from 'obsidian';
import { createChangelogRecorder, CHANGELOG_DEBOUNCE_MS } from '../src/changelog/changelogListener';
import { VaultStorage } from '../src/storage/vaultStorage';
import { generateAgentBody, replaceSectionContent, closeAnchor } from '../src/agents/agentAnchors';
import { App, Notice, splitFrontmatter } from './__mocks__/obsidian';

// `window.moment` is bundled globally by Obsidian at runtime (Pitfall 4);
// stub it here since Jest's node test environment has no `window`. The
// stub inspects the format string it's called with (per 06-05-PLAN.md's
// Task 1 instruction) so the entry timestamp ('YYYY-MM-DD HH:mm') and the
// `updated` Property ('YYYY-MM-DD') never collide on the same fake value.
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

function makeApp(): { app: App; storage: VaultStorage } {
	const app = new App();
	// Hand-rolled mock App is a narrower structural stand-in for the real
	// obsidian App (RESEARCH.md Validation Architecture) — cast at the
	// VaultStorage boundary, same convention as vaultStorage.test.ts/runPrompt.test.ts.
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

/** Builds a full raw agent note: frontmatter block + the D-06/D-07 anchored skeleton body. */
function makeRaw(overrides: { platform?: string; systemPrompt?: string } = {}): string {
	const platform = overrides.platform ?? 'claude-code';
	const fmBlock = `---\ntype: agent\nplatform: ${platform}\ndescricao: test agent\ncreated: 2026-07-26\nupdated: 2026-07-26\n---\n`;
	let body = generateAgentBody();
	if (overrides.systemPrompt !== undefined) {
		body = replaceSectionContent(body, 'system-prompt', overrides.systemPrompt);
	}
	return fmBlock + body;
}

/** Removes every full line equal to `line` — used to simulate a hand-broken anchor (D-08). */
function stripLine(raw: string, line: string): string {
	return raw
		.split('\n')
		.filter((l) => l !== line)
		.join('\n');
}

/** Flushes a handful of microtask ticks — enough for the read → parse → write chain (no real timers involved) to settle. */
async function flushMicrotasks(): Promise<void> {
	for (let i = 0; i < 5; i++) {
		await Promise.resolve();
	}
}

describe('CHANGELOG_DEBOUNCE_MS', () => {
	it('is 4000ms (D-10, Claude discretion locked in 06-05-PLAN.md)', () => {
		expect(CHANGELOG_DEBOUNCE_MS).toBe(4000);
	});
});

describe('changelogListener — handleSettled', () => {
	it('seeds the snapshot silently on the first settled observation, without writing (silent seeding)', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create('Agentes de IA/Studio/seed-note.md', makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);

		expect(app.vault.processCallCount).toBe(before);
	});

	it('a second settled observation with no change makes no write', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create('Agentes de IA/Studio/no-change-note.md', makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file); // nothing changed since seeding

		expect(app.vault.processCallCount).toBe(before);
	});

	it('writes exactly once when the System Prompt changes — entry names "System Prompt", updated is rewritten, and a subsequent unchanged call converges (D-11 layer 2, D-16)', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/system-prompt-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Você é um assistente útil.' }));

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);

		expect(app.vault.processCallCount).toBe(before + 1);

		const raw = await app.vault.read(file);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(body).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(frontmatter.updated).toBe(FAKE_DATE);

		// D-11 layer 2: calling again without touching the file must not write a second time.
		const afterFirstWrite = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(afterFirstWrite);
	});

	it('writes exactly once when only the platform Property changes — entry names "Property platform"', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/platform-note.md';
		const file = await app.vault.create(path, makeRaw({ platform: 'claude-code' }));
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ platform: 'gemini-gem' }));

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);

		expect(app.vault.processCallCount).toBe(before + 1);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain(`- ${FAKE_DATETIME} — Property platform`);
	});

	it('D-11 layer 1: a second call while the same path write is still in flight returns immediately, without a second read or write', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/inflight-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Mudança real.' }));

		const originalEdit = storage.editBodyAndFrontMatter.bind(storage);
		let releaseWrite!: () => void;
		const writeGate = new Promise<void>((resolve) => {
			releaseWrite = resolve;
		});
		let signalReached!: () => void;
		const reachedGate = new Promise<void>((resolve) => {
			signalReached = resolve;
		});
		jest
			.spyOn(storage, 'editBodyAndFrontMatter')
			.mockImplementation((...args: Parameters<typeof originalEdit>) => {
				signalReached();
				return writeGate.then(() => originalEdit(...args));
			});

		const readSpy = jest.spyOn(app.vault, 'read');
		const firstCall = recorder.handleSettled(file);
		await reachedGate; // inFlight now holds the path; the write itself is gated

		const readCallsDuringFirstWrite = readSpy.mock.calls.length;
		await recorder.handleSettled(file); // must return immediately: no read, no Notice
		expect(readSpy.mock.calls.length).toBe(readCallsDuringFirstWrite);
		expect(Notice.instances.length).toBe(0);

		releaseWrite();
		await firstCall;
	});

	it('a broken changelog closing anchor: no write, exactly one Notice naming the marker, no repeat Notice while still broken, and a fresh Notice after recovery + a later new break', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/broken-anchor-note.md';
		const brokenRaw = stripLine(makeRaw(), closeAnchor('changelog'));
		const file = await app.vault.create(path, brokenRaw);
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(before);
		expect(Notice.instances.length).toBe(1);
		expect(Notice.instances[0]?.message).toContain(closeAnchor('changelog'));

		// Still broken — must NOT repeat the Notice.
		await recorder.handleSettled(file);
		expect(Notice.instances.length).toBe(1);

		// Restore the anchor (simulating a hand fix) — first successful parse
		// after a run of failures has no prior snapshot, so it seeds silently.
		await app.vault.process(file, () => makeRaw());
		Notice.instances = [];
		const beforeSeed = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(beforeSeed);
		expect(Notice.instances.length).toBe(0);

		// A real, successful cycle.
		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Depois do reparo.' }));
		const beforeWrite = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(beforeWrite + 1);
		expect(Notice.instances.length).toBe(0);

		// Break it again — the warned-set entry was cleared on the earlier
		// successful parse, so a fresh break emits a Notice again.
		const rawNow = await app.vault.read(file);
		await app.vault.process(file, () => stripLine(rawNow, closeAnchor('changelog')));
		await recorder.handleSettled(file);
		expect(Notice.instances.length).toBe(1);
	});

	it('D-11 layer 1 (WR-02): a second call during the READ phase of the same path is discarded, and exactly one entry is written', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/wr02-read-window-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Mudança durante a leitura.' }));

		let releaseRead!: () => void;
		const readGate = new Promise<void>((resolve) => {
			releaseRead = resolve;
		});
		let signalReached!: () => void;
		const reachedGate = new Promise<void>((resolve) => {
			signalReached = resolve;
		});
		const originalRead = app.vault.read.bind(app.vault);
		jest.spyOn(app.vault, 'read').mockImplementation((...args: Parameters<typeof originalRead>) => {
			signalReached();
			return readGate.then(() => originalRead(...args));
		});

		const firstCall = recorder.handleSettled(file);
		await reachedGate; // first call is now blocked inside app.vault.read()

		const readCallsDuringFirstRead = (app.vault.read as jest.Mock).mock.calls.length;
		await recorder.handleSettled(file); // must resolve immediately: no second read
		expect((app.vault.read as jest.Mock).mock.calls.length).toBe(readCallsDuringFirstRead);

		releaseRead();
		await firstCall;

		const raw = await app.vault.read.call(app.vault, file);
		const { body } = splitFrontmatter(raw);
		const entryLines = body.split('\n').filter((line) => line.startsWith('- '));
		expect(entryLines).toHaveLength(1);
	});

	it('a write rejection releases inFlight and leaves the snapshot unchanged (retried on the next settle, not corrupted)', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/rejection-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Primeira mudança.' }));

		jest.spyOn(storage, 'editBodyAndFrontMatter').mockRejectedValueOnce(new Error('simulated write failure'));

		await expect(recorder.handleSettled(file)).rejects.toThrow('simulated write failure');

		jest.restoreAllMocks(); // restore the real implementation for the retry below

		// inFlight was released, and the snapshot still reflects the PRE-change
		// baseline (the failed write never advanced it) — so the very same
		// diff is detected again and a write is attempted (and now succeeds).
		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(before + 1);
	});
});

describe('changelogListener — schedule / flushPending', () => {
	it('flushPending immediately fires a pending debounced call, without waiting for the real timer', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/flush-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Agendado via schedule().' }));

		const beforeSchedule = app.vault.processCallCount;
		recorder.schedule(file);
		// Nothing should have run yet — schedule() only arms the debouncer.
		expect(app.vault.processCallCount).toBe(beforeSchedule);

		recorder.flushPending();
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(beforeSchedule + 1);
	});

	it('flushPending is a no-op when nothing is pending', () => {
		const { app, storage } = makeApp();
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		const before = app.vault.processCallCount;
		expect(() => recorder.flushPending()).not.toThrow();
		expect(app.vault.processCallCount).toBe(before);
	});
});

describe('changelogListener — forgetPath', () => {
	it('cancels the pending debouncer for that path — a later flushPending() no-ops', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/forget-debounce-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Mudança pendente.' }));
		recorder.schedule(file);

		recorder.forgetPath(path);

		const before = app.vault.processCallCount;
		recorder.flushPending();
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(before);
	});

	it('clears the snapshot for that path — a later settled observation re-seeds silently instead of diffing against the old baseline', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/forget-snapshot-note.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		recorder.forgetPath(path);

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Nova baseline pós-forget.' }));

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file); // treated as a brand-new path: seeds silently
		expect(app.vault.processCallCount).toBe(before);
	});

	it('clears the anchor-warning suppression for that path', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/forget-warn-note.md';
		const brokenRaw = stripLine(makeRaw(), closeAnchor('changelog'));
		const file = await app.vault.create(path, brokenRaw);
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file);
		expect(Notice.instances.length).toBe(1);

		await recorder.handleSettled(file);
		expect(Notice.instances.length).toBe(1); // suppressed while still broken

		recorder.forgetPath(path);
		await recorder.handleSettled(file); // still broken, but the warning registry was cleared
		expect(Notice.instances.length).toBe(2);
	});
});

describe('changelogListener — renamePath', () => {
	it('drains the pending debounced call and writes to the NEW path (case 1 of 06-09-PLAN.md)', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/rename-drain-note.md';
		const newPath = 'Agentes de IA/Studio/rename-drain-note-renamed.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Mudança dentro da janela de debounce.' }));
		recorder.schedule(file); // debounce armed, nothing has run yet

		await app.vault.rename(file, newPath); // Obsidian mutates TFile.path in place

		const before = app.vault.processCallCount;
		recorder.renamePath(path, file);
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(before + 1);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(app.vault.getAbstractFileByPath(path)).toBeNull();
	});

	it('migrates the snapshot even with nothing pending — the first edit after a bare rename produces an entry (case 2 of 06-09-PLAN.md)', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/rename-easy-note.md';
		const newPath = 'Agentes de IA/Studio/rename-easy-note-renamed.md';
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file); // seeds

		await app.vault.rename(file, newPath); // no edit in between
		recorder.renamePath(path, file);

		await app.vault.process(file, () => makeRaw({ systemPrompt: 'Primeira edição pós-rename.' }));

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);

		expect(app.vault.processCallCount).toBe(before + 1);
	});

	it('migrates the anchor-warning suppression — no duplicate Notice after a rename (case 3 of 06-09-PLAN.md)', async () => {
		const { app, storage } = makeApp();
		const path = 'Agentes de IA/Studio/rename-warned-note.md';
		const newPath = 'Agentes de IA/Studio/rename-warned-note-renamed.md';
		const brokenRaw = stripLine(makeRaw(), closeAnchor('changelog'));
		const file = await app.vault.create(path, brokenRaw);
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		await recorder.handleSettled(file);
		expect(Notice.instances.length).toBe(1);

		await recorder.handleSettled(file);
		expect(Notice.instances.length).toBe(1); // suppressed while still broken

		await app.vault.rename(file, newPath);
		recorder.renamePath(path, file);

		await recorder.handleSettled(file); // still broken, but the suppression followed the note
		expect(Notice.instances.length).toBe(1);
	});

	it('is a no-op for a path with no debouncer, snapshot, or warning registered (case 4 of 06-09-PLAN.md)', async () => {
		const { app, storage } = makeApp();
		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });
		const file = await app.vault.create('Agentes de IA/Studio/rename-empty-note.md', makeRaw());

		const before = app.vault.processCallCount;
		expect(() => recorder.renamePath('caminho/que/nunca/existiu.md', file)).not.toThrow();
		await flushMicrotasks();

		expect(app.vault.processCallCount).toBe(before);
		expect(Notice.instances.length).toBe(0);
	});
});
