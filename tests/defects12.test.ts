import { listProfiles } from '../src/providers/profiles';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { App as ObsidianApp, TFile as ObsidianTFile } from 'obsidian';
import PromptAgentStudioPlugin from '../src/main';
import { generateAgentBody, parseAgentSections, replaceSectionContent } from '../src/agents/agentAnchors';
import type { AgentSectionId, AgentSectionRegion } from '../src/agents/agentAnchors';
import { buildComparableSnapshot, diffSnapshots } from '../src/agents/changelogDiff';
import { CHANGELOG_DEBOUNCE_MS } from '../src/changelog/changelogListener';
import { ProviderModelModal } from '../src/commands/ProviderModelModal';
import { runPrompt } from '../src/commands/runPrompt';
import { emptyPlaygroundFence } from '../src/playground/playgroundFence';
import * as anthropic from '../src/providers/anthropic';
import * as google from '../src/providers/google';
import { extractPromptBody } from '../src/search/noteParsing';
import { PromptIndex } from '../src/search/promptIndex';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { VaultStorage } from '../src/storage/vaultStorage';
import { syncClaudeCodeAgent } from './helpers/syncClaudeCode';
import { App, Notice, requestUrl } from './__mocks__/obsidian';

/** One regression test per defect confirmed in the 1.0.0 audit (numbers match the v1.2 roadmap entry). */

const NOW = '2026-12-27 10:00';

beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => NOW }),
	};
});

afterEach(() => {
	Notice.instances = [];
	requestUrl.mockReset();
	jest.useRealTimers();
});

const asApp = (app: App): ObsidianApp => app as unknown as ObsidianApp;
const settings = (over: Partial<PluginSettings> = {}): PluginSettings => ({
	providerKeys: { openai: 'sk-plain' },
	categoryMigrationComplete: true,
	claudeCodeSyncFolder: '',
	claudeCodeSyncMarks: {},
	...over,
});

async function promptNote(app: App, raw: string): Promise<ObsidianTFile> {
	const file = await app.vault.create('Agentes de IA/Studio/p.md', raw);
	app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'prompt' } });
	return file as unknown as ObsidianTFile;
}

const PROMPT = '---\ntype: prompt\nllm_provider: openai\nllm_model: gpt-6-luna\n---\nHello\n';

function run(app: App, file: ObsidianTFile, over: Partial<Parameters<typeof runPrompt>[0]> = {}): Promise<void> {
	return runPrompt({
		app: asApp(app),
		vaultStorage: new VaultStorage(asApp(app)),
		settings: settings(),
		file,
		openModal: () => Promise.reject(new Error('unexpected modal')),
		openFillModal: () => Promise.resolve(new Map<string, string>()),
		...over,
	});
}

async function flush(): Promise<void> {
	for (let i = 0; i < 20; i++) await Promise.resolve();
}

function agentRaw(systemPrompt: string): string {
	const body = replaceSectionContent(generateAgentBody(), 'system-prompt', `## System Prompt\n\n${systemPrompt}`);
	return `---\ntype: agent\nplatform: claude-code\ndescricao: d\n---\n${body}`;
}

describe('1.0.0 defects', () => {
	it('#1 dismissing the model picker reports a cancellation', () => {
		const onSubmit = jest.fn();
		const modal = new ProviderModelModal(asApp(new App()), onSubmit, { profiles: listProfiles() });
		modal.open();
		modal.close();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onSubmit).toHaveBeenCalledWith(undefined);
	});

	it('#1 a cancelled picker leaves the note untouched and free to run again', async () => {
		const app = new App();
		const raw = '---\ntype: prompt\n---\nHello\n';
		const file = await promptNote(app, raw);
		await run(app, file, { openModal: () => Promise.resolve(undefined) });
		expect(await app.vault.read(file)).toBe(raw);

		const openModal = jest.fn(() => Promise.resolve(undefined));
		await run(app, file, { openModal });
		expect(openModal).toHaveBeenCalledTimes(1);
	});

	it('#2 every text block is kept, and Gemini thoughts are not mistaken for the answer', () => {
		expect(
			anthropic.parseResponse({
				content: [{ type: 'thinking' }, { type: 'text', text: 'A' }, { type: 'text', text: 'B' }],
			}).text
		).toBe('AB');
		expect(
			google.parseResponse({
				candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: 'A' }, { text: 'B' }] } }],
			}).text
		).toBe('AB');
	});

	it('#3 a reply cut by the token limit is flagged in the note', async () => {
		const app = new App();
		const file = await promptNote(app, PROMPT);
		requestUrl.mockResolvedValueOnce({
			status: 200,
			json: {
				status: 'incomplete',
				incomplete_details: { reason: 'max_output_tokens' },
				output: [{ type: 'message', content: [{ type: 'output_text', text: 'partial' }] }],
			},
		});
		await run(app, file);
		const raw = await app.vault.read(file);
		expect(raw).toContain('partial');
		expect(raw).toContain('cut short');
	});

	it('#4 frontmatter with Windows line endings is never part of the prompt', () => {
		expect(extractPromptBody('---\r\ntype: prompt\r\n---\r\nHello')).toBe('Hello');
	});

	it('#5 a Response heading written by the user stays in the prompt, before and after the first run', async () => {
		const app = new App();
		const file = await promptNote(app, PROMPT.replace('Hello', 'Do X\n\n## Response\n\nJSON only'));
		requestUrl.mockResolvedValue({
			status: 200,
			json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'reply' }] }] },
		});
		await run(app, file);
		expect(extractPromptBody(await app.vault.read(file))).toBe('Do X\n\n## Response\n\nJSON only');
	});

	it('#6 the first edit after opening a note reaches the changelog', async () => {
		jest.useFakeTimers();
		const app = new App();
		const file = await app.vault.create('Agentes de IA/Studio/a.md', agentRaw('old'));
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await plugin.onload();
		app.workspace.triggerLayoutReady();
		app.workspace.trigger('file-open', file);
		await flush();

		await app.vault.process(file, () => agentRaw('new'));
		app.vault.trigger('modify', file);
		jest.advanceTimersByTime(CHANGELOG_DEBOUNCE_MS);
		await flush();

		expect(await app.vault.read(file)).toContain(`- ${NOW} — System Prompt`);
		plugin.onunload();
	});

	it('#7 a playground test input is not a changelog entry', () => {
		const snap = (body: string) => {
			const parsed = parseAgentSections(body);
			if (!parsed.ok) throw new Error('broken');
			const sections = {} as Record<AgentSectionId, AgentSectionRegion>;
			for (const s of parsed.sections) sections[s.id] = s;
			return buildComparableSnapshot({}, body, sections);
		};
		const body = generateAgentBody();
		const tested = body.replace(emptyPlaygroundFence(), '```pas-playground\ninput\n```');
		expect(tested).not.toBe(body);
		expect(diffSnapshots(snap(body), snap(tested))).toEqual([]);
	});

	it.each([
		['unchanged and confirmed', false, true, ['new-name.md']],
		['unchanged but declined', false, false, ['new-name.md', 'old-name.md']],
		['edited outside the plugin', true, true, ['new-name.md', 'old-name.md']],
	])('#8 the file of a renamed agent (%s)', async (_name, edited, confirm, expected) => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-rename-'));
		try {
			const app = new App();
			const file = await app.vault.create('Agentes de IA/Studio/old-name.md', agentRaw('x'));
			const s = settings({ claudeCodeSyncFolder: dir });
			const sync = () =>
				syncClaudeCodeAgent({
					app: asApp(app),
					file: file as unknown as ObsidianTFile,
					settings: s,
					saveSettings: () => Promise.resolve(),
					openConfirmModal: () => Promise.resolve(true),
					confirmRemoveOld: () => Promise.resolve(confirm),
				});
			await sync();
			if (edited) fs.appendFileSync(path.join(dir, 'old-name.md'), 'mine');

			const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
			await plugin.onload();
			plugin.settings = s;
			app.workspace.triggerLayoutReady();
			await flush();
			await app.vault.rename(file, 'Agentes de IA/Studio/new-name.md');
			app.vault.trigger('rename', file, 'Agentes de IA/Studio/old-name.md');

			await sync();
			expect(fs.readdirSync(dir).sort()).toEqual(expected);
			plugin.onunload();
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('#9 a note that stops being a prompt leaves the search index', async () => {
		const app = new App();
		const file = await promptNote(app, PROMPT);
		const index = new PromptIndex(asApp(app));
		await index.buildInitial();
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		await index.upsert(file);
		expect(index.search('')).toEqual([]);
	});

	it('#10 Run Prompt explains an HTTP error, and the Google key stays out of the URL', async () => {
		const app = new App();
		const file = await promptNote(app, PROMPT);
		requestUrl.mockResolvedValueOnce({ status: 400, json: { error: { message: 'model not found' } } });
		await run(app, file);
		expect(await app.vault.read(file)).toContain('HTTP 400: model not found');
		expect(google.buildRequest('goog-key', 'm', 'p').url).not.toContain('goog-key');
	});

	it('#11 keys move out of data.json into secret storage', async () => {
		const app = new App();
		const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await plugin.saveData({ providerKeys: { openai: 'sk-mobile' }, claudeCodeSyncFolder: '/x' });
		await plugin.onload();
		expect(app.secretStorage.getSecret('prompt-agent-studio-openai')).toBe('sk-mobile');
		const saved = JSON.stringify(await plugin.loadData());
		expect(saved).not.toContain('sk-mobile');
		expect(saved).not.toContain('claudeCodeSyncFolder');
		expect(plugin.settings.claudeCodeSyncFolder).toBe('/x');
	});

	it('#12 a request that never answers ends with an error instead of running forever', async () => {
		jest.useFakeTimers();
		const app = new App();
		const file = await promptNote(app, PROMPT);
		requestUrl.mockReturnValueOnce(new Promise(() => undefined));
		const pending = run(app, file, { settings: settings({ requestTimeoutMinutes: 1 }) });
		await flush();
		jest.advanceTimersByTime(60_000);
		await pending;
		const raw = await app.vault.read(file);
		expect(raw).toContain('no answer');
		expect(raw).not.toContain('Running...');
	});

	it('#12 a run interrupted by closing Obsidian is cleaned up when the note opens', async () => {
		const app = new App();
		const file = await promptNote(
			app,
			`${PROMPT}\n## Response\n\n<!-- run:run-1000 -->\n### OpenAI / m — ${NOW}\n\n_Running..._\n`
		);
		const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await plugin.onload();
		app.workspace.triggerLayoutReady();
		app.workspace.trigger('file-open', file);
		await flush();
		const raw = await app.vault.read(file);
		expect(raw).not.toContain('Running...');
		expect(raw).not.toContain('<!-- run:');
		expect(raw).toContain('interrupted');
		plugin.onunload();
	});

	it('#13 a deleted example Base is not recreated', async () => {
		const app = new App();
		const start = async (data: unknown) => {
			const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
			await plugin.saveData(data);
			await plugin.onload();
			app.workspace.layoutReady = false;
			app.workspace.triggerLayoutReady();
			await flush();
			plugin.onunload();
			return (await plugin.loadData()) as unknown;
		};
		const BASE = 'AI Studio/prompt-agent-studio.base';
		const data = await start({ rootFolder: 'AI Studio', noteLanguage: 'en', setupDone: true });
		const base = app.vault.getAbstractFileByPath(BASE);
		expect(base).not.toBeNull();
		await app.vault.delete(base as never);
		await start(data);
		expect(app.vault.getAbstractFileByPath(BASE)).toBeNull();
	});
});
