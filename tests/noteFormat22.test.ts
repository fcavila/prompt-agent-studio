import PromptAgentStudioPlugin from '../src/main';
import { generateAgentBody, parseAgentSections } from '../src/agents/agentAnchors';
import { generateExampleBase } from '../src/bases/exampleBase';
import { ChoiceModal } from '../src/settings/ChoiceModal';
import StudioSettingTab from '../src/settings/StudioSettingTab';
import { moveProblem, moveRootFolder } from '../src/storage/moveRoot';
import { changelogsFolder, cleanRootFolder, libraryBasePath, setNoteFormat, studioFolder, versionsFolder } from '../src/storage/paths';
import { readProperty, writeProperty } from '../src/storage/properties';
import { VaultStorage } from '../src/storage/vaultStorage';
import { App, Notice, Setting, language } from './__mocks__/obsidian';
import type { ElementStub, TFile } from './__mocks__/obsidian';
import { asApp, useMoment } from './helpers/vault';

beforeAll(useMoment);
afterEach(() => {
	language.current = 'en';
	setNoteFormat({ root: 'Agentes de IA', language: 'pt' });
	Notice.instances = [];
	jest.restoreAllMocks();
});

async function start(app: App, data: unknown = null): Promise<PromptAgentStudioPlugin> {
	const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
	await plugin.saveData(data);
	await plugin.loadSettings();
	return plugin;
}

describe('which folder and names a vault uses', () => {
	it('an existing install keeps its folder and Portuguese names, whatever the language', async () => {
		const { settings } = await start(new App(), { categoryMigrationComplete: true });
		expect(settings).toMatchObject({ rootFolder: 'Agentes de IA', noteLanguage: 'pt' });
		expect([studioFolder(), versionsFolder()]).toEqual(['Agentes de IA/Studio', 'Agentes de IA/Snapshots']);
		expect(settings.changelogFolder).toBe('Agentes de IA/Versionamento');
	});

	it('so does a reinstall over a vault that already has the notes', async () => {
		const app = new App();
		await app.vault.createFolder('Agentes de IA/Studio');
		expect((await start(app)).settings.rootFolder).toBe('Agentes de IA');
	});

	it.each([
		['en', 'en', 'AI Studio/Changelogs'],
		['pt-BR', 'pt', 'AI Studio/Versionamento'],
	])('a new install in %s writes %s names', async (code, names, changelogs) => {
		language.current = code;
		const app = new App();
		const plugin = await start(app);
		expect(plugin.settings).toMatchObject({ rootFolder: 'AI Studio', noteLanguage: names, changelogFolder: changelogs });

		// The choice is the vault's: another device in another language reads the same names.
		await plugin.saveSettings();
		language.current = code === 'en' ? 'pt-BR' : 'en';
		const other = await start(new App(), await plugin.loadData());
		expect(other.settings).toMatchObject({ rootFolder: 'AI Studio', noteLanguage: names });
	});

	it.each([
		['Work/AI', 'Work/AI'],
		[' AI ', 'AI'],
		['../out', undefined],
		['.obsidian/x', undefined],
		['a:b', undefined],
		['a#b', undefined],
		['', undefined],
	])('folder "%s" becomes %s', (typed, expected) => expect(cleanRootFolder(typed)).toBe(expected));
});

describe('notes in both languages', () => {
	it('properties are read by either name, and written by the one the note has', () => {
		setNoteFormat({ root: 'AI Studio', language: 'en' });
		const old: Record<string, unknown> = { descricao: 'a' };
		expect(readProperty(old, 'description')).toBe('a');
		writeProperty(old, 'description', 'b');
		expect(old).toEqual({ descricao: 'b' });
		const fresh: Record<string, unknown> = {};
		writeProperty(fresh, 'description', 'c');
		expect(fresh).toEqual({ description: 'c' });
	});

	it('agents written in one language are read while the vault uses the other', () => {
		const portuguese = generateAgentBody();
		setNoteFormat({ root: 'AI Studio', language: 'en' });
		const english = generateAgentBody();
		expect(english).not.toBe(portuguese);
		expect(parseAgentSections(portuguese)).toMatchObject({ ok: true });
		setNoteFormat({ root: 'AI Studio', language: 'pt' });
		expect(parseAgentSections(english)).toMatchObject({ ok: true });
	});
});

describe('changing the folder', () => {
	async function vaultWithNotes() {
		const app = new App();
		const plugin = await start(app, { categoryMigrationComplete: true });
		await app.vault.createFolder('Agentes de IA');
		await app.vault.createFolder('Agentes de IA/Studio');
		await app.vault.create('Agentes de IA/Studio/p.md', '---\ntype: prompt\n---\noi');
		const version = '---\ntype: version\nversao_de: Agentes de IA/Studio/p.md\n---\noi';
		await app.vault.create('Agentes de IA/Snapshots/p-v1.md', version);
		await app.vault.create(libraryBasePath(), generateExampleBase());
		const read = (path: string) => app.vault.read(app.vault.getAbstractFileByPath(path) as TFile);
		return { app, plugin, read };
	}

	it('moves the notes, and what points to them follows', async () => {
		const { app, read } = await vaultWithNotes();
		app.metadataCache.setFileCache('AI/Snapshots/p-v1.md', {
			frontmatter: { type: 'version', versao_de: 'Agentes de IA/Studio/p.md' },
		});
		await moveRootFolder(asApp(app), new VaultStorage(asApp(app)), 'Agentes de IA', 'AI');
		expect(await read('AI/Studio/p.md')).toContain('oi');
		expect(await read('AI/Snapshots/p-v1.md')).toContain('versao_de: AI/Studio/p.md');
		expect(await read('AI/prompt-agent-studio.base')).toContain('file.folder == "AI/Studio"');
	});

	it('refuses to move over another folder or into itself', async () => {
		const { app } = await vaultWithNotes();
		await app.vault.createFolder('Taken');
		expect(moveProblem(asApp(app), 'Agentes de IA', 'Taken')).toContain('already exists');
		expect(moveProblem(asApp(app), 'Agentes de IA', 'Agentes de IA/x')).toContain('inside the current one');
		expect(moveProblem(asApp(app), 'Agentes de IA', 'Agentes de IA 2')).toBeUndefined();
	});

	it.each([
		['Move everything', 'Novo/Studio/p.md'],
		['Only use it for new notes', 'Agentes de IA/Studio/p.md'],
		['Cancel', 'Agentes de IA/Studio/p.md'],
	])('the settings ask first; "%s" leaves the note at %s', async (answer, where) => {
		const { app, plugin } = await vaultWithNotes();
		const tab = new StudioSettingTab(asApp(app), plugin);
		tab.display();
		const open = jest.spyOn(ChoiceModal.prototype, 'open');
		const row = (tab.containerEl as unknown as ElementStub).children.find(
			(child): child is Setting => child instanceof Setting && child.nameText === 'Folder'
		);
		row?.components[0]?.setValue('Novo');
		row?.components[0]?.inputEl.dispatch('blur');
		expect(plugin.settings.rootFolder).toBe('Agentes de IA');
		const buttons = ((open.mock.contexts[0] as ChoiceModal).contentEl as unknown as ElementStub).children.flatMap((child) =>
			child instanceof Setting ? child.components : []
		);
		buttons.find(({ buttonText }) => buttonText === answer)?.onClickHandler?.();
		for (let i = 0; i < 60; i++) await Promise.resolve();
		expect(app.vault.getAbstractFileByPath(where)).not.toBeNull();
		const folder = answer === 'Cancel' ? 'Agentes de IA' : 'Novo';
		expect(plugin.settings).toMatchObject({ rootFolder: folder, changelogFolder: `${folder}/Versionamento` });
		expect(changelogsFolder()).toBe(`${folder}/Versionamento`);
	});
});
