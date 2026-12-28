import type { App as ObsidianApp } from 'obsidian';
import { createAgentNote } from '../src/commands/createAgentNote';
import { AgentCreationModal } from '../src/commands/AgentCreationModal';
import { appendReferenceNoticeSection, generateAgentBody, parseAgentSections } from '../src/agents/agentAnchors';
import { VaultStorage } from '../src/storage/vaultStorage';
import { slugify } from '../src/storage/slugify';
import type { AgentPlatform } from '../src/storage/frontmatterSchema';
import { App, Setting, Notice, splitFrontmatter } from './__mocks__/obsidian';

/**
 * Tracer test for the D-01..D-08 "Create Agent Note" end-to-end slice
 * (06-01-PLAN.md Task 1): `createAgentNote()` (the Modal-free orchestrator)
 * and `AgentCreationModal` (the three-field wizard), driven directly against
 * the hand-rolled Obsidian mock — same discipline as `tests/main.test.ts`
 * (`copyPrompt`) and `tests/VariableFillModal.test.ts` (Modal-driving via
 * `onChangeHandler`/`onClickHandler`).
 *
 * `window.moment` is stubbed the same way every other Phase 1-5 test file
 * stubs it (Pitfall 4) — Jest's node environment has no real `window`, and
 * `buildAgentFrontmatter()` calls `window.moment().format(...)`.
 */

const STUDIO_FOLDER = 'Agentes de IA/Studio';
const FAKE_DATE = '2026-07-26';

beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => FAKE_DATE }),
	};
});

afterEach(() => {
	Notice.instances = [];
});

function makeApp(): { app: App; storage: VaultStorage } {
	const app = new App();
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

describe('createAgentNote', () => {
	it('creates a note at folder/slug.md with full frontmatter (incl. descricao) and the D-06 anchored body', async () => {
		const { app, storage } = makeApp();

		const result = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Revisor de Código',
			platform: 'claude-code',
			description: 'Revisa PRs',
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.file.path).toBe(`${STUDIO_FOLDER}/revisor-de-codigo.md`);

		const raw = await app.vault.read(result.file);
		const { frontmatter, body } = splitFrontmatter(raw);
		expect(frontmatter.type).toBe('agent');
		expect(frontmatter.platform).toBe('claude-code');
		expect(frontmatter.descricao).toBe('Revisa PRs');
		expect(frontmatter.tags).toEqual([]);
		expect(frontmatter.aliases).toEqual([]);
		expect(frontmatter.created).toBe(FAKE_DATE);
		expect(frontmatter.updated).toBe(FAKE_DATE);

		expect(body).toBe(generateAgentBody());
		// Phase 7 (D-02, 07-02-PLAN.md): the wizard now always creates the 4th
		// (Playground) section — this list grows from three to four headings as
		// a direct, intended consequence of D-02, not a regression.
		expect(body.match(/^## .+$/gm)).toEqual(['## System Prompt', '## Exemplos', '## Changelog', '## Playground']);
	});

	it('D-17: creating with platform custom-gpt or gemini-gem writes a body with 5 sections whose reference-notice region carries the heading and warning text', async () => {
		for (const platform of ['custom-gpt', 'gemini-gem'] as const) {
			const { app, storage } = makeApp();

			const result = await createAgentNote({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				folder: STUDIO_FOLDER,
				title: `Agente ${platform}`,
				platform,
				description: 'Descrição qualquer',
			});

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			const raw = await app.vault.read(result.file);
			const { body } = splitFrontmatter(raw);
			expect(body).toBe(appendReferenceNoticeSection(generateAgentBody()));

			const parsed = parseAgentSections(body);
			expect(parsed.ok).toBe(true);
			if (!parsed.ok) return;
			expect(parsed.sections).toHaveLength(5);
			const referenceNotice = parsed.sections.find((s) => s.id === 'reference-notice');
			expect(referenceNotice?.content).toContain('## Referência');
			expect(referenceNotice?.content).toContain('apenas referência');
		}
	});

	it('D-17: the frontmatter written is the same shape for claude-code, custom-gpt, and gemini-gem — only the body composition differs', async () => {
		for (const platform of ['claude-code', 'custom-gpt', 'gemini-gem'] as const) {
			const { app, storage } = makeApp();

			const result = await createAgentNote({
				app: app as unknown as ObsidianApp,
				vaultStorage: storage,
				folder: STUDIO_FOLDER,
				title: `Frontmatter ${platform}`,
				platform,
				description: 'Mesma descrição',
			});

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			const raw = await app.vault.read(result.file);
			const { frontmatter } = splitFrontmatter(raw);
			expect(frontmatter.type).toBe('agent');
			expect(frontmatter.platform).toBe(platform);
			expect(frontmatter.descricao).toBe('Mesma descrição');
			expect(frontmatter.tags).toEqual([]);
			expect(frontmatter.aliases).toEqual([]);
		}
	});

	it('a second creation with the same title collides: no new file, a Notice names the existing path, existing note stays byte-identical', async () => {
		const { app, storage } = makeApp();

		const first = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Revisor de Código',
			platform: 'claude-code',
			description: 'Revisa PRs',
		});
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		const rawBefore = await app.vault.read(first.file);

		Notice.instances = [];
		const second = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Revisor de Código',
			platform: 'custom-gpt',
			description: 'Outra descrição',
		});

		expect(second.ok).toBe(false);
		if (second.ok) return;
		expect(second.reason).toBe('collision');
		expect(Notice.instances.some((n) => n.message.includes(first.file.path))).toBe(true);

		const rawAfter = await app.vault.read(first.file);
		expect(rawAfter).toBe(rawBefore);
	});

	it('a title that slugifies to empty returns empty-slug, fires a Notice, and never calls VaultStorage.createNote', async () => {
		const { app, storage } = makeApp();
		const createSpy = jest.spyOn(storage, 'createNote');

		const result = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: '///',
			platform: 'claude-code',
			description: '',
		});

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('empty-slug');
		expect(createSpy).not.toHaveBeenCalled();
		expect(Notice.instances).toHaveLength(1);
	});

	it('a blank descricao is written as an empty string Property, not omitted', async () => {
		const { app, storage } = makeApp();

		const result = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Sem Descrição',
			platform: 'claude-code',
			description: '',
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const raw = await app.vault.read(result.file);
		const { frontmatter } = splitFrontmatter(raw);
		expect('descricao' in frontmatter).toBe(true);
		expect(frontmatter.descricao).toBe('');
	});

	it('a descricao containing ":" survives the frontmatter round-trip without breaking the YAML block', async () => {
		const { app, storage } = makeApp();

		const result = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Com Dois Pontos',
			platform: 'claude-code',
			description: 'Agente: revisor',
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const raw = await app.vault.read(result.file);
		const { frontmatter } = splitFrontmatter(raw);
		expect(frontmatter.descricao).toBe('Agente: revisor');
	});

	it('two titles differing only by diacritics produce the same slug and the second collides instead of creating a second note', async () => {
		const { app, storage } = makeApp();

		const first = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Revisão Diária',
			platform: 'claude-code',
			description: '',
		});
		expect(first.ok).toBe(true);

		const second = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Revisao Diaria',
			platform: 'claude-code',
			description: '',
		});
		expect(second.ok).toBe(false);
		if (second.ok) return;
		expect(second.reason).toBe('collision');
	});

	// --- 06-01-PLAN.md Task 2: encoding/empty/idempotency/traversal regression battery ---

	it('a title containing an emoji produces a slug that preserves the emoji, and the note is created normally', async () => {
		const { app, storage } = makeApp();
		const title = 'Agente 🤖 Revisor';
		const expectedSlug = slugify(title);
		expect(expectedSlug).toContain('🤖');

		const result = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title,
			platform: 'claude-code',
			description: '',
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.file.path).toBe(`${STUDIO_FOLDER}/${expectedSlug}.md`);
	});

	it('idempotency: running the orchestrator twice with the same title leaves exactly one file in the folder, and the second call reports collision', async () => {
		const { app, storage } = makeApp();
		const deps = {
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title: 'Agente Idempotente',
			platform: 'claude-code' as const,
			description: '',
		};

		const first = await createAgentNote(deps);
		const second = await createAgentNote(deps);

		expect(first.ok).toBe(true);
		expect(second.ok).toBe(false);
		if (second.ok) return;
		expect(second.reason).toBe('collision');

		const filesInFolder = app.vault
			.getMarkdownFiles()
			.filter((f) => f.path.startsWith(`${STUDIO_FOLDER}/`));
		expect(filesInFolder).toHaveLength(1);
	});

	it('path traversal: a title built from "../../etc/passwd" produces a slug without ".." and the created file stays inside the Studio folder (T-01-01 regression)', async () => {
		const { app, storage } = makeApp();
		const title = '../../etc/passwd';
		const expectedSlug = slugify(title);
		expect(expectedSlug).not.toContain('..');

		const result = await createAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			folder: STUDIO_FOLDER,
			title,
			platform: 'claude-code',
			description: '',
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.file.path).toBe(`${STUDIO_FOLDER}/${expectedSlug}.md`);
		expect(result.file.path.startsWith(`${STUDIO_FOLDER}/`)).toBe(true);
		expect(result.file.path).not.toContain('..');
	});
});

describe('generateAgentBody', () => {
	it('is deterministic across calls and emits each of the six anchor lines exactly once', () => {
		const first = generateAgentBody();
		const second = generateAgentBody();
		expect(first).toBe(second);

		const anchors = [
			'<!-- pas:system-prompt -->',
			'<!-- /pas:system-prompt -->',
			'<!-- pas:exemplos -->',
			'<!-- /pas:exemplos -->',
			'<!-- pas:changelog -->',
			'<!-- /pas:changelog -->',
		];
		for (const anchor of anchors) {
			const count = first.split('\n').filter((line) => line.trim() === anchor).length;
			expect(count).toBe(1);
		}
	});
});

describe('AgentCreationModal', () => {
	function makeModal(onSubmit: (title: string, platform: AgentPlatform, descricao: string) => Promise<boolean>): AgentCreationModal {
		const app = new App();
		return new AgentCreationModal(app as unknown as ObsidianApp, onSubmit);
	}

	function fields(modal: AgentCreationModal): {
		title: Setting;
		platform: Setting;
		descricao: Setting;
		button: Setting;
	} {
		const contentEl = (modal as unknown as { contentEl: { children: unknown[] } }).contentEl;
		const settings = contentEl.children.filter((c): c is Setting => c instanceof Setting);
		return {
			title: settings[0] as Setting,
			platform: settings[1] as Setting,
			descricao: settings[2] as Setting,
			button: settings[3] as Setting,
		};
	}

	it('remains open (never clears contentEl) and keeps the entered field values when onSubmit resolves false', async () => {
		const calls: Array<{ title: string; platform: AgentPlatform; descricao: string }> = [];
		const modal = makeModal(async (title, platform, descricao) => {
			calls.push({ title, platform, descricao });
			return false;
		});

		modal.open();
		const { title, platform, descricao, button } = fields(modal);
		title.components[0]?.onChangeHandler?.('Revisor de Código');
		platform.components[0]?.onChangeHandler?.('custom-gpt');
		descricao.components[0]?.onChangeHandler?.('Revisa PRs');

		const emptySpy = jest.spyOn(modal.contentEl, 'empty');
		await button.components[0]?.onClickHandler?.();

		expect(calls).toEqual([{ title: 'Revisor de Código', platform: 'custom-gpt', descricao: 'Revisa PRs' }]);
		expect(emptySpy).not.toHaveBeenCalled();

		// Field values are still intact on the modal — submitting again reuses
		// them without the test re-typing anything.
		await button.components[0]?.onClickHandler?.();
		expect(calls[1]).toEqual({ title: 'Revisor de Código', platform: 'custom-gpt', descricao: 'Revisa PRs' });
	});

	it('closes (clears contentEl) when onSubmit resolves true', async () => {
		const modal = makeModal(async () => true);

		modal.open();
		const { title, button } = fields(modal);
		title.components[0]?.onChangeHandler?.('Qualquer Coisa');

		const emptySpy = jest.spyOn(modal.contentEl, 'empty');
		await button.components[0]?.onClickHandler?.();

		expect(emptySpy).toHaveBeenCalled();
	});
});
