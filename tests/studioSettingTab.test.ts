import fs from 'fs';
import os from 'os';
import path from 'path';
import type { App as ObsidianApp } from 'obsidian';
import type PromptAgentStudioPlugin from '../src/main';
import StudioSettingTab from '../src/settings/StudioSettingTab';
import { getProviderKey, migrateLegacyKeys } from '../src/settings/providerKeys';
import { DEFAULT_SETTINGS, type PluginSettings } from '../src/settings/settingsSchema';
import { obfuscate } from '../src/settings/secretStore';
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

	it('banner: says where keys are kept, before any provider row', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const banner = containerEl.children[0] as ElementStub;

		expect(banner.cls).toBe('studio-key-notice');
		expect((banner.children[0] as ElementStub).text).toBe('API keys are stored on this device.');
		expect(containerEl.children[1]).toBeInstanceOf(Setting);
	});

	it('mask: every provider row text input defaults to type="password"', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		// [08-03]: slice(1, 4), not slice(1) — the Claude Code sync folder
		// field (D-01) now follows the 3 provider rows as a 5th child.
		const providerRows = containerEl.children.slice(1, 4) as Setting[];

		expect(providerRows.length).toBe(3);
		for (const row of providerRows) {
			expect(row.components[0]?.inputEl.type).toBe('password');
		}
	});

	it('persist: a typed key goes to secret storage and never to the synced settings', async () => {
		const { app, tab, plugin } = makeSettingTab();
		plugin.settings.providerKeys.openai = 'sk-old';
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const openaiRow = containerEl.children[1] as Setting;
		await openaiRow.components[0]?.onChangeHandler?.('sk-test-sample-key-1234');

		expect(secret(app)).toBe('sk-test-sample-key-1234');
		expect(plugin.settings.providerKeys).toEqual({});
	});

	it('toggle: reveal button flips inputEl.type "password" -> "text" -> "password" AND shows/hides the real plaintext (CR-01)', async () => {
		const { app, tab, plugin } = makeSettingTab();
		tab.display();

		let containerEl = tab.containerEl as unknown as ElementStub;
		let openaiRow = containerEl.children[1] as Setting;
		await openaiRow.components[0]?.onChangeHandler?.('sk-reveal-me-1234');

		// Re-render so the row picks up the masked-placeholder display path,
		// matching how a previously-saved key is actually presented on open.
		tab.display();
		containerEl = tab.containerEl as unknown as ElementStub;
		openaiRow = containerEl.children[1] as Setting;
		const textComponent = openaiRow.components[0];
		const revealBtn = openaiRow.components[1];

		expect(textComponent?.inputEl.type).toBe('password');
		expect(textComponent?.value).toBe('••••••••');

		revealBtn?.onClickHandler?.();
		expect(textComponent?.inputEl.type).toBe('text');
		// The whole point of reveal is showing the real key, not the masked
		// stand-in string rendered as plain text (CR-01 regression guard).
		expect(textComponent?.value).toBe('sk-reveal-me-1234');
		expect(getProviderKey(asApp(app), plugin.settings, 'openai')).toBe(textComponent?.value);

		revealBtn?.onClickHandler?.();
		expect(textComponent?.inputEl.type).toBe('password');
		expect(textComponent?.value).toBe('••••••••');
	});

	it('reveal on an unconfigured row shows nothing (no literal placeholder text as "revealed")', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const openaiRow = containerEl.children[1] as Setting;
		const textComponent = openaiRow.components[0];
		const revealBtn = openaiRow.components[1];

		revealBtn?.onClickHandler?.();
		expect(textComponent?.inputEl.type).toBe('text');
		expect(textComponent?.value).toBe('');
	});

	it('clear-on-focus: focusing a masked row clears the placeholder so editing never corrupts the stored key (CR-02)', async () => {
		const { app, tab } = makeSettingTab();
		tab.display();

		let containerEl = tab.containerEl as unknown as ElementStub;
		let openaiRow = containerEl.children[1] as Setting;
		await openaiRow.components[0]?.onChangeHandler?.('sk-original-key');

		tab.display();
		containerEl = tab.containerEl as unknown as ElementStub;
		openaiRow = containerEl.children[1] as Setting;
		const textComponent = openaiRow.components[0];

		expect(textComponent?.value).toBe('••••••••');
		textComponent?.inputEl.dispatch('focus');
		expect(textComponent?.value).toBe('');

		// Typing a real key after the focus-clear saves cleanly, not a
		// corrupted placeholder fragment.
		await textComponent?.onChangeHandler?.('sk-replacement-key');
		expect(secret(app)).toBe('sk-replacement-key');
	});

	it('leaving a focused row without typing puts the mask back and keeps the key', async () => {
		const { app, tab } = makeSettingTab();
		app.secretStorage.setSecret('prompt-agent-studio-openai', 'sk-kept');
		tab.display();
		const text = ((tab.containerEl as unknown as ElementStub).children[1] as Setting).components[0];
		text?.inputEl.dispatch('focus');
		text?.inputEl.dispatch('blur');
		expect(text?.value).toBe('••••••••');
		expect(secret(app)).toBe('sk-kept');
	});

	it('rejects a save whose value still contains the masked-placeholder character (CR-02 backstop)', async () => {
		const { app, tab } = makeSettingTab();
		tab.display();

		let containerEl = tab.containerEl as unknown as ElementStub;
		let openaiRow = containerEl.children[1] as Setting;
		await openaiRow.components[0]?.onChangeHandler?.('sk-original-key');

		tab.display();
		containerEl = tab.containerEl as unknown as ElementStub;
		openaiRow = containerEl.children[1] as Setting;

		// Simulate an in-place edit of the masked placeholder WITHOUT the
		// clear-on-focus event firing first (defense in depth).
		await openaiRow.components[0]?.onChangeHandler?.('•••••••X');

		expect(secret(app)).toBe('sk-original-key'); // unchanged
		expect(Notice.instances.some((n) => n.message.includes('not saved'))).toBe(true);
		expect(Notice.instances.every((n) => !n.message.includes('•••••••X'))).toBe(true);
	});

	it('remove button re-enables immediately after adding a key, without a manual re-display() (WR-01)', async () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const openaiRow = containerEl.children[1] as Setting;
		const removeBtn = openaiRow.components[2];

		expect(removeBtn?.disabled).toBe(true);
		await openaiRow.components[0]?.onChangeHandler?.('sk-fresh-key');
		// No tab.display() call here — the same row instance must reflect the
		// new state on its own.
		expect(removeBtn?.disabled).toBe(false);
	});

	it('save failure surfaces a Notice instead of throwing unhandled (WR-02)', async () => {
		const { app, tab } = makeSettingTab();
		app.secretStorage.setSecret = () => {
			throw new Error('disk full');
		};
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const openaiRow = containerEl.children[1] as Setting;

		await expect(openaiRow.components[0]?.onChangeHandler?.('sk-will-fail-to-save')).resolves.not.toThrow();
		expect(Notice.instances.some((n) => n.message.includes('OpenAI') && n.message.includes('disk full'))).toBe(
			true
		);
	});

	it('remove: deletes the provider entry, saves, and records a removal Notice with no key value', async () => {
		const { app, tab } = makeSettingTab();
		tab.display();

		let containerEl = tab.containerEl as unknown as ElementStub;
		let openaiRow = containerEl.children[1] as Setting;
		await openaiRow.components[0]?.onChangeHandler?.('sk-test-remove-me');

		// Re-render to pick up the now-configured row (remove button enabled)
		// before exercising the remove action, matching real usage.
		tab.display();
		containerEl = tab.containerEl as unknown as ElementStub;
		openaiRow = containerEl.children[1] as Setting;
		const removeBtn = openaiRow.components[2];

		expect(removeBtn?.disabled).toBe(false);
		await removeBtn?.onClickHandler?.();

		expect(secret(app)).toBeFalsy();
		expect(Notice.instances.length).toBe(1);
		expect(Notice.instances[0]?.message).toBe('OpenAI key removed.');
		expect(Notice.instances[0]?.message).not.toContain('sk-test-remove-me');
	});

	it.each([
		['saved by another computer', true],
		['saved on desktop and opened on mobile', false],
	])('a 1.0 key %s is explained in its row, kept, and removable', async (_name, desktop) => {
		const foreign = obfuscate('sk-foreign');
		foreign.tag = (foreign.tag[0] === '0' ? '1' : '0') + foreign.tag.slice(1);
		const { app, tab, plugin } = makeSettingTab();
		Platform.isDesktopApp = desktop;
		plugin.settings.providerKeys.openai = foreign;

		expect(migrateLegacyKeys(asApp(app), plugin.settings)).toBe(false);
		expect(plugin.settings.providerKeys.openai).toBe(foreign);

		tab.display();
		const row = (tab.containerEl as unknown as ElementStub).children[1] as Setting;
		expect(row.components[0]?.value).toBe('');
		expect(Notice.instances).toEqual([]);

		// Running with it is where the user needs to be told.
		expect(getProviderKey(asApp(app), plugin.settings, 'openai')).toBeNull();
		expect(Notice.instances.map((n) => n.message)).toEqual([
			expect.stringContaining('could not read the saved OpenAI key'),
		]);

		await row.components[2]?.onClickHandler?.();
		expect(plugin.settings.providerKeys).toEqual({});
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

	it('empty state: an unconfigured row shows "Not configured" and a disabled remove button', () => {
		const { tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const openaiRow = containerEl.children[1] as Setting;
		const textComponent = openaiRow.components[0];
		const removeBtn = openaiRow.components[2];

		expect(textComponent?.placeholder).toBe('Not configured');
		expect(textComponent?.value).toBe('');
		expect(removeBtn?.disabled).toBe(true);
	});

	it('trim/empty: whitespace is trimmed on save; an all-whitespace value stores no key', async () => {
		const { app, tab } = makeSettingTab();
		tab.display();

		const containerEl = tab.containerEl as unknown as ElementStub;
		const openaiRow = containerEl.children[1] as Setting;

		await openaiRow.components[0]?.onChangeHandler?.('  sk-trimmed-key  ');
		expect(secret(app)).toBe('sk-trimmed-key');

		await openaiRow.components[0]?.onChangeHandler?.('   ');
		expect(secret(app)).toBeFalsy();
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
		// 4 provider rows, server address, time limit, answer size, changelog destination and folder,
		// run record and prices: only the destination folders need a desktop.
		expect(settingsRendered.length).toBe(11);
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
		const statusEl = containerEl.children.find(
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
		const found = containerEl.children.find(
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