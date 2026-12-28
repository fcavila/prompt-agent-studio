import type { App as ObsidianApp } from 'obsidian';
import { backfillCategory } from '../src/migrations/backfillCategory';
import { VaultStorage } from '../src/storage/vaultStorage';
import { buildPromptFrontmatter, buildAgentFrontmatter } from '../src/storage/frontmatterSchema';
import { App, TFile, splitFrontmatter } from './__mocks__/obsidian';

// `window.moment` is bundled globally by Obsidian at runtime (Pitfall 4);
// stub it here since Jest's node test environment has no `window`.
beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => '2026-07-24' }),
	};
});

function makeStorage(): { app: App; storage: VaultStorage } {
	const app = new App();
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

/**
 * Creates a note via `VaultStorage.createNote()` (so its raw text is a real
 * frontmatter block, exercised through the same chokepoint the migration
 * itself uses) AND registers the matching `MetadataCache` entry, since the
 * mock's `Vault`/`MetadataCache` are separate stores that don't auto-sync —
 * `backfillCategory`'s pre-filter reads only `metadataCache.getFileCache()`.
 */
async function makePromptNote(
	app: App,
	storage: VaultStorage,
	slug: string,
	category?: string
): Promise<string> {
	const file = await storage.createNote('Agentes de IA/Studio', slug, 'body', () => {
		const fm = buildPromptFrontmatter();
		if (category === undefined) {
			// buildPromptFrontmatter() now always sets category (D-04/D-05) — strip
			// it here to simulate a pre-Phase-4 note that predates the field.
			const { category: _drop, ...rest } = fm;
			return rest;
		}
		return { ...fm, category };
	});
	app.metadataCache.setFileCache(file.path, {
		frontmatter: { type: 'prompt', ...(category !== undefined ? { category } : {}) },
	});
	return file.path;
}

async function makeAgentNote(app: App, storage: VaultStorage, slug: string): Promise<string> {
	const file = await storage.createNote('Agentes de IA/Studio', slug, 'body', () =>
		buildAgentFrontmatter('claude-code', 'Descrição de teste')
	);
	app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent', platform: 'claude-code' } });
	return file.path;
}

describe('backfillCategory', () => {
	it('writes category "Geral" onto a type:prompt note missing category, touching no other field', async () => {
		const { app, storage } = makeStorage();
		const path = await makePromptNote(app, storage, 'old-prompt');

		const beforeFile = app.vault.getAbstractFileByPath(path);
		const beforeRaw = await app.vault.read(beforeFile as TFile);
		const before = splitFrontmatter(beforeRaw).frontmatter;
		expect(before.category).toBeUndefined();

		await backfillCategory(app as unknown as ObsidianApp, storage);

		const file = app.vault.getAbstractFileByPath(path);
		const raw = await app.vault.read(file as TFile);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.category).toBe('Geral');
		// Only `category` was added — every pre-existing field is untouched
		// (must_haves truth: "backfillCategory escreve APENAS o campo category").
		expect(frontmatter.type).toBe(before.type);
		expect(frontmatter.tags).toEqual(before.tags);
		expect(frontmatter.aliases).toEqual(before.aliases);
		expect(frontmatter.created).toBe(before.created);
		expect(frontmatter.updated).toBe(before.updated);
		expect(Object.keys(frontmatter).sort()).toEqual([...Object.keys(before), 'category'].sort());
	});

	it('is a no-op on a type:prompt note that already has category (idempotency guard)', async () => {
		const { app, storage } = makeStorage();
		const path = await makePromptNote(app, storage, 'already-categorized', 'Trabalho');

		const updateSpy = jest.spyOn(storage, 'updateFrontMatter');

		await backfillCategory(app as unknown as ObsidianApp, storage);

		expect(updateSpy).not.toHaveBeenCalled();

		const file = app.vault.getAbstractFileByPath(path);
		const raw = await app.vault.read(file as TFile);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.category).toBe('Trabalho');

		updateSpy.mockRestore();
	});

	it('ignores type:agent notes entirely', async () => {
		const { app, storage } = makeStorage();
		const path = await makeAgentNote(app, storage, 'an-agent');

		const updateSpy = jest.spyOn(storage, 'updateFrontMatter');

		await backfillCategory(app as unknown as ObsidianApp, storage);

		expect(updateSpy).not.toHaveBeenCalled();

		const file = app.vault.getAbstractFileByPath(path);
		const raw = await app.vault.read(file as TFile);
		const { frontmatter } = splitFrontmatter(raw);
		expect('category' in frontmatter).toBe(false);

		updateSpy.mockRestore();
	});

	it('a note whose processFrontMatter throws does not prevent migration of the remaining notes (Pitfall 4)', async () => {
		const { app, storage } = makeStorage();
		const failingPath = await makePromptNote(app, storage, 'corrupted-prompt');
		const okPath = await makePromptNote(app, storage, 'fine-prompt');

		const realProcessFrontMatter = app.fileManager.processFrontMatter.bind(app.fileManager);
		jest.spyOn(app.fileManager, 'processFrontMatter').mockImplementation(async (file, fn) => {
			if (file.path === failingPath) {
				throw new Error('simulated YAMLParseError');
			}
			return realProcessFrontMatter(file, fn);
		});

		await backfillCategory(app as unknown as ObsidianApp, storage);

		const okFile = app.vault.getAbstractFileByPath(okPath);
		const okRaw = await app.vault.read(okFile as TFile);
		expect(splitFrontmatter(okRaw).frontmatter.category).toBe('Geral');

		// The failing note never received the write (best-effort — no crash propagated).
		const failingFile = app.vault.getAbstractFileByPath(failingPath);
		const failingRaw = await app.vault.read(failingFile as TFile);
		expect(splitFrontmatter(failingRaw).frontmatter.category).toBeUndefined();
	});

	it('migrates a note whose cached category is null (blank Properties field) — IN-01, 04-REVIEW.md', async () => {
		const { app, storage } = makeStorage();
		// Obsidian surfaces a blanked Properties field as `category: null` in
		// getFileCache() — the pre-fix `=== undefined` pre-filter skipped these
		// notes entirely (forever, once the completion flag was set). The raw
		// note omits the key (the mock's naive YAML would round-trip a literal
		// null as the string "null"); the null lives in the metadata cache,
		// which is the only surface the pre-filter reads.
		const file = await storage.createNote('Agentes de IA/Studio', 'blank-category', 'body', () => {
			const { category: _drop, ...rest } = buildPromptFrontmatter();
			return rest;
		});
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt', category: null } });

		await backfillCategory(app as unknown as ObsidianApp, storage);

		const f = app.vault.getAbstractFileByPath(file.path);
		const raw = await app.vault.read(f as TFile);
		expect(splitFrontmatter(raw).frontmatter.category).toBe('Geral');
	});

	it("does not set any completion flag itself — that is the caller (main.ts)'s responsibility", async () => {
		const { app, storage } = makeStorage();
		const path = await makePromptNote(app, storage, 'flag-check-prompt');

		// backfillCategory's signature takes only (app, vaultStorage) — no settings
		// object is passed in, so there is no flag for it to set. This test
		// documents that contract: calling it twice in a row is safe/idempotent
		// without any caller-side guard.
		await backfillCategory(app as unknown as ObsidianApp, storage);
		await backfillCategory(app as unknown as ObsidianApp, storage);

		const file = app.vault.getAbstractFileByPath(path);
		const raw = await app.vault.read(file as TFile);
		expect(splitFrontmatter(raw).frontmatter.category).toBe('Geral');
	});
});
