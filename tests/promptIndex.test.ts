import type { App as ObsidianApp, TFile as ObsidianTFile } from 'obsidian';
import { PromptIndex } from '../src/search/promptIndex';
import { App, TFile as MockTFile } from './__mocks__/obsidian';

/**
 * PromptIndex is pure logic over the mocked Vault/MetadataCache surface
 * (RESEARCH.md Validation Architecture) — `PromptSearchModal` itself is not
 * unit-tested here, same treatment already given to `ProviderModelModal`.
 */

function makeIndex(app: App): PromptIndex {
	return new PromptIndex(app as unknown as ObsidianApp);
}

/**
 * Seeds one note: writes `---\ntype: <frontmatter.type>\n---\n<body>` to the
 * mock vault (so `splitRaw`/`extractPromptBody`/`extractResponseText` see a
 * real frontmatter delimiter) and separately registers `frontmatter` on the
 * mock `MetadataCache` — `PromptIndex` reads tags/aliases/category/type
 * exclusively via `getFileCache()`, never by parsing the raw frontmatter
 * block itself.
 */
async function seedNote(
	app: App,
	path: string,
	body: string,
	frontmatter: Record<string, unknown>,
	mtime?: number
): Promise<void> {
	await app.vault.create(path, `---\ntype: ${String(frontmatter.type)}\n---\n${body}`);
	app.metadataCache.setFileCache(path, { frontmatter });
	if (mtime !== undefined) {
		app.vault.setMtime(path, mtime);
	}
}

describe('PromptIndex', () => {
	it('buildInitial() includes only type: prompt notes and ignores type: agent notes', async () => {
		const app = new App();
		await seedNote(app, 'Prompt A.md', 'Summarize this text.', { type: 'prompt', tags: [], aliases: [] }, 1);
		await seedNote(app, 'Agent A.md', 'Some agent definition.', { type: 'agent' }, 2);

		const index = makeIndex(app);
		await index.buildInitial();

		const results = index.search('');
		expect(results).toHaveLength(1);
		expect(results[0]?.path).toBe('Prompt A.md');
	});

	it('finds matches in title, body, tags, aliases, and the ## Response section (D-07)', async () => {
		const app = new App();
		await seedNote(app, 'Zebrafinch.md', 'Plain body text.', { type: 'prompt', tags: [], aliases: [] }, 1);
		await seedNote(
			app,
			'body-match.md',
			'Zebrafinch is mentioned in the body.',
			{ type: 'prompt', tags: [], aliases: [] },
			2
		);
		await seedNote(app, 'tag-match.md', 'Plain body text.', { type: 'prompt', tags: ['zebrafinch'], aliases: [] }, 3);
		await seedNote(
			app,
			'alias-match.md',
			'Plain body text.',
			{ type: 'prompt', tags: [], aliases: ['zebrafinch'] },
			4
		);
		await seedNote(
			app,
			'response-match.md',
			'Plain body text.\n\n## Response\n\n### OpenAI / m — 2026-07-01 10:00\n\nZebrafinch is the answer.',
			{ type: 'prompt', tags: [], aliases: [] },
			5
		);
		await seedNote(
			app,
			'no-match.md',
			'Completely unrelated filler content, aaa bbb ccc ddd.',
			{ type: 'prompt', tags: [], aliases: [] },
			6
		);

		const index = makeIndex(app);
		await index.buildInitial();

		const paths = index.search('zebrafinch').map((r) => r.path);
		expect(paths).toEqual(
			expect.arrayContaining([
				'Zebrafinch.md',
				'body-match.md',
				'tag-match.md',
				'alias-match.md',
				'response-match.md',
			])
		);
		expect(paths).not.toContain('no-match.md');
	});

	it('an empty (or whitespace-only) query returns all docs ordered by mtime desc (D-11), stable across repeated calls', async () => {
		const app = new App();
		await seedNote(app, 'oldest.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 100);
		await seedNote(app, 'newest.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 300);
		await seedNote(app, 'middle.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 200);

		const index = makeIndex(app);
		await index.buildInitial();

		const expected = ['newest.md', 'middle.md', 'oldest.md'];
		expect(index.search('').map((r) => r.path)).toEqual(expected);
		expect(index.search('   ').map((r) => r.path)).toEqual(expected);
		// Repeat call again with the exact same input — must be identical (edge:ordering, backstop).
		expect(index.search('').map((r) => r.path)).toEqual(expected);
	});

	it('equal-mtime docs tie-break deterministically by path across repeated calls (edge:ordering backstop)', async () => {
		const app = new App();
		await seedNote(app, 'b-note.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 50);
		await seedNote(app, 'a-note.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 50);

		const index = makeIndex(app);
		await index.buildInitial();

		const expected = ['a-note.md', 'b-note.md'];
		expect(index.search('').map((r) => r.path)).toEqual(expected);
		expect(index.search('').map((r) => r.path)).toEqual(expected);
	});

	it('a vault with zero prompt notes produces an empty list without throwing', async () => {
		const app = new App();

		const index = makeIndex(app);
		await expect(index.buildInitial()).resolves.toBeUndefined();
		expect(index.search('')).toEqual([]);
		expect(index.search('anything')).toEqual([]);
	});

	it('two distinct notes with identical title/content produce two separate matches, keyed by path — never merged/deduped', async () => {
		const app = new App();
		await seedNote(app, 'folder-a/Duplicate.md', 'Same body text.', { type: 'prompt', tags: [], aliases: [] }, 1);
		await seedNote(app, 'folder-b/Duplicate.md', 'Same body text.', { type: 'prompt', tags: [], aliases: [] }, 2);

		const index = makeIndex(app);
		await index.buildInitial();

		const results = index.search('');
		expect(results).toHaveLength(2);
		const paths = results.map((r) => r.path).sort();
		expect(paths).toEqual(['folder-a/Duplicate.md', 'folder-b/Duplicate.md']);
	});

	/**
	 * Plan 04-03 — exact #tag/cat: filtering (PROMPT-02 criterion 2), applied
	 * BEFORE Fuse, combined with free text on the remaining candidates.
	 */
	describe('#tag / cat: exact filtering (Plan 04-03)', () => {
		it('search("#foo") returns only docs whose tags[] contains "foo" (case-insensitive doc side), ordered by mtime desc', async () => {
			const app = new App();
			await seedNote(app, 'has-foo-old.md', 'x', { type: 'prompt', tags: ['Foo'], aliases: [] }, 100);
			await seedNote(app, 'has-foo-new.md', 'x', { type: 'prompt', tags: ['foo', 'bar'], aliases: [] }, 300);
			await seedNote(app, 'no-foo.md', 'x', { type: 'prompt', tags: ['bar'], aliases: [] }, 200);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('#foo').map((r) => r.path)).toEqual(['has-foo-new.md', 'has-foo-old.md']);
		});

		it('search("cat:geral") returns only docs whose category === "geral" (case-insensitive), ordered by mtime desc', async () => {
			const app = new App();
			await seedNote(app, 'geral-old.md', 'x', { type: 'prompt', tags: [], aliases: [], category: 'Geral' }, 100);
			await seedNote(app, 'geral-new.md', 'x', { type: 'prompt', tags: [], aliases: [], category: 'geral' }, 300);
			await seedNote(app, 'other-cat.md', 'x', { type: 'prompt', tags: [], aliases: [], category: 'Trabalho' }, 200);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('cat:geral').map((r) => r.path)).toEqual(['geral-new.md', 'geral-old.md']);
		});

		it('search("#foo cat:bar termo") filters by tag AND category, then runs Fuse over "termo" on the remaining candidates only', async () => {
			const app = new App();
			await seedNote(
				app,
				'matches-all.md',
				'This mentions termo in the body.',
				{ type: 'prompt', tags: ['foo'], aliases: [], category: 'bar' },
				1
			);
			await seedNote(
				app,
				'wrong-text.md',
				'Nothing relevant here at all.',
				{ type: 'prompt', tags: ['foo'], aliases: [], category: 'bar' },
				2
			);
			await seedNote(
				app,
				'wrong-filter.md',
				'This also mentions termo in the body.',
				{ type: 'prompt', tags: ['other'], aliases: [], category: 'bar' },
				3
			);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('#foo cat:bar termo').map((r) => r.path)).toEqual(['matches-all.md']);
		});

		it('search("#tagInexistente") returns [] — a non-matching filter restricts to nothing, never falls back to "all docs" (edge:empty)', async () => {
			const app = new App();
			await seedNote(app, 'has-other-tag.md', 'x', { type: 'prompt', tags: ['real'], aliases: [] }, 1);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('#tagInexistente')).toEqual([]);
		});

		it('search("cat:naoexiste") returns [] for a non-matching category filter', async () => {
			const app = new App();
			await seedNote(app, 'has-other-cat.md', 'x', { type: 'prompt', tags: [], aliases: [], category: 'Geral' }, 1);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('cat:naoexiste')).toEqual([]);
		});

		it('search("#Foo") matches a doc tagged "foo" — tag comparison is case-insensitive on both query and doc side (edge:encoding)', async () => {
			const app = new App();
			await seedNote(app, 'lowercase-tag.md', 'x', { type: 'prompt', tags: ['foo'], aliases: [] }, 1);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('#Foo').map((r) => r.path)).toEqual(['lowercase-tag.md']);
		});

		it('a scoped Fuse search over filtered candidates still matches a term inside a tags: string[] value (validates A2)', async () => {
			const app = new App();
			await seedNote(
				app,
				'candidate-with-second-tag.md',
				'Plain body text.',
				{ type: 'prompt', tags: ['bar', 'zebrafinch'], aliases: [], category: 'geral' },
				1
			);
			await seedNote(
				app,
				'wrong-category.md',
				'Plain body text.',
				{ type: 'prompt', tags: ['bar', 'zebrafinch'], aliases: [], category: 'outra' },
				2
			);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('cat:geral zebrafinch').map((r) => r.path)).toEqual(['candidate-with-second-tag.md']);
		});

		it('search("") is unaffected by the filter logic — still returns all docs by mtime desc (D-11 regression)', async () => {
			const app = new App();
			await seedNote(app, 'a.md', 'x', { type: 'prompt', tags: ['foo'], aliases: [], category: 'geral' }, 100);
			await seedNote(app, 'b.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 200);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('').map((r) => r.path)).toEqual(['b.md', 'a.md']);
		});
	});

	/**
	 * Plan 04-04 — incremental index maintenance (`upsert`/`remove`), the
	 * data-layer half of D-06 vault-event freshness (main.ts wires the
	 * `metadataCache.on('changed')`/`vault.on('delete'|'rename')` listeners
	 * that call these methods; this suite exercises the methods directly).
	 */
	describe('upsert() / remove() (Plan 04-04)', () => {
		it('upsert() of a brand-new type:prompt note makes it findable without a full buildInitial() rebuild', async () => {
			const app = new App();
			const index = makeIndex(app);
			await index.buildInitial();

			expect(index.search('zebrafinch')).toEqual([]);

			await seedNote(app, 'new-note.md', 'Zebrafinch is in the body.', { type: 'prompt', tags: [], aliases: [] }, 1);
			const file = app.vault.getAbstractFileByPath('new-note.md');
			await index.upsert(file as unknown as ObsidianTFile);

			expect(index.search('zebrafinch').map((r) => r.path)).toEqual(['new-note.md']);
		});

		it('upsert() ignores a non-type:prompt file (e.g. type: agent)', async () => {
			const app = new App();
			const index = makeIndex(app);
			await index.buildInitial();

			await seedNote(app, 'agent-note.md', 'Some agent definition.', { type: 'agent' }, 1);
			const file = app.vault.getAbstractFileByPath('agent-note.md');
			await index.upsert(file as unknown as ObsidianTFile);

			expect(index.search('')).toEqual([]);
		});

		it('upsert() of an already-indexed note replaces (not duplicates) its doc — exactly one result per path (edge:idempotency)', async () => {
			const app = new App();
			await seedNote(app, 'note.md', 'Original body text.', { type: 'prompt', tags: [], aliases: [] }, 1);

			const index = makeIndex(app);
			await index.buildInitial();
			expect(index.search('')).toHaveLength(1);

			// Re-index the same note (simulating repeated metadataCache 'changed' events)
			// without changing its content — three times in a row.
			const file = app.vault.getAbstractFileByPath('note.md');
			await index.upsert(file as unknown as ObsidianTFile);
			await index.upsert(file as unknown as ObsidianTFile);
			await index.upsert(file as unknown as ObsidianTFile);

			const results = index.search('');
			expect(results).toHaveLength(1);
			expect(results[0]?.path).toBe('note.md');
		});

		it('upsert() picks up edited content — an old body match stops matching, a new one starts (search() reflects the edit)', async () => {
			const app = new App();
			await seedNote(app, 'note.md', 'Zebrafinch is in the body.', { type: 'prompt', tags: [], aliases: [] }, 1);

			const index = makeIndex(app);
			await index.buildInitial();
			expect(index.search('zebrafinch').map((r) => r.path)).toEqual(['note.md']);

			await app.vault.process(app.vault.getAbstractFileByPath('note.md') as MockTFile, () =>
				'---\ntype: prompt\n---\nCompletely different content now.'
			);
			const file = app.vault.getAbstractFileByPath('note.md');
			await index.upsert(file as unknown as ObsidianTFile);

			expect(index.search('zebrafinch')).toEqual([]);
			expect(index.search('different').map((r) => r.path)).toEqual(['note.md']);
		});

		it('remove() takes a note out of both free-text and tag/category-filtered results (D-11 empty-query listing too)', async () => {
			const app = new App();
			await seedNote(app, 'to-remove.md', 'Zebrafinch text.', { type: 'prompt', tags: ['foo'], aliases: [] }, 1);
			await seedNote(app, 'to-keep.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 2);

			const index = makeIndex(app);
			await index.buildInitial();
			expect(index.search('')).toHaveLength(2);

			index.remove('to-remove.md');

			expect(index.search('').map((r) => r.path)).toEqual(['to-keep.md']);
			expect(index.search('zebrafinch')).toEqual([]);
			expect(index.search('#foo')).toEqual([]);
		});

		it('remove() of a path never indexed is a safe no-op', async () => {
			const app = new App();
			await seedNote(app, 'existing.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 1);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(() => index.remove('never-existed.md')).not.toThrow();
			expect(index.search('').map((r) => r.path)).toEqual(['existing.md']);
		});
	});

	describe('frontmatter shape hardening (04-REVIEW.md CR-01/WR-02)', () => {
		it('non-array tags/aliases (single string, comma string, null) never crash filtering — string forms are normalized like Obsidian does (CR-01)', async () => {
			const app = new App();
			// Raw Properties formats Obsidian accepts but does NOT normalize in getFileCache():
			await seedNote(app, 'single-string.md', 'x', { type: 'prompt', tags: 'foo', aliases: null }, 1);
			await seedNote(app, 'comma-string.md', 'x', { type: 'prompt', tags: 'foo, bar', aliases: 'apelido' }, 2);
			await seedNote(app, 'well-formed.md', 'x', { type: 'prompt', tags: ['foo'], aliases: [] }, 3);

			const index = makeIndex(app);
			await index.buildInitial();

			// The pre-fix behavior threw `doc.tags.map is not a function` here,
			// hanging the modal's debounced suggestion Promise for the whole vault.
			expect(() => index.search('#foo')).not.toThrow();
			expect(index.search('#foo').map((r) => r.path)).toEqual([
				'well-formed.md',
				'comma-string.md',
				'single-string.md',
			]);
			expect(index.search('#bar').map((r) => r.path)).toEqual(['comma-string.md']);
		});

		it('a non-string category (e.g. a bare number) never crashes filtering — normalized like tags/aliases (CR-01, 2026-07-24)', async () => {
			const app = new App();
			await seedNote(app, 'numeric-category.md', 'x', { type: 'prompt', tags: [], aliases: [], category: 123 }, 1);

			const index = makeIndex(app);
			await index.buildInitial();

			// The pre-fix behavior threw `doc.category.toLowerCase is not a function` here.
			expect(() => index.search('cat:123')).not.toThrow();
			expect(index.search('cat:123').map((r) => r.path)).toEqual(['numeric-category.md']);
		});

		it('an object category is indexed as its JSON text, never as "[object Object]"', async () => {
			const app = new App();
			await seedNote(app, 'object-category.md', 'x', { type: 'prompt', tags: [], aliases: [], category: { a: 1 } }, 1);

			const index = makeIndex(app);
			await index.buildInitial();

			expect(() => index.search('cat:object')).not.toThrow();
			expect(index.search('cat:object')).toEqual([]);
			expect(index.search('cat:{"a":1}').map((r) => r.path)).toEqual(['object-category.md']);
		});

		it('buildInitial() isolates a per-note read failure — remaining notes still get indexed (WR-02)', async () => {
			const app = new App();
			await seedNote(app, 'healthy.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 1);
			await seedNote(app, 'broken.md', 'x', { type: 'prompt', tags: [], aliases: [] }, 2);

			const originalCachedRead = app.vault.cachedRead.bind(app.vault);
			jest.spyOn(app.vault, 'cachedRead').mockImplementation(async (file: MockTFile) => {
				if (file.path === 'broken.md') throw new Error('simulated unreadable note');
				return originalCachedRead(file);
			});
			const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

			const index = makeIndex(app);
			await expect(index.buildInitial()).resolves.toBeUndefined();

			expect(index.search('').map((r) => r.path)).toEqual(['healthy.md']);
			expect(consoleSpy).toHaveBeenCalled();
			consoleSpy.mockRestore();
			jest.restoreAllMocks();
		});
	});
});
