import type { App as ObsidianApp } from 'obsidian';
import { adoptAgentNote } from '../src/commands/adoptAgentNote';
import { VaultStorage } from '../src/storage/vaultStorage';
import {
	AGENT_SECTION_HEADINGS,
	REQUIRED_AGENT_SECTION_IDS,
	appendReferenceNoticeSection,
	closeAnchor,
	generateAgentBody,
	openAnchor,
	parseAgentSections,
} from '../src/agents/agentAnchors';
import { createChangelogRecorder } from '../src/changelog/changelogListener';
import { App, Notice, getFrontMatterInfo, splitFrontmatter } from './__mocks__/obsidian';

/**
 * Tests for the D-09 "Adopt Agent Note Structure" orchestrator
 * (06-06-PLAN.md Task 1): a legacy `type: agent` note gets wrapped in the
 * D-06/D-07 anchored skeleton without losing a single character of its
 * existing body, and three refusal guards (not-agent, already-adopted,
 * partial-anchors) prevent the three corruption modes. Same
 * hand-rolled-mock discipline as `tests/createAgentNote.test.ts`.
 *
 * Also (Task 2) an adoption → changelog integration `describe` proving the
 * body an adopted note ends up with is the SAME format
 * `createChangelogRecorder()` (Plan 06-05) consumes — not a near-miss
 * variant.
 *
 * Phase 7 (07-02-PLAN.md Task 2, D-03): a second success mode was added —
 * `mode: 'playground-only'` — for a note that already has the three
 * required sections but no `playground` section. `already-adopted` now
 * means "has all four sections", not "has the three original ones".
 */

/** A pre-Phase-7 agent note body: exactly the three required sections, with real content, no playground anchors at all. */
function makeThreeSectionBody(systemPromptText: string, changelogText = ''): string {
	const lines: string[] = [];
	for (const id of REQUIRED_AGENT_SECTION_IDS) {
		lines.push(openAnchor(id));
		lines.push(AGENT_SECTION_HEADINGS[id]);
		lines.push('');
		if (id === 'system-prompt' && systemPromptText) {
			lines.push(systemPromptText);
		}
		if (id === 'changelog' && changelogText) {
			lines.push(changelogText);
		}
		lines.push(closeAnchor(id));
	}
	return lines.join('\n') + '\n';
}

const NOTE_PATH = 'Agentes de IA/Studio/legacy-agent.md';

// `window.moment` is bundled globally by Obsidian at runtime (Pitfall 4);
// stub it here since Jest's node environment has no `window` — only the
// changelog-integration describe below needs it (changelogListener.ts calls
// window.moment() to format the entry timestamp / `updated` date).
const FAKE_DATETIME = '2026-07-26 10:32';
const FAKE_DATE = '2026-07-26';

beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		moment: () => ({
			format: (fmt: string) => (fmt === 'YYYY-MM-DD HH:mm' ? FAKE_DATETIME : FAKE_DATE),
		}),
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

/** Builds raw note text: frontmatter block (given `type`/`platform`) + `body` verbatim. */
function makeRaw(type: string, body: string, platform = 'claude-code'): string {
	return `---\ntype: ${type}\nplatform: ${platform}\n---\n${body}`;
}

describe('adoptAgentNote', () => {
	it('wraps a legacy plain-text body into the D-06 anchored skeleton, preserving the body inside System Prompt and leaving frontmatter byte-identical', async () => {
		const { app, storage } = makeApp();
		const existingBody = 'Você é um revisor de código.\n\nSeja conciso.';
		const raw = makeRaw('agent', existingBody);
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		const rawBefore = await app.vault.read(file);
		const infoBefore = getFrontMatterInfo(rawBefore);

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.mode).toBe('full');
			expect(result.appended).toEqual([]);
		}

		const rawAfter = await app.vault.read(file);
		const infoAfter = getFrontMatterInfo(rawAfter);

		// Frontmatter block is byte-identical before/after.
		expect(rawAfter.slice(0, infoAfter.contentStart)).toBe(rawBefore.slice(0, infoBefore.contentStart));

		const bodyAfter = rawAfter.slice(infoAfter.contentStart);
		const parsed = parseAgentSections(bodyAfter);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;

		// Phase 7 (D-02, 07-02-PLAN.md): the full-adoption skeleton now always
		// includes the 4th (Playground) section — this list grows from three to
		// four headings as a direct, intended consequence of D-02.
		expect(bodyAfter.match(/^## .+$/gm)).toEqual(['## System Prompt', '## Exemplos', '## Changelog', '## Playground']);

		// The original body appears, in full, inside the System Prompt region.
		const systemPromptRegion = parsed.sections.find((s) => s.id === 'system-prompt');
		expect(systemPromptRegion?.content).toContain(existingBody);
	});

	it('adopts an empty-body note equivalent to a freshly generated skeleton', async () => {
		const { app, storage } = makeApp();
		const raw = makeRaw('agent', '');
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.mode).toBe('full');
			expect(result.appended).toEqual([]);
		}

		const rawAfter = await app.vault.read(file);
		const info = getFrontMatterInfo(rawAfter);
		const bodyAfter = rawAfter.slice(info.contentStart);
		expect(bodyAfter).toBe(generateAgentBody());
	});

	it('an already-adopted note (body from generateAgentBody()) is a no-op: reason already-adopted, Notice, byte-identical raw', async () => {
		const { app, storage } = makeApp();
		const raw = makeRaw('agent', generateAgentBody());
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('already-adopted');
		expect(Notice.instances.length).toBe(1);

		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);
	});

	it('a type: prompt note is refused: reason not-agent, Notice, no write', async () => {
		const { app, storage } = makeApp();
		const raw = makeRaw('prompt', 'Some prompt body');
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'prompt' } });

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('not-agent');
		expect(Notice.instances.length).toBe(1);

		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);
	});

	it('a note with no metadata cache entry is resolved against the file\'s real frontmatter, not refused (06-09 gap closure/WR-01)', async () => {
		const { app, storage } = makeApp();
		const existingBody = 'Corpo de uma nota com cache frio.';
		const raw = makeRaw('agent', existingBody);
		const file = await app.vault.create(NOTE_PATH, raw);
		// Deliberately no setFileCache() call — the cache is cold for this file,
		// but its real frontmatter (read from disk) says `type: agent`.

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(true);

		const rawAfter = await app.vault.read(file);
		const info = getFrontMatterInfo(rawAfter);
		const bodyAfter = rawAfter.slice(info.contentStart);
		const parsed = parseAgentSections(bodyAfter);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;

		const systemPromptRegion = parsed.sections.find((s) => s.id === 'system-prompt');
		expect(systemPromptRegion?.content).toContain(existingBody);
	});

	it('a cache-miss note that genuinely is not an agent (type: prompt) is still refused: reason not-agent, no write (06-09 gap closure/WR-01)', async () => {
		const { app, storage } = makeApp();
		const raw = makeRaw('prompt', 'Some prompt body');
		const file = await app.vault.create(NOTE_PATH, raw);
		// Deliberately no setFileCache() call — cold cache, and the file's real
		// frontmatter says `type: prompt`, proving the fallback resolves the
		// REAL type instead of merely giving up refusing.

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('not-agent');

		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);
	});

	it('a cache-miss note with no frontmatter at all is refused: reason not-agent, no write (06-09 gap closure/WR-01)', async () => {
		const { app, storage } = makeApp();
		const raw = 'Corpo solto, sem bloco de frontmatter nenhum.';
		const file = await app.vault.create(NOTE_PATH, raw);
		// Deliberately no setFileCache() call and no `---` block at all —
		// covers the branch where getFrontMatterInfo(raw).exists is false.

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('not-agent');

		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);
	});

	it('a note with one stray anchor line (partial anchors) is refused: reason partial-anchors, Notice, byte-identical raw', async () => {
		const { app, storage } = makeApp();
		const body = `Notas soltas.\n\n${openAnchor('system-prompt')}\n\nMais texto.`;
		const raw = makeRaw('agent', body);
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('partial-anchors');
		expect(Notice.instances.length).toBe(1);

		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);
	});

	it('a user-written "## Changelog" heading with no markers ends up inside the System Prompt region, never confused with the plugin Changelog section', async () => {
		const { app, storage } = makeApp();
		const existingBody = 'Notas.\n\n## Changelog\n\nExplicação de como o agente deve manter seu próprio changelog.';
		const raw = makeRaw('agent', existingBody);
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });
		expect(result.ok).toBe(true);

		const rawAfter = await app.vault.read(file);
		const info = getFrontMatterInfo(rawAfter);
		const bodyAfter = rawAfter.slice(info.contentStart);
		const parsed = parseAgentSections(bodyAfter);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;

		const systemPromptRegion = parsed.sections.find((s) => s.id === 'system-prompt');
		const changelogRegion = parsed.sections.find((s) => s.id === 'changelog');
		expect(systemPromptRegion?.content).toContain('## Changelog');
		expect(changelogRegion?.content).not.toContain('Explicação de como o agente');
	});

	it('a write failure returns write-failed with Notice, leaving the note unwritten', async () => {
		const { app, storage } = makeApp();
		const raw = makeRaw('agent', 'Corpo qualquer.');
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		jest.spyOn(storage, 'editContent').mockRejectedValueOnce(new Error('simulated write failure'));

		const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.reason).toBe('write-failed');
		expect(Notice.instances.some((n) => n.message.includes('simulated write failure'))).toBe(true);

		const rawAfter = await app.vault.read(file);
		expect(rawAfter).toBe(raw);

		jest.restoreAllMocks();
	});

	describe('D-17 optional-sections mode (08-02-PLAN.md Task 2, generalizing 07-02-PLAN.md Task 2)', () => {
		it('a claude-code note with the three required sections and no playground section gets only the playground section appended, mode optional-sections, appended [playground], no reference-notice anchor, frontmatter and the three original sections byte-identical', async () => {
			const { app, storage } = makeApp();
			const systemPromptText = 'Você é um revisor de PRs.';
			const changelogText = '- 2026-07-26 10:00 — System Prompt';
			const body = makeThreeSectionBody(systemPromptText, changelogText);
			const raw = makeRaw('agent', body, 'claude-code');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

			const rawBefore = await app.vault.read(file);
			const infoBefore = getFrontMatterInfo(rawBefore);
			const parsedBefore = parseAgentSections(body);
			expect(parsedBefore.ok).toBe(true);
			if (!parsedBefore.ok) return;

			const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.mode).toBe('optional-sections');
			expect(result.appended).toEqual(['playground']);

			const rawAfter = await app.vault.read(file);
			const infoAfter = getFrontMatterInfo(rawAfter);

			// Frontmatter block is byte-identical before/after.
			expect(rawAfter.slice(0, infoAfter.contentStart)).toBe(rawBefore.slice(0, infoBefore.contentStart));

			const bodyAfter = rawAfter.slice(infoAfter.contentStart);
			const parsedAfter = parseAgentSections(bodyAfter);
			expect(parsedAfter.ok).toBe(true);
			if (!parsedAfter.ok) return;

			expect(parsedAfter.sections).toHaveLength(4);
			expect(parsedAfter.sections.map((s) => s.id)).toEqual(['system-prompt', 'exemplos', 'changelog', 'playground']);
			expect(parsedAfter.sections[0]?.content).toBe(parsedBefore.sections[0]?.content);
			expect(parsedAfter.sections[1]?.content).toBe(parsedBefore.sections[1]?.content);
			expect(parsedAfter.sections[2]?.content).toBe(parsedBefore.sections[2]?.content);
			expect(parsedAfter.sections[0]?.content).toContain(systemPromptText);
			expect(parsedAfter.sections[2]?.content).toContain(changelogText);
		});

		it('a gemini-gem note with the three required sections and neither optional section gets BOTH appended, mode optional-sections, appended [playground, reference-notice], 5 regions in canonical order, the three original sections byte-identical', async () => {
			const { app, storage } = makeApp();
			const systemPromptText = 'Você resume artigos.';
			const changelogText = '- 2026-07-28 09:00 — System Prompt';
			const body = makeThreeSectionBody(systemPromptText, changelogText);
			const raw = makeRaw('agent', body, 'gemini-gem');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'gemini-gem' } });

			const rawBefore = await app.vault.read(file);
			const infoBefore = getFrontMatterInfo(rawBefore);
			const parsedBefore = parseAgentSections(body);
			expect(parsedBefore.ok).toBe(true);
			if (!parsedBefore.ok) return;

			const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.mode).toBe('optional-sections');
			expect(result.appended).toEqual(['playground', 'reference-notice']);

			const rawAfter = await app.vault.read(file);
			const infoAfter = getFrontMatterInfo(rawAfter);
			expect(rawAfter.slice(0, infoAfter.contentStart)).toBe(rawBefore.slice(0, infoBefore.contentStart));

			const bodyAfter = rawAfter.slice(infoAfter.contentStart);
			const parsedAfter = parseAgentSections(bodyAfter);
			expect(parsedAfter.ok).toBe(true);
			if (!parsedAfter.ok) return;

			expect(parsedAfter.sections).toHaveLength(5);
			expect(parsedAfter.sections.map((s) => s.id)).toEqual([
				'system-prompt',
				'exemplos',
				'changelog',
				'playground',
				'reference-notice',
			]);
			expect(parsedAfter.sections[0]?.content).toBe(parsedBefore.sections[0]?.content);
			expect(parsedAfter.sections[1]?.content).toBe(parsedBefore.sections[1]?.content);
			expect(parsedAfter.sections[2]?.content).toBe(parsedBefore.sections[2]?.content);
		});

		it('a custom-gpt note with 4 sections (playground already present, no reference-notice) gets ONLY the reference-notice section appended, mode optional-sections, appended [reference-notice]', async () => {
			const { app, storage } = makeApp();
			const body = generateAgentBody();
			const raw = makeRaw('agent', body, 'custom-gpt');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'custom-gpt' } });

			const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.mode).toBe('optional-sections');
			expect(result.appended).toEqual(['reference-notice']);

			const rawAfter = await app.vault.read(file);
			const info = getFrontMatterInfo(rawAfter);
			const bodyAfter = rawAfter.slice(info.contentStart);
			const parsed = parseAgentSections(bodyAfter);
			expect(parsed.ok).toBe(true);
			if (!parsed.ok) return;
			expect(parsed.sections).toHaveLength(5);
			expect(parsed.sections.map((s) => s.id)).toEqual([
				'system-prompt',
				'exemplos',
				'changelog',
				'playground',
				'reference-notice',
			]);
		});

		it('a claude-code note with all 4 applicable sections (playground present) refuses already-adopted idempotently — no reference-notice is ever expected for claude-code', async () => {
			const { app, storage } = makeApp();
			const raw = makeRaw('agent', generateAgentBody(), 'claude-code');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

			const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.reason).toBe('already-adopted');

			const rawAfter = await app.vault.read(file);
			expect(rawAfter).toBe(raw);
		});

		it('a custom-gpt note with all 5 sections already present refuses already-adopted idempotently, byte-identical', async () => {
			const { app, storage } = makeApp();
			const body = appendReferenceNoticeSection(generateAgentBody());
			const raw = makeRaw('agent', body, 'custom-gpt');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'custom-gpt' } });

			const result = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.reason).toBe('already-adopted');

			const rawAfter = await app.vault.read(file);
			expect(rawAfter).toBe(raw);
		});

		it('the success Notice names which sections were appended', async () => {
			const { app, storage } = makeApp();
			const body = makeThreeSectionBody('Você resume artigos.');
			const raw = makeRaw('agent', body, 'gemini-gem');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'gemini-gem' } });

			await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });

			expect(Notice.instances.length).toBe(1);
			const message = Notice.instances[0]?.message ?? '';
			expect(message).toContain('Playground');
			expect(message).toContain('Referência');
		});

		it('running Adopt Agent Note Structure a second time on the same claude-code note (now four sections) refuses already-adopted with no write', async () => {
			const { app, storage } = makeApp();
			const body = makeThreeSectionBody('Você é um revisor de PRs.');
			const raw = makeRaw('agent', body, 'claude-code');
			const file = await app.vault.create(NOTE_PATH, raw);
			app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

			const first = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });
			expect(first.ok).toBe(true);
			if (!first.ok) return;
			expect(first.mode).toBe('optional-sections');
			expect(first.appended).toEqual(['playground']);

			const rawAfterFirst = await app.vault.read(file);
			Notice.instances = [];

			const second = await adoptAgentNote({ app: app as unknown as ObsidianApp, vaultStorage: storage, file });
			expect(second.ok).toBe(false);
			if (second.ok) return;
			expect(second.reason).toBe('already-adopted');
			expect(Notice.instances.length).toBe(1);

			const rawAfterSecond = await app.vault.read(file);
			expect(rawAfterSecond).toBe(rawAfterFirst);
		});
	});
});

describe('adoptAgentNote -> changelog integration (Task 2)', () => {
	it('an adopted legacy note participates in the changelog cycle exactly like a wizard-created one: silent seed, then a real entry on the next settled edit, with the adopted text still present', async () => {
		const { app, storage } = makeApp();
		const existingBody = 'Você é um revisor de PRs.\n\nSeja direto e cite a linha do problema.';
		const raw = makeRaw('agent', existingBody);
		const file = await app.vault.create(NOTE_PATH, raw);
		app.metadataCache.setFileCache(NOTE_PATH, { frontmatter: { type: 'agent', platform: 'claude-code' } });

		const adoptResult = await adoptAgentNote({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			file,
		});
		expect(adoptResult.ok).toBe(true);

		const recorder = createChangelogRecorder({ app: app as unknown as ObsidianApp, vaultStorage: storage });

		// First settled observation after adoption: silent seed, no write.
		const beforeSeed = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(beforeSeed);

		// Edit the text inside the System Prompt region (simulating a real save).
		const rawAdopted = await app.vault.read(file);
		const infoAdopted = getFrontMatterInfo(rawAdopted);
		const bodyAdopted = rawAdopted.slice(infoAdopted.contentStart);
		const parsedAdopted = parseAgentSections(bodyAdopted);
		expect(parsedAdopted.ok).toBe(true);
		if (!parsedAdopted.ok) return;
		const systemPromptRegion = parsedAdopted.sections.find((s) => s.id === 'system-prompt');
		expect(systemPromptRegion?.content).toContain(existingBody);

		const editedBody = bodyAdopted.replace('Seja direto', 'Seja direto e educado');
		await app.vault.process(file, () => rawAdopted.slice(0, infoAdopted.contentStart) + editedBody);

		const beforeWrite = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(beforeWrite + 1);

		const rawFinal = await app.vault.read(file);
		const { body: bodyFinal } = splitFrontmatter(rawFinal);
		expect(bodyFinal).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(bodyFinal).toContain('Você é um revisor de PRs.');
		expect(bodyFinal).toContain('Seja direto e educado e cite a linha do problema.');
	});
});
