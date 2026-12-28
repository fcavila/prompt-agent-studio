import type { App as ObsidianApp, TFile as ObsidianTFile } from 'obsidian';
import type { ClearedMessage } from '../../src/privacy/outgoing';
import type { PluginSettings } from '../../src/settings/settingsSchema';
import { App, stringifyYaml } from '../__mocks__/obsidian';

export const asApp = (app: App): ObsidianApp => app as unknown as ObsidianApp;

export function useMoment(): void {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: (pattern: string) => (pattern.includes('HH') ? '2026-12-27 10:00' : '2026-12-27') }),
	};
}

export const makeSettings = (over: Partial<PluginSettings> = {}): PluginSettings => ({
	providerKeys: {},
	categoryMigrationComplete: true,
	claudeCodeSyncFolder: '',
	claudeCodeSyncMarks: {},
	rootFolder: 'Agentes de IA',
	noteLanguage: 'pt',
	...over,
});

export async function addNote(
	app: App,
	name: string,
	frontmatter: Record<string, unknown>,
	body: string
): Promise<ObsidianTFile> {
	const raw = `---\n${stringifyYaml(frontmatter)}---\n${body}`;
	const file = await app.vault.create(`Agentes de IA/Studio/${name}.md`, raw);
	app.metadataCache.setFileCache(file.path, { frontmatter });
	return file as unknown as ObsidianTFile;
}

/** For tests of the transport alone. The plugin itself can only get one from `openRun`. */
export const cleared = (prompt: string, systemPrompt?: string): ClearedMessage =>
	({ prompt, systemPrompt }) as unknown as ClearedMessage;
