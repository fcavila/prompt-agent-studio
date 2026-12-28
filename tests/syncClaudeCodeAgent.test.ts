import fs from 'fs';
import os from 'os';
import path from 'path';
import type { App as ObsidianApp, TFile as ObsidianTFile } from 'obsidian';
import { syncClaudeCodeAgent } from './helpers/syncClaudeCode';
import * as claudeCodeSync from '../src/sync/claudeCodeSync';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { App, Notice, Platform, getFrontMatterInfo, parseYaml, stringifyYaml } from './__mocks__/obsidian';

/**
 * Tests for the Phase 8 tracer (08-01-PLAN.md Task 1): the "Sync Agent to
 * Claude Code" orchestrator, end-to-end against a REAL temp directory on
 * disk (never a mocked `fs`) — same discipline as `tests/secretStore.test.ts`
 * testing real `crypto`, since Jest already runs in real Node.
 */

// `window.moment` is bundled globally by Obsidian at runtime; stub it here
// since Jest's node test environment has no `window`.
const FAKE_DATETIME = '2026-07-28 10:32';
beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		moment: () => ({ format: () => FAKE_DATETIME }),
	};
});

afterEach(() => {
	Notice.instances = [];
	Platform.isDesktopApp = true;
});

let tmpDir: string;

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-sync-'));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * Task 3 (08-04-PLAN.md): `openConfirmModal` is now a required dep. None of
 * the pre-existing tests above ever have a pre-existing target file (each
 * test writes to a fresh `mkdtempSync` folder), so this default is never
 * actually invoked by them — it only matters for the new
 * "file-already-exists" describe block below, where individual tests
 * override it per case.
 */
let openConfirmModal: jest.Mock<Promise<boolean>, [string]>;

beforeEach(() => {
	openConfirmModal = jest.fn(async () => true);
});

function makeApp(): App {
	return new App();
}

function makeSettings(folder: string): PluginSettings {
	return {
		providerKeys: {},
		categoryMigrationComplete: false,
		claudeCodeSyncFolder: folder,
		claudeCodeSyncMarks: {},
	};
}

/** Builds a raw agent note: frontmatter (via the mock's own stringifyYaml, so any escaping it does round-trips through this test's own parseYaml/getFrontMatterInfo reads) + the D-06/D-07 anchored skeleton body. */
function makeAgentRaw(
	opts: {
		type?: string;
		platform?: string;
		descricao?: string;
		systemPrompt?: string;
		brokenAnchors?: boolean;
		cc_tools?: string[] | string;
		cc_model?: string;
		cc_color?: unknown;
		extraProperty?: unknown;
	} = {}
): string {
	const fm: Record<string, unknown> = {
		type: opts.type ?? 'agent',
		platform: opts.platform ?? 'claude-code',
		descricao: opts.descricao ?? 'Revisa código',
	};
	if (opts.cc_tools !== undefined) {
		fm.cc_tools = opts.cc_tools;
	}
	if (opts.cc_model !== undefined) {
		fm.cc_model = opts.cc_model;
	}
	if (opts.cc_color !== undefined) {
		fm.cc_color = opts.cc_color;
	}
	if (opts.extraProperty !== undefined) {
		fm.uma_property_qualquer = opts.extraProperty;
	}
	const fmBlock = `---\n${stringifyYaml(fm)}---\n`;

	let body = generateAgentBody();
	if (opts.systemPrompt !== undefined) {
		body = replaceSectionContent(body, 'system-prompt', `## System Prompt\n\n${opts.systemPrompt}`);
	}
	if (opts.brokenAnchors) {
		body = body.replace('<!-- /pas:changelog -->\n', '');
	}
	return fmBlock + body;
}

describe('syncClaudeCodeAgent', () => {
	it('happy path: writes <folder>/<slug>.md with exactly name/description frontmatter and the system-prompt body', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Você é um revisor de código cuidadoso.' });
		const file = await app.vault.create('Agentes de IA/Studio/revisor-tecnico.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		const saveSettings = jest.fn(async () => undefined);

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings,
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error('expected ok:true');

		expect(fs.existsSync(result.path)).toBe(true);
		const written = fs.readFileSync(result.path, 'utf8');
		expect(written.startsWith('---')).toBe(true);

		const info = getFrontMatterInfo(written);
		const writtenFm = parseYaml(info.frontmatter);
		expect(Object.keys(writtenFm).sort()).toEqual(['description', 'name']);
		expect(writtenFm.name).toBe('revisor-tecnico');
		expect(writtenFm.description).toBe('Revisa código');

		const body = written.slice(info.contentStart);
		expect(body.trim()).toBe('Você é um revisor de código cuidadoso.');
	});

	it('descricao containing a colon, quotes, and a hash round-trips byte-for-byte through the written frontmatter', async () => {
		const app = makeApp();
		const descricao = 'Faz X: com "aspas" e # hash';
		const raw = makeAgentRaw({ descricao, systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/escape-agent.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings: jest.fn(async () => undefined),
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error('expected ok:true');
		const written = fs.readFileSync(result.path, 'utf8');
		const info = getFrontMatterInfo(written);
		const writtenFm = parseYaml(info.frontmatter);
		expect(writtenFm.description).toBe(descricao);
	});

	it('leaves exactly one file in the sync folder after a successful sync — no orphaned tmp file', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/no-orphan-agent.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings: jest.fn(async () => undefined),
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		expect(fs.readdirSync(tmpDir)).toEqual(['no-orphan-agent.md']);
	});

	it('records a ClaudeCodeSyncMark keyed by the note path and calls saveSettings exactly once', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/mark-agent.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		const settings = makeSettings(tmpDir);
		const saveSettings = jest.fn(async () => undefined);

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings,
			saveSettings,
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error('expected ok:true');
		const mark = settings.claudeCodeSyncMarks[file.path];
		expect(mark).toBeDefined();
		expect(mark?.hash).toMatch(/^[0-9a-f]{64}$/);
		expect(typeof mark?.mtimeMs).toBe('number');
		expect(mark?.targetPath).toBe(result.path);
		expect(typeof mark?.syncedAt).toBe('string');
		expect(mark?.syncedAt.length).toBeGreaterThan(0);
		expect(saveSettings).toHaveBeenCalledTimes(1);
	});

	it('emits a success Notice containing the full written path', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/notice-agent.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings: jest.fn(async () => undefined),
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error('expected ok:true');
		expect(Notice.instances.some((n) => n.message.includes(result.path))).toBe(true);
	});

	it('never registers a vault or workspace listener (ROADMAP criterion 2 — sync is command-only)', async () => {
		const app = makeApp();
		const vaultOnSpy = jest.spyOn(app.vault, 'on');
		const workspaceOnSpy = jest.fn();
		(app.workspace as unknown as { on: jest.Mock }).on = workspaceOnSpy;

		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/no-listener-agent.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings: jest.fn(async () => undefined),
			openConfirmModal,
		});

		expect(vaultOnSpy).not.toHaveBeenCalled();
		expect(workspaceOnSpy).not.toHaveBeenCalled();
	});

	describe('refusals — every one names the reason, emits a Notice, and writes nothing', () => {
		it('not-agent: cache authoritatively says a different type', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ type: 'prompt' });
			const file = await app.vault.create('Agentes de IA/Studio/not-agent.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('not-agent');
			expect(Notice.instances.some((n) => n.message.includes('type: agent'))).toBe(true);
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('not-agent: genuine cache-miss falls back to a pure frontmatter read', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ type: 'prompt' });
			const file = await app.vault.create('Agentes de IA/Studio/not-agent-cache-miss.md', raw);
			// Deliberately no setFileCache() call — getFileCache() returns null.

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('not-agent');
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('wrong-platform: names the actual platform', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ platform: 'custom-gpt' });
			const file = await app.vault.create('Agentes de IA/Studio/wrong-platform.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('wrong-platform');
			expect(result.message).toContain('custom-gpt');
			expect(Notice.instances.some((n) => n.message.includes('custom-gpt'))).toBe(true);
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('wrong-platform: an absent "platform" Property produces a clear message, never the literal "undefined" (WR-04 regression)', async () => {
			const app = makeApp();
			const fmBlock = `---\n${stringifyYaml({ type: 'agent', descricao: 'Revisa código' })}---\n`;
			const raw =
				fmBlock +
				replaceSectionContent(generateAgentBody(), 'system-prompt', '## System Prompt\n\nInstrução de teste.');
			const file = await app.vault.create('Agentes de IA/Studio/no-platform.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('wrong-platform');
			expect(result.message).not.toContain('undefined');
			expect(result.message).toContain('no destination yet');
			expect(Notice.instances.some((n) => n.message.includes('no destination yet'))).toBe(true);
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('desktop-only: refuses when Platform.isDesktopApp is false', async () => {
			Platform.isDesktopApp = false;
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/desktop-only.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('desktop-only');
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('sync-folder-not-configured: empty folder setting', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/no-folder.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(''),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('sync-folder-not-configured');
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('sync-folder-missing: names the missing path', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/missing-folder.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const missingPath = path.join(tmpDir, 'does-not-exist');

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(missingPath),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('sync-folder-missing');
			expect(result.message).toContain(missingPath);
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('sync-folder-not-a-directory: configured path points at a file', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/folder-is-file.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const filePath = path.join(tmpDir, 'not-a-folder.txt');
			fs.writeFileSync(filePath, 'hi');

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(filePath),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('sync-folder-not-a-directory');
			expect(fs.readdirSync(tmpDir)).toEqual(['not-a-folder.txt']);
		});

		/**
		 * Nyquist gap closure (validate-phase audit, 2026-07-28): `empty-slug` and
		 * `target-outside-folder` are two of the eleven named refusals in the D-15
		 * ladder, and were the only two with no test at the ORCHESTRATOR level. A
		 * test for `empty-slug` did exist, but in `createAgentNote.test.ts` — it
		 * covers the note-CREATION command, a different call site that happens to
		 * share the reason string. These two close the ladder at 11/11 here.
		 */
		it('empty-slug: a note title that slugifies to empty is refused before any write', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			// `###` is all INVALID_FILENAME_CHARS, so slugify() reduces it to ''.
			const file = await app.vault.create('Agentes de IA/Studio/###.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('empty-slug');
			expect(result.message).toContain('empty filename');
			expect(Notice.instances.some((n) => n.message.includes('empty filename'))).toBe(true);
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		/**
		 * `resolveTargetPath()` is defence in depth OVER `slugify()` (threat T-8-01):
		 * a slug produced by `slugify()` can never contain a separator, so this branch
		 * is unreachable through the real slug path by construction. Reaching it
		 * therefore requires forcing the primitive to report `outside-folder` — the
		 * same spy technique the WR-03 regressions above use. What is under test is
		 * the ORCHESTRATOR's handling: named refusal, Notice, and nothing written.
		 */
		it('target-outside-folder: a containment failure refuses, names the folder, and writes nothing', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/escape-attempt.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const resolveSpy = jest
				.spyOn(claudeCodeSync, 'resolveTargetPath')
				.mockReturnValue({ ok: false, reason: 'outside-folder' });

			try {
				const result = await syncClaudeCodeAgent({
					app: app as unknown as ObsidianApp,
					file: file as unknown as ObsidianTFile,
					settings: makeSettings(tmpDir),
					saveSettings: jest.fn(async () => undefined),
					openConfirmModal,
				});

				expect(result.ok).toBe(false);
				if (result.ok) throw new Error('expected refusal');
				expect(result.reason).toBe('target-outside-folder');
				expect(result.message).toContain(tmpDir);
				expect(Notice.instances.some((n) => n.message.includes(tmpDir))).toBe(true);
				expect(fs.readdirSync(tmpDir)).toEqual([]);
			} finally {
				resolveSpy.mockRestore();
			}
		});

		it('anchors-broken: names the missing marker', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', brokenAnchors: true });
			const file = await app.vault.create('Agentes de IA/Studio/broken-anchors.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('anchors-broken');
			expect(result.message).toContain('pas:changelog');
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});

		it('no-system-prompt: refuses when the section is empty', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({});
			const file = await app.vault.create('Agentes de IA/Studio/empty-system-prompt.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('no-system-prompt');
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		});
	});

	it('empty descricao (Pitfall 3): sync still succeeds and the success Notice carries a non-blocking warning', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ descricao: '', systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/silent-warning-agent.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings: jest.fn(async () => undefined),
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error('expected ok:true');
		expect(fs.existsSync(result.path)).toBe(true);
		const successNotice = Notice.instances.find((n) => n.message.includes('Synchronized'));
		expect(successNotice?.message).toContain('descricao');
		expect(successNotice?.message).toContain('empty');
	});

	it('non-empty descricao: the success Notice never carries the empty-descricao warning', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ descricao: 'Revisa código', systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/revisor-preenchido.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const result = await syncClaudeCodeAgent({
			app: app as unknown as ObsidianApp,
			file: file as unknown as ObsidianTFile,
			settings: makeSettings(tmpDir),
			saveSettings: jest.fn(async () => undefined),
			openConfirmModal,
		});

		expect(result.ok).toBe(true);
		const successNotice = Notice.instances.find((n) => n.message.includes('Synchronized'));
		expect(successNotice?.message).not.toContain('descricao');
	});

	it('write-failed: a thrown atomic write returns a named refusal, cites the error, and leaves no orphaned tmp file', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/write-failure.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const writeSpy = jest
			.spyOn(claudeCodeSync, 'writeTargetFileAtomically')
			.mockImplementation(() => {
				throw new Error('EPERM: simulated Windows file lock');
			});

		try {
			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('write-failed');
			expect(result.message).toContain('EPERM: simulated Windows file lock');
			expect(Notice.instances.some((n) => n.message.includes('EPERM: simulated Windows file lock'))).toBe(true);
			expect(fs.readdirSync(tmpDir)).toEqual([]);
		} finally {
			writeSpy.mockRestore();
		}
	});

	it('write-failed (WR-03 regression): an unexpected checkSyncFolder() throw is caught and returns a named refusal instead of rejecting', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/folder-check-throws.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const checkSpy = jest.spyOn(claudeCodeSync, 'checkSyncFolder').mockImplementation(() => {
			throw new Error('EPERM: simulated stat failure');
		});

		try {
			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('write-failed');
			expect(result.message).toContain('EPERM: simulated stat failure');
			expect(Notice.instances.some((n) => n.message.includes('EPERM: simulated stat failure'))).toBe(true);
		} finally {
			checkSpy.mockRestore();
		}
	});

	it('write-failed (WR-03 regression): an unexpected readTargetFile() throw during the divergence check is caught and returns a named refusal instead of rejecting', async () => {
		const app = makeApp();
		const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
		const file = await app.vault.create('Agentes de IA/Studio/read-target-throws.md', raw);
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

		const readSpy = jest.spyOn(claudeCodeSync, 'readTargetFile').mockImplementation(() => {
			throw new Error('EPERM: simulated read failure');
		});

		try {
			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected refusal');
			expect(result.reason).toBe('write-failed');
			expect(result.message).toContain('EPERM: simulated read failure');
			expect(Notice.instances.some((n) => n.message.includes('EPERM: simulated read failure'))).toBe(true);
		} finally {
			readSpy.mockRestore();
		}
	});

	/**
	 * Task 3 (08-04-PLAN.md) — the overwrite-confirmation branch: only reached
	 * after every D-15 refusal above has already passed, and only when the
	 * target file already exists on disk. `openConfirmModal` here is the
	 * outer-scope `jest.fn()` reset to resolve `true` by default in the
	 * top-level `beforeEach()` above; individual tests override its resolved
	 * value where the scenario calls for `false`.
	 */
	describe('overwrite confirmation when the target file already exists (D-12/D-13)', () => {
		it('target does not exist yet: openConfirmModal is never called', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/no-target-yet.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			expect(openConfirmModal).not.toHaveBeenCalled();
		});

		it('target exists with no recorded mark: the hook is called exactly once, with the target path (D-13)', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/hand-written.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const targetPath = path.join(tmpDir, 'hand-written.md');
			fs.writeFileSync(targetPath, 'Hand-written subagent, never synced by this plugin.');

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			expect(openConfirmModal).toHaveBeenCalledTimes(1);
			expect(openConfirmModal).toHaveBeenCalledWith(targetPath, expect.anything());
		});

		it('hook resolves false: cancelled, disk untouched, marks untouched, saveSettings never called, Notice names the path', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/cancel-me.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const targetPath = path.join(tmpDir, 'cancel-me.md');
			const handWrittenContent = 'Hand-written subagent, never synced by this plugin.';
			fs.writeFileSync(targetPath, handWrittenContent);
			const settings = makeSettings(tmpDir);
			const saveSettings = jest.fn(async () => undefined);
			openConfirmModal = jest.fn(async () => false);

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings,
				openConfirmModal,
			});

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error('expected a cancelled refusal');
			expect(result.reason).toBe('cancelled');
			expect(fs.readFileSync(targetPath, 'utf8')).toBe(handWrittenContent);
			expect(settings.claudeCodeSyncMarks[file.path]).toBeUndefined();
			expect(saveSettings).not.toHaveBeenCalled();
			expect(Notice.instances.some((n) => n.message.includes(targetPath))).toBe(true);
		});

		it('hook resolves true: overwrites the file and records the mark', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução nova.' });
			const file = await app.vault.create('Agentes de IA/Studio/overwrite-me.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const targetPath = path.join(tmpDir, 'overwrite-me.md');
			fs.writeFileSync(targetPath, 'Hand-written, about to be overwritten.');
			const settings = makeSettings(tmpDir);
			openConfirmModal = jest.fn(async () => true);

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			const written = fs.readFileSync(targetPath, 'utf8');
			expect(written).not.toContain('Hand-written');
			expect(written).toContain('Instrução nova.');
			expect(settings.claudeCodeSyncMarks[file.path]).toBeDefined();
		});

		it('syncing twice in a row without editing anything never opens the confirmation the second time', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução estável.' });
			const file = await app.vault.create('Agentes de IA/Studio/twice.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const settings = makeSettings(tmpDir);

			const first = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(first.ok).toBe(true);
			expect(openConfirmModal).not.toHaveBeenCalled();

			const second = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(second.ok).toBe(true);
			expect(openConfirmModal).not.toHaveBeenCalled();
		});

		it('after a sync, only the mtime changing externally (content unchanged) does not open the confirmation', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução estável.' });
			const file = await app.vault.create('Agentes de IA/Studio/mtime-only.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const settings = makeSettings(tmpDir);

			const first = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(first.ok).toBe(true);
			if (!first.ok) throw new Error('expected ok:true');

			// Touch the file externally: rewrite the SAME content so the mtime
			// changes but the hash does not — the copy/restore/OneDrive case.
			const content = fs.readFileSync(first.path, 'utf8');
			await new Promise((resolve) => setTimeout(resolve, 5));
			fs.writeFileSync(first.path, content, 'utf8');

			const second = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(second.ok).toBe(true);
			expect(openConfirmModal).not.toHaveBeenCalled();
		});

		it('after a sync, editing the target file content externally opens the confirmation', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução estável.' });
			const file = await app.vault.create('Agentes de IA/Studio/content-edited.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const settings = makeSettings(tmpDir);

			const first = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(first.ok).toBe(true);
			if (!first.ok) throw new Error('expected ok:true');

			fs.writeFileSync(first.path, 'Someone hand-edited this subagent file.', 'utf8');

			const second = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(second.ok).toBe(true);
			expect(openConfirmModal).toHaveBeenCalledTimes(1);
		});

		it('after a sync, renaming the note so its slug (and target) changes: the old mark never authorizes skipping confirmation at a different, already-occupied target (T-8-16)', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução estável.' });
			const file = await app.vault.create('Agentes de IA/Studio/old-slug.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
			const settings = makeSettings(tmpDir);

			const first = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});
			expect(first.ok).toBe(true);
			expect(openConfirmModal).not.toHaveBeenCalled();

			// A different, pre-existing file already occupies the target path
			// the renamed note's new slug is about to resolve to.
			const newTargetPath = path.join(tmpDir, 'new-slug.md');
			fs.writeFileSync(newTargetPath, 'A different, pre-existing file at the new target path.');

			await app.vault.rename(file, 'Agentes de IA/Studio/new-slug.md');
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const second = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings,
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(openConfirmModal).toHaveBeenCalledTimes(1);
			expect(openConfirmModal).toHaveBeenCalledWith(newTargetPath, expect.anything());
			// Default openConfirmModal resolves true, so the overwrite proceeds.
			expect(second.ok).toBe(true);
		});
	});

	/**
	 * Task 2 (08-05-PLAN.md): cc_tools/cc_model → tools/model (D-06). Every
	 * case here reads the file REALLY written to disk and reparses its
	 * frontmatter block — never inspects an in-memory intermediate object.
	 */
	describe('cc_tools / cc_model → tools / model (D-06, Plan 08-05)', () => {
		it('note without cc_tools nor cc_model: written frontmatter has exactly name and description', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.' });
			const file = await app.vault.create('Agentes de IA/Studio/no-tools-model.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(Object.keys(writtenFm).sort()).toEqual(['description', 'name']);
		});

		it('cc_tools: [Read, Glob, Grep] produces tools as a single comma-separated string', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_tools: ['Read', 'Glob', 'Grep'] });
			const file = await app.vault.create('Agentes de IA/Studio/with-tools.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(typeof writtenFm.tools).toBe('string');
			expect(writtenFm.tools).toBe('Read, Glob, Grep');
		});

		it('cc_model: haiku produces model: haiku', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_model: 'haiku' });
			const file = await app.vault.create('Agentes de IA/Studio/with-model.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(writtenFm.model).toBe('haiku');
		});

		it('both cc_tools and cc_model present: field order in the written file text is name, description, tools, model', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({
				systemPrompt: 'Instrução de teste.',
				cc_tools: ['Read', 'Grep'],
				cc_model: 'sonnet',
			});
			const file = await app.vault.create('Agentes de IA/Studio/with-both.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const fmText = info.frontmatter;
			const nameIdx = fmText.indexOf('name:');
			const descIdx = fmText.indexOf('description:');
			const toolsIdx = fmText.indexOf('tools:');
			const modelIdx = fmText.indexOf('model:');
			expect(nameIdx).toBeGreaterThanOrEqual(0);
			expect(descIdx).toBeGreaterThan(nameIdx);
			expect(toolsIdx).toBeGreaterThan(descIdx);
			expect(modelIdx).toBeGreaterThan(toolsIdx);
		});

		it('cc_color: yellow produces color: yellow, after model', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_model: 'opus', cc_color: 'yellow' });
			const file = await app.vault.create('Agentes de IA/Studio/with-color.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const fmText = getFrontMatterInfo(written).frontmatter;
			expect(parseYaml(fmText).color).toBe('yellow');
			expect(fmText.indexOf('color:')).toBeGreaterThan(fmText.indexOf('model:'));
		});

		it.each([['   '], [['red']]])('cc_color %p (blank or not a string) never emits the color key', async (value) => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_color: value });
			const file = await app.vault.create('Agentes de IA/Studio/bad-color.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			expect(parseYaml(getFrontMatterInfo(written).frontmatter)).not.toHaveProperty('color');
		});

		it('cc_tools: [] never emits the tools key', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_tools: [] });
			const file = await app.vault.create('Agentes de IA/Studio/empty-tools-array.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(writtenFm).not.toHaveProperty('tools');
		});

		it('cc_tools: [Read, "", "  "] emits only "Read" — blank entries dropped', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_tools: ['Read', '', '  '] });
			const file = await app.vault.create('Agentes de IA/Studio/blank-entries.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(writtenFm.tools).toBe('Read');
		});

		it('cc_tools written as a plain string (Text property type chosen by the user) is used as-is, trimmed', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_tools: '  Read, Grep  ' });
			const file = await app.vault.create('Agentes de IA/Studio/tools-as-string.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(writtenFm.tools).toBe('Read, Grep');
		});

		it('cc_model: "   " (whitespace-only) never emits the model key', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({ systemPrompt: 'Instrução de teste.', cc_model: '   ' });
			const file = await app.vault.create('Agentes de IA/Studio/blank-model.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(writtenFm).not.toHaveProperty('model');
		});

		it('a user-invented extra Property on the note (and tags/aliases/created/updated/platform) never reaches the written file', async () => {
			const app = makeApp();
			const raw = makeAgentRaw({
				systemPrompt: 'Instrução de teste.',
				cc_tools: ['Read'],
				cc_model: 'opus',
				extraProperty: 'valor-sensivel-que-nao-deveria-sair-do-cofre',
			});
			const file = await app.vault.create('Agentes de IA/Studio/extra-property.md', raw);
			app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });

			const result = await syncClaudeCodeAgent({
				app: app as unknown as ObsidianApp,
				file: file as unknown as ObsidianTFile,
				settings: makeSettings(tmpDir),
				saveSettings: jest.fn(async () => undefined),
				openConfirmModal,
			});

			expect(result.ok).toBe(true);
			if (!result.ok) throw new Error('expected ok:true');
			const written = fs.readFileSync(result.path, 'utf8');
			expect(written).not.toContain('valor-sensivel-que-nao-deveria-sair-do-cofre');
			expect(written).not.toContain('uma_property_qualquer');
			const info = getFrontMatterInfo(written);
			const writtenFm = parseYaml(info.frontmatter);
			expect(Object.keys(writtenFm).sort()).toEqual(['description', 'model', 'name', 'tools']);
			expect(written).not.toContain('tags');
			expect(written).not.toContain('aliases');
			expect(written).not.toContain('created');
			expect(written).not.toContain('updated');
			expect(written).not.toContain('platform');
		});
	});
});
