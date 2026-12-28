import fs from 'fs';
import os from 'os';
import path from 'path';
import type { App as ObsidianApp } from 'obsidian';
import type PromptAgentStudioPlugin from '../src/main';
import StudioSettingTab from '../src/settings/StudioSettingTab';
import { migrateLegacyKeys } from '../src/settings/providerKeys';
import { DEFAULT_SETTINGS, type PluginSettings } from '../src/settings/settingsSchema';
import { obfuscate } from './legacyKey';
import { App, ElementStub, Notice, Platform, Setting } from './__mocks__/obsidian';

/**
 * Fake plugin object — deliberately NOT a real `PromptAgentStudioPlugin`
 * instance (RESEARCH.md Wave-0 open item: instantiating the real Plugin
 * subclass would require a full `Plugin` base mock this phase doesn't
 * need). Scoped to exactly what `StudioSettingTab` reads/calls:
 * `settings` and `saveSettings()`.
 */
function makeSettingTab(): {
	app: App;
	tab: StudioSettingTab;
	plugin: { settings: PluginSettings; saveCalls: number; saveSettings: () => Promise<void> };
} {
	const app = new App();
	const plugin = {
		app,
		settings: structuredClone(DEFAULT_SETTINGS),
		saveCalls: 0,
		applyNoteFormat: () => undefined,
		governance: { settingsSections: () => [] },
		async saveSettings(): Promise<void> {
			this.saveCalls++;
		},
	};
	const tab = new StudioSettingTab(
		app as unknown as ObsidianApp,
		plugin as unknown as PromptAgentStudioPlugin
	);
	return { app, tab, plugin };
}

const secret = (app: App) => app.secretStorage.getSecret('prompt-agent-studio-openai');
const asApp = (app: App) => app as unknown as ObsidianApp;

describe('StudioSettingTab', () => {
	afterEach(() => {
		// Reset the shared mutable mock state (RESEARCH.md Pitfall 1/3) so
		// mobile/Notice assertions in one test never leak into the next.
		Platform.isDesktopApp = true;
		Platform.isMobileApp = false;
		Notice.instances = [];
	});

	it('migration moves a readable 1.0 key and never overwrites a newer one', () => {
		const { app, plugin } = makeSettingTab();
		plugin.settings.providerKeys = { openai: obfuscate('sk-old'), google: obfuscate('goog-old') };
		app.secretStorage.setSecret('prompt-agent-studio-google', 'goog-new');

		expect(migrateLegacyKeys(asApp(app), plugin.settings)).toBe(true);
		expect(secret(app)).toBe('sk-old');
		expect(app.secretStorage.getSecret('prompt-agent-studio-google')).toBe('goog-new');
		expect(plugin.settings.providerKeys).toEqual({});
	});

	it('migration keeps the 1.0 copy when secret storage does not hold the value', () => {
		const { app, plugin } = makeSettingTab();
		plugin.settings.providerKeys = { openai: 'sk-old' };
		app.secretStorage.setSecret = () => undefined;
		expect(migrateLegacyKeys(asApp(app), plugin.settings)).toBe(false);
		expect(plugin.settings.providerKeys.openai).toBe('sk-old');
	});

	it.each([
		['Time limit', 'requestTimeoutMinutes'],
		['Maximum answer size', 'maxOutputTokens'],
	] as const)('%s: saves a whole number, clears on empty, and refuses anything else', (name, key) => {
		const { tab, plugin } = makeSettingTab();
		tab.display();
		const row = (tab.containerEl as unknown as ElementStub).children.find(
			(child): child is Setting => child instanceof Setting && child.nameText === name
		);
		const text = row?.components[0];
		const type = (value: string) => {
			text?.setValue(value);
			text?.inputEl.dispatch('blur');
			return plugin.settings[key];
		};
		expect(type('25')).toBe(25);
		for (const bad of ['0', '-3', '2.5', 'abc']) expect(type(bad)).toBe(25);
		expect(text?.value).toBe('25');
		expect(type('')).toBeUndefined();
	});
});

// Phase 8, Plan 08-03 — Claude Code agents folder field (D-01/D-03). Mirrors
// the provider-row precedent above: a `Setting` found by walking
// `containerEl.children`, a text component read via `.components[0]`, and a
// `blur` dispatched on `inputEl` (the mock's "record the handler, let the
// test invoke it directly" convention).
describe('StudioSettingTab — Claude Code agents folder field (Phase 8, D-01/D-03)', () => {
	afterEach(() => {
		Platform.isDesktopApp = true;
	});

	function findSyncFolderSetting(containerEl: ElementStub): Setting {
		const setting = containerEl.children.find(
			(child): child is Setting => child instanceof Setting && child.nameText === 'Claude Code'
		);
		if (!setting) {
			throw new Error('Claude Code agents folder Setting not found in containerEl.children');
		}
		return setting;
	}

	it('display() renders the field pre-filled with the persisted value', () => {
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = '/tmp/existing-agents-folder';
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const setting = findSyncFolderSetting(containerEl);
		expect(setting.components[0]?.value).toBe('/tmp/existing-agents-folder');
	});

	it('blur persists the typed path and calls saveSettings exactly once', () => {
		const { tab, plugin } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const text = findSyncFolderSetting(containerEl).components[0];
		text?.setValue('C:/tmp/agents');
		const savesBefore = plugin.saveCalls;
		text?.inputEl.dispatch('blur');

		expect(plugin.settings.claudeCodeSyncFolder).toBe('C:/tmp/agents');
		expect(plugin.saveCalls).toBe(savesBefore + 1);
	});

	it('trims leading/trailing whitespace before persisting', () => {
		const { tab, plugin } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const text = findSyncFolderSetting(containerEl).components[0];
		text?.setValue('  C:/tmp/agents  ');
		text?.inputEl.dispatch('blur');

		expect(plugin.settings.claudeCodeSyncFolder).toBe('C:/tmp/agents');
	});

	it('an all-whitespace value persists as an empty string', () => {
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = '/tmp/existing-agents-folder';
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const text = findSyncFolderSetting(containerEl).components[0];
		text?.setValue('   ');
		text?.inputEl.dispatch('blur');

		expect(plugin.settings.claudeCodeSyncFolder).toBe('');
	});

	it('D-03: with Platform.isDesktopApp false, display() does not render the folder field, while provider rows still render normally', () => {
		Platform.isDesktopApp = false;
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const settingsRendered = containerEl.children.filter((child): child is Setting => child instanceof Setting);
		// Only the destination folders need a desktop.
		expect(settingsRendered.some((setting) => setting.nameText === 'OpenAI')).toBe(true);
		expect(settingsRendered.some((setting) => setting.nameText === 'Changelog destination')).toBe(true);
		expect(settingsRendered.some((setting) => setting.nameText === 'Claude Code')).toBe(false);
	});

	it('a second display() (tab reopened) re-renders the field pre-filled with the persisted value, without duplicating it', () => {
		const { tab } = makeSettingTab();
		tab.display();

		let containerEl = tab.containerEl as unknown as ElementStub;
		const text = findSyncFolderSetting(containerEl).components[0];
		text?.setValue('C:/tmp/reopen-test');
		text?.inputEl.dispatch('blur');

		tab.display(); // reopen

		containerEl = tab.containerEl as unknown as ElementStub;
		const allFolderSettings = containerEl.children.filter(
			(child): child is Setting => child instanceof Setting && child.nameText === 'Claude Code'
		);
		expect(allFolderSettings.length).toBe(1);
		expect(allFolderSettings[0]?.components[0]?.value).toBe('C:/tmp/reopen-test');
	});
});

// Phase 8, Plan 08-03 Task 2 — D-04 in-place validation status, reusing the
// exact same `checkSyncFolder()` the orchestrator (`syncClaudeCodeAgent.ts`)
// consults at sync time, against a REAL temp directory (same discipline as
// `tests/claudeCodeSync.test.ts`, never a mocked filesystem module).
describe('StudioSettingTab — Claude Code agents folder status (Phase 8, D-04)', () => {
	let tmpDir: string;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-settings-sync-status-'));
	});

	afterEach(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
		Platform.isDesktopApp = true;
	});

	function findStatusEl(containerEl: ElementStub): ElementStub {
		const statusEl = containerEl.children.flatMap((row) => (row as unknown as Setting).descEl.children).find(
			(child): child is ElementStub => child instanceof ElementStub && child.cls === 'studio-sync-folder-status'
		);
		if (!statusEl) {
			throw new Error('studio-sync-folder-status element not found in containerEl.children');
		}
		return statusEl;
	}

	it('a real directory shows a found status citing the path, with no error class', () => {
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = tmpDir;
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const statusEl = findStatusEl(containerEl);
		expect(statusEl.text).toBe(`Folder found: ${tmpDir}`);
		expect(statusEl.hasClass('is-error')).toBe(false);
	});

	it('a nonexistent path shows a missing status citing the path, with the error class', () => {
		const missing = path.join(tmpDir, 'does-not-exist');
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = missing;
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const statusEl = findStatusEl(containerEl);
		expect(statusEl.text).toBe(`Folder does not exist: ${missing}`);
		expect(statusEl.hasClass('is-error')).toBe(true);
	});

	it('a path pointing at a regular file shows a not-a-directory status, with the error class', () => {
		const filePath = path.join(tmpDir, 'a-file.txt');
		fs.writeFileSync(filePath, 'hi');
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = filePath;
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const statusEl = findStatusEl(containerEl);
		expect(statusEl.text).toBe(`Path exists but is not a folder: ${filePath}`);
		expect(statusEl.hasClass('is-error')).toBe(true);
	});

	it('an empty value shows a guidance status, never treated as an error', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const statusEl = findStatusEl(containerEl);
		expect(statusEl.text).toBe('No folder set.');
		expect(statusEl.hasClass('is-error')).toBe(false);
	});

	it('typing a new path and blurring recalculates the status without a fresh display()', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const text = containerEl.children.find(
			(child): child is Setting => child instanceof Setting && child.nameText === 'Claude Code'
		)?.components[0];
		text?.setValue(tmpDir);
		text?.inputEl.dispatch('blur');

		const statusEl = findStatusEl(containerEl);
		expect(statusEl.text).toBe(`Folder found: ${tmpDir}`);
	});

	it('a second display() recomputes the status — a directory deleted between two opens shows as missing on reopen', () => {
		const deletable = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-settings-sync-deletable-'));
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = deletable;
		tab.display();

		let containerEl = tab.containerEl as unknown as ElementStub;
		expect(findStatusEl(containerEl).text).toBe(`Folder found: ${deletable}`);

		fs.rmSync(deletable, { recursive: true, force: true });
		tab.display(); // reopen

		containerEl = tab.containerEl as unknown as ElementStub;
		expect(findStatusEl(containerEl).text).toBe(`Folder does not exist: ${deletable}`);
		expect(findStatusEl(containerEl).hasClass('is-error')).toBe(true);
	});

	it('never creates the directory it validates — running display() against a nonexistent path leaves it nonexistent on disk', () => {
		const neverCreated = path.join(tmpDir, 'must-not-be-created');
		const { tab, plugin } = makeSettingTab();
		plugin.settings.claudeCodeSyncFolder = neverCreated;

		tab.display();

		expect(fs.existsSync(neverCreated)).toBe(false);
	});
});

describe('StudioSettingTab — changelog destination and folder', () => {
	function findSetting(containerEl: ElementStub, name: string): Setting {
		const found = containerEl.children.find(
			(child): child is Setting => child instanceof Setting && child.nameText === name
		);
		if (!found) throw new Error(`setting not rendered: ${name}`);
		return found;
	}

	function findChangelogStatus(containerEl: ElementStub): ElementStub {
		const found = containerEl.children.flatMap((row) => (row as unknown as Setting).descEl.children).find(
			(child): child is ElementStub => child instanceof ElementStub && child.cls === 'studio-changelog-folder-status'
		);
		if (!found) throw new Error('changelog status div not rendered');
		return found;
	}

	it('defaults: dropdown offers note/external and is pre-selected with the stored target ("note")', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const dropdown = findSetting(containerEl, 'Changelog destination').components[0];
		expect(dropdown?.options.map((option) => option.value)).toEqual(['note', 'external']);
		expect(dropdown?.value).toBe('note');
	});

	it('onChange saves the target immediately; an unknown value falls back to "note"', async () => {
		const { tab, plugin } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const dropdown = findSetting(containerEl, 'Changelog destination').components[0];
		await dropdown?.onChangeHandler?.('external');
		expect(plugin.settings.changelogTarget).toBe('external');
		expect(plugin.saveCalls).toBe(1);

		await dropdown?.onChangeHandler?.('garbage');
		expect(plugin.settings.changelogTarget).toBe('note');
	});

	it('folder field saves on blur, trimmed; an empty value falls back to the default folder', () => {
		const { tab, plugin } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const text = findSetting(containerEl, 'Changelog folder').components[0];

		text?.setValue('  Notas/Historico  ');
		text?.inputEl.dispatch('blur');
		expect(plugin.settings.changelogFolder).toBe('Notas/Historico');

		text?.setValue('   ');
		text?.inputEl.dispatch('blur');
		expect(plugin.settings.changelogFolder).toBe(DEFAULT_SETTINGS.changelogFolder);
		expect(text?.value).toBe(DEFAULT_SETTINGS.changelogFolder);
	});

	it('status says whether the folder exists in the vault, without creating it', async () => {
		const { app, tab, plugin } = makeSettingTab();
		tab.display();
		let containerEl = tab.containerEl as unknown as ElementStub;
		expect(findChangelogStatus(containerEl).text).toBe(
			`Folder will be created on the first external stamp: ${plugin.settings.changelogFolder}`
		);
		expect(app.vault.getAbstractFileByPath(plugin.settings.changelogFolder)).toBeNull();

		await app.vault.createFolder(plugin.settings.changelogFolder);
		tab.display();
		containerEl = tab.containerEl as unknown as ElementStub;
		expect(findChangelogStatus(containerEl).text).toBe(`Folder found: ${plugin.settings.changelogFolder}`);
	});
});