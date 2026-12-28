import type { App as ObsidianApp } from 'obsidian';
import PromptAgentStudioPlugin from '../src/main';
import { ProviderModelModal } from '../src/commands/ProviderModelModal';
import { t } from '../src/i18n';
import { en } from '../src/i18n/en';
import type { MessageKey } from '../src/i18n/en';
import { ptBR } from '../src/i18n/ptBR';
import { findProfile, listProfiles } from '../src/providers/profiles';
import { ModelCatalog, PROVIDER_MODELS, parseModelList } from '../src/providers/models';
import { executeRun } from '../src/runs/executeRun';
import { appendRun, clearInterruptedRuns, insertPlaceholder, replacePlaceholder } from '../src/runs/responseSection';
import type { RunLabel } from '../src/runs/responseSection';
import { DEFAULT_SETTINGS } from '../src/settings/settingsSchema';
import { cleared } from './helpers/vault';
import { App, Setting, language, requestUrl } from './__mocks__/obsidian';
import type { ElementStub } from './__mocks__/obsidian';

/** Behavior added in 1.2 that is not a fix for one of the audited defects (those are in defects12.test.ts). */

const asApp = (app: App): ObsidianApp => app as unknown as ObsidianApp;

async function flush(): Promise<void> {
	for (let i = 0; i < 20; i++) await Promise.resolve();
}

afterEach(() => {
	language.current = 'en';
	requestUrl.mockReset();
});

describe('i18n', () => {
	it.each([
		['pt-BR', 'Rodar prompt'],
		['pt', 'Rodar prompt'],
		['en', 'Run Prompt'],
		['fr', 'Run Prompt'],
	])('Obsidian in %s shows "%s"', (code, expected) => {
		language.current = code;
		expect(t('cmd.run')).toBe(expected);
	});

	it('both languages use the same placeholders in every message', () => {
		const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
		for (const key of Object.keys(en) as MessageKey[]) {
			expect([key, names(ptBR[key])]).toEqual([key, names(en[key])]);
		}
	});

	it('a value containing braces is inserted as-is', () => {
		expect(t('sync.done', { path: '{path}/$&' })).toBe('Synchronized: {path}/$&');
	});
});

describe('responseSection', () => {
	const label: RunLabel = { runId: 'run-1000', provider: 'OpenAI', model: 'm', timestamp: '2026-12-27 10:00' };
	const HEADING = '### OpenAI / m — 2026-12-27 10:00';

	it('replacing a placeholder keeps text typed below it during the wait', () => {
		const waiting = `${insertPlaceholder('Hi', label)}\nmy notes\n`;
		const done = replacePlaceholder(waiting, label, 'costs $& and $1');
		expect(done).toBe(`Hi\n\n<!-- pas:response -->\n## Response\n\n${HEADING}\n\ncosts $& and $1\n\nmy notes\n`);
	});

	it('an outcome is appended when the placeholder was deleted meanwhile', () => {
		expect(replacePlaceholder('Hi', label, 'A')).toBe(appendRun('Hi', label, 'A'));
	});

	it('a section written by 1.0 gains the marker above its own heading, once', () => {
		const legacy = `Hi\n\n# Response\n\n${HEADING}\n\nold\n`;
		const once = appendRun(legacy, label, 'new');
		expect(once).toBe(
			`Hi\n\n<!-- pas:response -->\n# Response\n\n${HEADING}\n\nold\n\n${HEADING}\n\nnew\n`
		);
		expect(appendRun(once, label, 'x').match(/pas:response/g)).toHaveLength(1);
	});

	it('only placeholders past the age limit are closed', () => {
		const raw = insertPlaceholder('Hi', label);
		expect(clearInterruptedRuns(raw, 60_000, 1000 + 60_000)).toBe(raw);
		expect(clearInterruptedRuns(raw, 60_000, 1000 + 60_001)).toContain('_Run interrupted');
	});
});

describe('executeRun', () => {
	const request = { profile: findProfile([], 'google')!, model: 'm', apiKey: 'a+b/c', message: cleared('p'), settings: DEFAULT_SETTINGS };

	it('survives an error page that is not JSON', async () => {
		requestUrl.mockResolvedValueOnce({
			status: 502,
			get json(): unknown {
				throw new SyntaxError('Unexpected token <');
			},
		});
		expect(await executeRun(request)).toEqual({ ok: false, reason: 'http-error', error: 'HTTP 502' });
	});

	it('removes the key, raw or percent-encoded, from every error', async () => {
		requestUrl.mockRejectedValueOnce(new Error('GET x?key=a%2Bb%2Fc failed for a+b/c'));
		const outcome = await executeRun(request);
		expect(outcome).toMatchObject({ reason: 'request-failed', error: 'GET x?key=[REDACTED] failed for [REDACTED]' });
	});
});

describe('model catalog', () => {
	it('keeps only text models from each provider list', () => {
		const ids = (provider: 'openai' | 'anthropic' | 'google', body: unknown) =>
			parseModelList(provider, body).map((m) => m.id);
		expect(
			ids('openai', {
				data: [
					{ id: 'gpt-6-luna', created: 1 },
					{ id: 'gpt-6.3-astra', created: 2 },
					{ id: 'gpt-realtime-2', created: 3 },
					{ id: 'text-embedding-4', created: 4 },
				],
			})
		).toEqual(['gpt-6.3-astra', 'gpt-6-luna']);
		expect(ids('anthropic', { data: [{ id: 'claude-x', display_name: 'X' }] })).toEqual(['claude-x']);
		expect(
			ids('google', {
				models: [
					{ name: 'models/gemini-x', supportedGenerationMethods: ['generateContent'] },
					{ name: 'models/embed', supportedGenerationMethods: ['embedContent'] },
				],
			})
		).toEqual(['gemini-x']);
	});

	it('asks the provider once a day, and falls back to the built-in list on failure', async () => {
		const app = new App();
		const catalog = new ModelCatalog(asApp(app), (id) => ({ profile: findProfile([], id)!, apiKey: 'key' }));
		requestUrl.mockRejectedValueOnce(new Error('offline'));
		expect(await catalog.list(findProfile([], 'anthropic')!)).toEqual(PROVIDER_MODELS.anthropic);

		requestUrl.mockResolvedValue({ status: 200, json: { data: [{ id: 'claude-x', display_name: 'X' }] } });
		await catalog.list(findProfile([], 'anthropic')!);
		expect(await catalog.list(findProfile([], 'anthropic')!)).toEqual([{ id: 'claude-x', label: 'X' }]);
		expect(requestUrl).toHaveBeenCalledTimes(2);
	});

	it('makes no request without a key', async () => {
		await new ModelCatalog(asApp(new App()), () => null).list(findProfile([], 'openai')!);
		expect(requestUrl).not.toHaveBeenCalled();
	});
});

describe('ProviderModelModal', () => {
	const rows = (modal: ProviderModelModal) =>
		(modal.contentEl as unknown as ElementStub).children.filter((c): c is Setting => c instanceof Setting);

	it('keeps the note\'s current model even when no list contains it', async () => {
		const onSubmit = jest.fn();
		const modal = new ProviderModelModal(asApp(new App()), onSubmit, {
			profiles: listProfiles(),
			initial: { provider: 'google', model: 'my-tuned-model' },
			loadModels: () => Promise.resolve([{ id: 'gemini-x', label: 'X' }]),
		});
		modal.open();
		await flush();
		rows(modal)[4]?.components[1]?.onClickHandler?.();
		expect(onSubmit.mock.calls).toEqual([[{ provider: 'google', model: 'my-tuned-model' }]]);
	});

	it('a typed ID wins over the list', () => {
		const onSubmit = jest.fn();
		const modal = new ProviderModelModal(asApp(new App()), onSubmit, { profiles: listProfiles() });
		modal.open();
		void rows(modal)[3]?.components[0]?.onChangeHandler?.(' gpt-next ');
		rows(modal)[4]?.components[1]?.onClickHandler?.();
		expect(onSubmit.mock.calls).toEqual([[{ provider: 'openai', model: 'gpt-next' }]]);
	});
});

describe('upgrading a 1.0 vault', () => {
	it('device data leaves the synced file, and each device keeps its own afterwards', async () => {
		const mark = { hash: 'h', mtimeMs: 1, targetPath: '/a/x.md', syncedAt: 'now' };
		const legacy = { categoryMigrationComplete: true, claudeCodeSyncFolder: '/a', claudeCodeSyncMarks: { 'x.md': mark } };
		const app = new App();
		const first = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await first.saveData(legacy);
		await first.loadSettings();
		expect(first.settings.claudeCodeSyncMarks).toEqual({ 'x.md': mark });

		const synced = (await first.loadData()) as object;
		expect(synced).not.toHaveProperty('claudeCodeSyncMarks');
		const reloaded = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await reloaded.saveData(synced);
		await reloaded.loadSettings();
		expect(reloaded.settings).toMatchObject({ claudeCodeSyncFolder: '/a', claudeCodeSyncMarks: { 'x.md': mark } });
	});

	it('an interrupted run in the note already on screen is closed even before Obsidian has indexed it', async () => {
		const app = new App();
		const file = await app.vault.create(
			'p.md',
			'---\ntype: prompt\n---\nHi\n\n## Response\n\n<!-- run:run-1000 -->\n### OpenAI / m — 2026-07-01 10:00\n\n_Running..._\n'
		);
		app.workspace.activeFile = file;
		const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await plugin.onload();
		app.workspace.triggerLayoutReady();
		await flush();
		expect(await app.vault.read(file)).toContain('_Run interrupted');
		plugin.onunload();
	});

	it('an Agent note opened without a Properties change is never written to', async () => {
		const app = new App();
		const file = await app.vault.create('a.md', '---\ntype: agent\n---\nno anchors');
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'agent' } });
		const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
		await plugin.onload();
		app.workspace.triggerLayoutReady();
		app.workspace.trigger('file-open', file);
		await flush();
		expect(await app.vault.read(file)).toBe('---\ntype: agent\n---\nno anchors');
		plugin.onunload();
	});
});
