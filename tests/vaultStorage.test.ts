import type { App as ObsidianApp } from 'obsidian';
import { VaultStorage } from '../src/storage/vaultStorage';
import { buildPromptFrontmatter } from '../src/storage/frontmatterSchema';
import { App, splitFrontmatter } from './__mocks__/obsidian';

// `window.moment` is bundled globally by Obsidian at runtime (Pitfall 4);
// stub it here since Jest's node test environment has no `window`.
beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => '2026-07-23' }),
	};
});

function makeStorage(): { app: App; storage: VaultStorage } {
	const app = new App();
	// Hand-rolled mock App is a narrower structural stand-in for the real
	// obsidian App (RESEARCH.md Validation Architecture) — cast at the
	// VaultStorage boundary, the one place that declares the real type.
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

describe('VaultStorage.ensureFolder (04-08 gap closure, G-04-1)', () => {
	it('resolves without throwing when the folder exists on disk but is hidden from the vault index (cold-start repro)', async () => {
		const { app, storage } = makeStorage();
		const folder = 'Agentes de IA';

		// The folder genuinely exists (createFolder() called directly, not via
		// ensureFolder()), then hidden from the index — modeling a cold start
		// where the on-disk folder predates the vault's file index catching up.
		await app.vault.createFolder(folder);
		app.vault.hideFromIndex(folder);

		await expect(storage.ensureFolder(folder)).resolves.toBeUndefined();
		expect(await app.vault.adapter.exists(folder)).toBe(true);
	});

	it('rejects, propagating the original error, when createFolder fails for a reason the adapter cannot justify', async () => {
		const { app, storage } = makeStorage();
		const folder = 'Agentes de IA/permission-denied';

		const createFolderSpy = jest
			.spyOn(app.vault, 'createFolder')
			.mockRejectedValueOnce(new Error('EPERM: permission denied'));

		await expect(storage.ensureFolder(folder)).rejects.toThrow('EPERM: permission denied');
		expect(await app.vault.adapter.exists(folder)).toBe(false);

		createFolderSpy.mockRestore();
	});
});

describe('VaultStorage.createNote', () => {
	it('round-trips a large (>2KB) body byte-identically through create -> read (success criterion 3)', async () => {
		const { app, storage } = makeStorage();
		const largeBody = 'x'.repeat(3000) + '\nline two\n' + 'y'.repeat(1000);

		const file = await storage.createNote('Agentes de IA/Studio', 'large-note', largeBody, buildPromptFrontmatter);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toBe(largeBody);
		expect(body.length).toBeGreaterThan(2000);
	});

	it('throws instead of silently overwriting when a note already exists at the target path', async () => {
		const { storage } = makeStorage();
		await storage.createNote('Agentes de IA/Studio', 'dup-note', 'first', buildPromptFrontmatter);

		await expect(
			storage.createNote('Agentes de IA/Studio', 'dup-note', 'second', buildPromptFrontmatter)
		).rejects.toThrow();
	});

	it('round-trips a colon-bearing alias with Properties intact (threat T-01-02)', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'colon-note', 'body', () => ({
			...buildPromptFrontmatter(),
			aliases: ['Prompt: Resumo de Reunião'],
		}));

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.aliases).toEqual(['Prompt: Resumo de Reunião']);
		// The raw text must contain the auto-quoted, colon-safe form — never a
		// bare unquoted colon that would silently break YAML parsing (Pitfall 5).
		expect(raw).toContain('"Prompt: Resumo de Reunião"');
	});

	it('creates the parent folder automatically when it does not exist yet', async () => {
		const { app, storage } = makeStorage();
		expect(app.vault.getAbstractFileByPath('Agentes de IA/Studio')).toBeNull();

		await storage.createNote('Agentes de IA/Studio', 'folder-guard-note', 'body', buildPromptFrontmatter);

		expect(app.vault.getAbstractFileByPath('Agentes de IA/Studio')).not.toBeNull();
	});

	it('writes a Properties object with type/tags/aliases/created/updated and no platform key', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'schema-note', 'body', buildPromptFrontmatter);

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.type).toBe('prompt');
		expect(frontmatter.tags).toEqual([]);
		expect(frontmatter.aliases).toEqual([]);
		expect(frontmatter.created).toBe('2026-07-23');
		expect(frontmatter.updated).toBe('2026-07-23');
		expect('platform' in frontmatter).toBe(false);
	});

	it('rolls back the created file when processFrontMatter throws, so a retry at the same path succeeds (CR-01)', async () => {
		const { app, storage } = makeStorage();
		const path = 'Agentes de IA/Studio/rollback-note.md';

		const processFrontMatterSpy = jest
			.spyOn(app.fileManager, 'processFrontMatter')
			.mockRejectedValueOnce(new Error('simulated YAMLParseError'));

		await expect(
			storage.createNote('Agentes de IA/Studio', 'rollback-note', 'body', buildPromptFrontmatter)
		).rejects.toThrow('simulated YAMLParseError');

		expect(app.vault.getAbstractFileByPath(path)).toBeNull();

		processFrontMatterSpy.mockRestore();

		const file = await storage.createNote('Agentes de IA/Studio', 'rollback-note', 'retry body', buildPromptFrontmatter);
		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toBe('retry body');
	});
});

describe('VaultStorage.editContent', () => {
	it('passes the current (non-stale) content to fn and persists its returned value (WR-03)', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'edit-note', 'original body', buildPromptFrontmatter);

		let receivedContent = '';
		await storage.editContent(file, (data) => {
			receivedContent = data;
			return data.replace('original body', 'updated body');
		});

		expect(receivedContent).toContain('original body');

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toBe('updated body');
	});
});

describe('VaultStorage.updateFrontMatter', () => {
	it('edits an already-existing note via the processFrontMatter chokepoint, never a direct write method', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'existing-note', 'body', buildPromptFrontmatter);

		const processFrontMatterSpy = jest.spyOn(app.fileManager, 'processFrontMatter');

		await storage.updateFrontMatter(file, (fm) => {
			fm.category = 'Geral';
		});

		expect(processFrontMatterSpy).toHaveBeenCalledWith(file, expect.any(Function));

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.category).toBe('Geral');

		processFrontMatterSpy.mockRestore();
	});
});

describe('VaultStorage.updateFrontMatter — variaveis (D-05/D-07/D-08/D-09)', () => {
	it('round-trips fm.variaveis as a YAML list block through the chokepoint', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'variaveis-note', 'body', buildPromptFrontmatter);

		await storage.updateFrontMatter(file, (fm) => {
			fm.variaveis = ['cliente', 'tom de voz'];
		});

		const raw = await app.vault.read(file);
		// Assert the raw block-list serialization itself, not just the
		// reparsed value — this proves Obsidian's real Properties panel would
		// see a List type (`- item` lines), not a comma string.
		expect(raw).toContain('  - cliente');
		expect(raw).toContain('  - tom de voz');

		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.variaveis).toEqual(['cliente', 'tom de voz']);
	});

	it('round-trips an empty variaveis list without breaking parse or dropping neighboring Properties', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote(
			'Agentes de IA/Studio',
			'variaveis-empty-note',
			'body',
			buildPromptFrontmatter
		);

		await storage.updateFrontMatter(file, (fm) => {
			fm.variaveis = [];
		});

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.variaveis).toEqual([]);
		expect(frontmatter.type).toBe('prompt');
		expect(frontmatter.tags).toEqual([]);
		expect(frontmatter.category).toBe('Geral');
	});

	it('overwrites variaveis in full — obsolete/hand-edited names never survive a new write (D-07)', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote(
			'Agentes de IA/Studio',
			'variaveis-overwrite-note',
			'body',
			buildPromptFrontmatter
		);

		await storage.updateFrontMatter(file, (fm) => {
			fm.variaveis = ['obsoleto', 'editado à mão'];
		});

		await storage.updateFrontMatter(file, (fm) => {
			fm.variaveis = ['cliente'];
		});

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.variaveis).toEqual(['cliente']);
		expect(frontmatter.variaveis).not.toContain('obsoleto');
		expect(frontmatter.variaveis).not.toContain('editado à mão');
	});

	it('preserves neighboring Properties and the note body byte-identically across variaveis writes', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'variaveis-neighbors-note', 'original body', () => ({
			...buildPromptFrontmatter(),
			llm_provider: 'anthropic',
			llm_model: 'claude-sonnet-4-5',
		}));

		await storage.updateFrontMatter(file, (fm) => {
			fm.variaveis = ['cliente', 'tom de voz'];
		});

		const raw = await app.vault.read(file);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(frontmatter.llm_provider).toBe('anthropic');
		expect(frontmatter.llm_model).toBe('claude-sonnet-4-5');
		expect(frontmatter.category).toBe('Geral');
		expect(frontmatter.tags).toEqual([]);
		expect(body).toBe('original body');
	});
});

describe('VaultStorage.editBodyAndFrontMatter (D-16)', () => {
	it('writes body and frontmatter mutations in a single Vault.process() call', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'atomic-note', 'original body', buildPromptFrontmatter);

		const countBefore = app.vault.processCallCount;

		await storage.editBodyAndFrontMatter(
			file,
			(body) => body.replace('original body', 'novo corpo'),
			(fm) => {
				fm.updated = '2026-07-27';
			}
		);

		expect(app.vault.processCallCount - countBefore).toBe(1);

		const raw = await app.vault.read(file);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(body).toBe('novo corpo');
		expect(frontmatter.updated).toBe('2026-07-27');
		expect(frontmatter.type).toBe('prompt');
	});

	it('passes editBody the note body WITHOUT the frontmatter block or its delimiters', async () => {
		const { storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'body-only-note', 'plain body text', buildPromptFrontmatter);

		let received = '';
		await storage.editBodyAndFrontMatter(
			file,
			(body) => {
				received = body;
				return body;
			},
			() => {
				/* no frontmatter mutation */
			}
		);

		expect(received).toBe('plain body text');
		expect(received).not.toContain('---');
	});

	it('mutateFrontMatter receives already-parsed keys and adding one preserves the preexisting ones', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'preserve-note', 'body', buildPromptFrontmatter);

		await storage.editBodyAndFrontMatter(
			file,
			(body) => body,
			(fm) => {
				fm.updated = '2026-07-27';
			}
		);

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.type).toBe('prompt');
		expect(frontmatter.tags).toEqual([]);
		expect(frontmatter.updated).toBe('2026-07-27');
	});

	it('round-trips a colon-bearing frontmatter value written through editBodyAndFrontMatter (T-01-02/T-06-02)', async () => {
		const { app, storage } = makeStorage();
		const file = await storage.createNote('Agentes de IA/Studio', 'colon-atomic-note', 'body', buildPromptFrontmatter);

		await storage.editBodyAndFrontMatter(
			file,
			(body) => body,
			(fm) => {
				fm.descricao = 'Agente: revisor de texto';
			}
		);

		const raw = await app.vault.read(file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.descricao).toBe('Agente: revisor de texto');
		expect(raw).toContain('"Agente: revisor de texto"');
	});

	it('wraps a note with no existing frontmatter block in a new well-formed --- block, preserving the original body', async () => {
		const { app, storage } = makeStorage();
		const file = await app.vault.create('Agentes de IA/Studio/no-frontmatter-note.md', 'corpo sem frontmatter');

		await storage.editBodyAndFrontMatter(
			file,
			(body) => body,
			(fm) => {
				fm.updated = '2026-07-27';
			}
		);

		const raw = await app.vault.read(file);
		expect(raw.startsWith('---\n')).toBe(true);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(frontmatter.updated).toBe('2026-07-27');
		expect(body).toBe('corpo sem frontmatter');
	});

	it('does not truncate a body containing a literal "---" line in the middle (T-06-08)', async () => {
		const { app, storage } = makeStorage();
		const bodyWithDashes = 'first line\n---\nsecond line';
		const file = await storage.createNote('Agentes de IA/Studio', 'dashes-note', bodyWithDashes, buildPromptFrontmatter);

		await storage.editBodyAndFrontMatter(
			file,
			(body) => body,
			() => {
				/* no frontmatter mutation */
			}
		);

		const raw = await app.vault.read(file);
		const { body } = splitFrontmatter(raw);
		expect(body).toBe(bodyWithDashes);
	});
});
