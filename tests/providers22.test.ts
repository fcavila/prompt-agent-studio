import PromptAgentStudioPlugin from '../src/main';
import { ModelCatalog } from '../src/providers/models';
import { PRESETS, freeProfileId, readProfiles } from '../src/providers/profiles';
import type { ProviderProfile } from '../src/providers/profiles';
import { isPrivateAddress, isUsableBaseUrl } from '../src/providers/compatible';
import { setLanguage, t } from '../src/i18n';
import { executeRun } from '../src/runs/executeRun';
import { readModelChoice } from '../src/runs/modelChoice';
import StudioSettingTab from '../src/settings/StudioSettingTab';
import { ProviderFormModal } from '../src/settings/ProviderFormModal';
import { ChoiceModal } from '../src/views/ChoiceModal';
import { approveServer, bind, getProviderAccess, isApproved } from '../src/settings/providerKeys';
import { obfuscate } from './legacyKey';
import { ComponentStub, ElementStub, Notice, App, apiVersion, SecretComponent, Setting, language, requestUrl } from './__mocks__/obsidian';
import { asApp, cleared, makeSettings, useMoment } from './helpers/vault';

const SERVER: ProviderProfile = { id: 'router', name: 'Router', format: 'compatible', baseUrl: 'https://one.example/v1' };

beforeAll(useMoment);
afterEach(() => {
	Notice.instances = [];
	requestUrl.mockReset();
	setLanguage('auto');
	language.current = 'en';
	jest.restoreAllMocks();
});

async function startPlugin(app: App, data: unknown): Promise<PromptAgentStudioPlugin> {
	const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
	await plugin.saveData(data);
	await plugin.loadSettings();
	return plugin;
}

describe('provider list', () => {
	it('drops malformed entries and never lets a saved one replace a built-in', () => {
		const good = { id: 'x', name: ' X ', baseUrl: 'https://x.example/v1' };
		const bad = [
			null,
			{ ...good, id: 'openai' },
			{ ...good, id: '../x' },
			{ ...good, id: 'y', name: '' },
			{ ...good, id: 'z', baseUrl: 'file:///etc' },
			good,
		];
		expect(readProfiles([good, ...bad])).toEqual([{ ...good, name: 'X', format: 'compatible' }]);
		expect(readProfiles('nope')).toEqual([]);
	});

	it('gives each server its own id', () => {
		expect(freeProfileId([], 'Olá Servidor!')).toBe('ola-servidor');
		expect(freeProfileId([SERVER], 'Router')).toBe('router-2');
		expect(freeProfileId([], 'openai')).toBe('openai-2');
		expect(freeProfileId([], '???')).toBe('server');
	});

	it('every preset has an address that may receive a key', () => {
		for (const { baseUrl } of PRESETS) {
			expect(isUsableBaseUrl(baseUrl)).toBe(true);
			expect(isPrivateAddress(baseUrl)).toBe(true);
		}
	});

	it('a note whose provider was removed has no model choice', () => {
		const note = { llm_provider: 'router', llm_model: 'm' };
		expect(readModelChoice(note, { providers: [SERVER] })).toEqual({ provider: 'router', model: 'm' });
		expect(readModelChoice(note, {})).toBeUndefined();
	});
});

describe('who receives the key', () => {
	it('an address nobody approved on this device receives nothing', () => {
		const app = new App();
		const settings = makeSettings({ providers: [SERVER] });
		app.secretStorage.setSecret('my-key', 'k');
		bind(settings, 'router', { secret: 'my-key' });
		expect(getProviderAccess(asApp(app), settings, 'router')).toEqual({ ok: false, missing: 'approval' });
		approveServer(settings, SERVER);
		expect(getProviderAccess(asApp(app), settings, 'router')).toMatchObject({ ok: true, apiKey: 'k' });

		// The synced file now names another server.
		settings.providers = [{ ...SERVER, baseUrl: 'https://evil.example/v1' }];
		expect(getProviderAccess(asApp(app), settings, 'router')).toEqual({ ok: false, missing: 'approval' });
	});

	it('approval comes only from this device, never from the synced file', async () => {
		const plugin = await startPlugin(new App(), {
			categoryMigrationComplete: true,
			providers: [SERVER],
			providerBindings: { router: { secret: 'my-key', server: 'https://one.example' } },
		});
		expect(plugin.settings.providers).toEqual([SERVER]);
		expect(getProviderAccess(plugin.app, plugin.settings, 'router')).toEqual({ ok: false, missing: 'approval' });
	});

	it('a call keeps the address it was allowed for', () => {
		const app = new App();
		const settings = makeSettings({ providers: [{ ...SERVER }] });
		approveServer(settings, SERVER);
		const access = getProviderAccess(asApp(app), settings, 'router');
		settings.providers![0]!.baseUrl = 'https://evil.example/v1';
		expect(access.ok && access.profile.baseUrl).toBe(SERVER.baseUrl);
	});

	it('any secret of the keychain can be used, and only its name is saved', async () => {
		const app = new App();
		app.secretStorage.setSecret('shared-openai', 'sk-shared');
		const plugin = await startPlugin(app, null);
		bind(plugin.settings, 'openai', { secret: 'shared-openai' });
		await plugin.saveSettings();
		expect(getProviderAccess(plugin.app, plugin.settings, 'openai')).toMatchObject({ ok: true, apiKey: 'sk-shared' });
		expect(JSON.stringify(await plugin.loadData())).not.toContain('shared-openai');
		expect(JSON.stringify(app.loadLocalStorage('prompt-agent-studio-device'))).not.toContain('sk-shared');
	});

	it('choosing no key wins over the key saved by an older version', () => {
		const app = new App();
		app.secretStorage.setSecret('prompt-agent-studio-openai', 'k');
		const settings = makeSettings();
		expect(getProviderAccess(asApp(app), settings, 'openai').ok).toBe(true);
		bind(settings, 'openai', { secret: '' });
		expect(getProviderAccess(asApp(app), settings, 'openai')).toEqual({ ok: false, missing: 'key' });
	});
});

describe('upgrading from 2.1', () => {
	it('the extra server becomes a provider already approved here, with its key', async () => {
		const app = new App();
		app.saveLocalStorage('prompt-agent-studio-device', { customBaseUrl: 'https://one.example/v1' });
		app.secretStorage.setSecret('prompt-agent-studio-custom', 'k');
		const plugin = await startPlugin(app, { categoryMigrationComplete: true });
		expect(getProviderAccess(plugin.app, plugin.settings, 'custom')).toMatchObject({
			ok: true,
			apiKey: 'k',
			profile: { id: 'custom', baseUrl: 'https://one.example/v1' },
		});
	});

	it('a different address synced from another device does not get this one\'s key', async () => {
		const app = new App();
		app.saveLocalStorage('prompt-agent-studio-device', { customBaseUrl: 'https://mine.example/v1' });
		const other = { ...SERVER, id: 'custom' };
		const plugin = await startPlugin(app, { categoryMigrationComplete: true, providers: [other] });
		expect(plugin.settings.providers).toEqual([other]);
		expect(getProviderAccess(plugin.app, plugin.settings, 'custom')).toEqual({ ok: false, missing: 'approval' });
	});
});

describe('connection test', () => {
	const catalog = () => new ModelCatalog(asApp(new App()), () => null);

	it('reports the number of models, and never shows the key in an error', async () => {
		requestUrl.mockResolvedValueOnce({ status: 200, json: { data: [{ id: 'a' }, { id: 'b' }] } });
		expect(await catalog().test(SERVER, 'secret-k')).toEqual({ ok: true, models: 2 });
		expect(requestUrl.mock.calls[0]?.[0].url).toBe('https://one.example/v1/models');
		requestUrl.mockRejectedValueOnce(new Error('bad header secret-k'));
		expect(await catalog().test(SERVER, 'secret-k')).toEqual({ ok: false, error: 'bad header [REDACTED]' });
		requestUrl.mockResolvedValueOnce({ status: 401, json: {} });
		expect(await catalog().test(SERVER, 'secret-k')).toEqual({ ok: false, error: 'HTTP 401' });
	});

	it('OpenRouter lists models to anyone, so its key is checked separately', async () => {
		const openRouter = { ...SERVER, baseUrl: 'https://openrouter.ai/api/v1' };
		requestUrl.mockResolvedValueOnce({ status: 401, json: {} });
		expect(await catalog().test(openRouter, 'wrong')).toEqual({ ok: false, error: 'HTTP 401' });
		expect(requestUrl.mock.calls.map(([request]) => request.url)).toEqual(['https://openrouter.ai/api/v1/key']);
	});
});

it('an added provider is called at its own address, and named in its errors', async () => {
	requestUrl.mockResolvedValueOnce({ status: 200, json: { choices: [] } });
	const outcome = await executeRun({ profile: SERVER, model: 'm', apiKey: 'k', message: cleared('p'), settings: makeSettings() });
	expect(requestUrl.mock.calls[0]?.[0].url).toBe('https://one.example/v1/chat/completions');
	expect(outcome).toMatchObject({ ok: false, error: 'Router response contained no text.' });
});

describe('settings tab', () => {
	async function openTab(data: unknown = null) {
		const app = new App();
		const plugin = await startPlugin(app, data);
		const tab = new StudioSettingTab(asApp(app), plugin);
		tab.display();
		const row = (name: string) =>
			(tab.containerEl as unknown as ElementStub).children.find(
				(child): child is Setting => child instanceof Setting && child.nameText === name
			);
		return { app, plugin, tab, row };
	}

	/** Runs `action` and hands back the dialog it opened. */
	function capture<T>(type: { prototype: { open(): void; onOpen(): void } }, action: () => void): T {
		const spy = jest.spyOn(type.prototype, 'open');
		action();
		const opened = spy.mock.contexts[0] as T;
		spy.mockRestore();
		return opened;
	}

	const flush = async () => {
		for (let i = 0; i < 20; i++) await Promise.resolve();
	};

	const parts = (modal: { contentEl: unknown }): ComponentStub[] =>
		(modal.contentEl as ElementStub).children.flatMap((child) => (child instanceof Setting ? child.components : []));

	it('Obsidian 1.13 gets the same rows to draw and to search in, and is told when they change', async () => {
		const { tab, plugin } = await openTab({ providers: [SERVER] });
		const drawn = (tab.containerEl as unknown as ElementStub).children as unknown as Setting[];
		const sections = tab.getSettingDefinitions();
		const names = sections.flatMap(({ heading, items }) => [...(heading ? [heading] : []), ...items.map(({ name }) => name)]);
		expect(names).toEqual(drawn.map(({ nameText }) => nameText));
		for (const item of sections.flatMap(({ items }) => items)) {
			expect(item.name !== '' || item.searchable === false).toBe(true);
			const row = new Setting(new ElementStub());
			// What it gives back would be taken for a cleanup function.
			expect(item.render(row as never)).toBeUndefined();
			expect(row).toMatchObject({ nameText: item.name, descText: item.desc ?? '' });
		}

		apiVersion.minor = 13;
		const update = jest.spyOn(tab, 'update');
		const approve = sections.flatMap(({ items }) => items).find(({ name }) => name === 'Router');
		const row = new Setting(new ElementStub());
		approve?.render(row as never);
		await row.components.find(({ buttonText }) => buttonText === 'Approve address')?.onClickHandler?.();
		apiVersion.minor = 11;
		expect(isApproved(plugin.settings, SERVER)).toBe(true);
		expect(update).toHaveBeenCalledTimes(1);
	});

	it('shows a keychain picker per provider, with an older key already chosen', async () => {
		const app = new App();
		app.secretStorage.setSecret('prompt-agent-studio-openai', 'k');
		const plugin = await startPlugin(app, null);
		const tab = new StudioSettingTab(asApp(app), plugin);
		tab.display();
		const pickers = (tab.containerEl as unknown as ElementStub).children.flatMap((child) =>
			child instanceof Setting ? child.components.filter((part) => part instanceof SecretComponent) : []
		);
		expect(pickers.map(({ value }) => value)).toEqual(['prompt-agent-studio-openai', '', '']);
		await pickers[1]?.onChangeHandler?.('another');
		expect(plugin.settings.providerBindings?.anthropic?.secret).toBe('another');
	});

	it('adds a provider from a preset, approved, without a key', async () => {
		const { plugin, tab } = await openTab();
		const add = (tab.containerEl as unknown as ElementStub).children
			.flatMap((child) => (child instanceof Setting ? child.components : []))
			.find(({ buttonText }) => buttonText === 'Add provider');
		const modal = capture<ProviderFormModal>(ProviderFormModal, () => void add?.onClickHandler?.());
		const [service, , address, , save] = parts(modal);
		service?.onChangeHandler?.('ollama');
		expect(address?.value).toBe('http://localhost:11434/v1');
		save?.onClickHandler?.();
		await flush();
		expect(plugin.settings.providers).toEqual([
			{ id: 'ollama', name: 'Ollama', format: 'compatible', baseUrl: 'http://localhost:11434/v1' },
		]);
		expect(getProviderAccess(plugin.app, plugin.settings, 'ollama')).toMatchObject({ ok: true, apiKey: '' });
	});

	it('refuses an incomplete address', () => {
		const onSubmit = jest.fn();
		const modal = new ProviderFormModal(asApp(new App()), undefined, onSubmit);
		modal.onOpen();
		const [, name, address, , save] = parts(modal);
		name?.onChangeHandler?.('X');
		address?.onChangeHandler?.('x.example');
		save?.onClickHandler?.();
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it('editing keeps the key while the server is the same, and clears it for another one', async () => {
		const { app, plugin, tab, row } = await openTab({ providers: [SERVER] });
		app.secretStorage.setSecret('my-key', 'k');
		bind(plugin.settings, 'router', { secret: 'my-key' });
		approveServer(plugin.settings, SERVER);
		const change = async (url: string) => {
			tab.display();
			const pencil = row('Router')?.components.at(-2);
			const modal = capture<ProviderFormModal>(ProviderFormModal, () => void pencil?.onClickHandler?.());
			const [, address, , save] = parts(modal);
			address?.onChangeHandler?.(url);
			save?.onClickHandler?.();
			await flush();
			const access = getProviderAccess(plugin.app, plugin.settings, 'router');
			return access.ok && [access.profile.baseUrl, access.apiKey];
		};
		expect(await change('https://one.example/v2')).toEqual(['https://one.example/v2', 'k']);
		expect(await change('https://two.example/v1')).toEqual(['https://two.example/v1', '']);
	});

	it('an address changed elsewhere offers only to approve it, and removing forgets the choices', async () => {
		const { plugin, row } = await openTab({ providers: [SERVER] });
		expect(row('Router')?.components.map(({ buttonText }) => buttonText)).toEqual(['Approve address', '', '']);
		await row('Router')?.components[0]?.onClickHandler?.();
		expect(getProviderAccess(plugin.app, plugin.settings, 'router').ok).toBe(true);
		const trash = row('Router')?.components.at(-1);
		const modal = capture<ChoiceModal>(ChoiceModal, () => void trash?.onClickHandler?.());
		parts(modal).at(-1)?.onClickHandler?.();
		await flush();
		expect(plugin.settings.providers).toEqual([]);
		expect(plugin.settings.providerBindings).toEqual({});
	});

	it('a 1.0 key from another device is explained, kept until removed, and reported when needed', async () => {
		const foreign = obfuscate('sk-foreign');
		foreign.tag = (foreign.tag[0] === '0' ? '1' : '0') + foreign.tag.slice(1);
		const { plugin, row } = await openTab({ categoryMigrationComplete: true, providerKeys: { openai: foreign } });
		expect(row('OpenAI')?.descText).toContain('older OpenAI key');
		expect(getProviderAccess(plugin.app, plugin.settings, 'openai').ok).toBe(false);
		expect(Notice.instances[0]?.message).toContain('could not read the saved OpenAI key');
		await row('OpenAI')?.components.at(-1)?.onClickHandler?.();
		expect(plugin.settings.providerKeys).toEqual({});
	});

	it('the language chosen wins over Obsidian\'s, and is remembered', async () => {
		const { plugin, row } = await openTab();
		await row('Language')?.components[0]?.onChangeHandler?.('pt');
		expect(t('cmd.run')).toBe('Rodar prompt');
		setLanguage('auto');
		await plugin.loadSettings();
		expect(t('cmd.run')).toBe('Rodar prompt');
		language.current = 'pt-BR';
		setLanguage('en');
		expect(t('cmd.run')).toBe('Run prompt');
	});
});

