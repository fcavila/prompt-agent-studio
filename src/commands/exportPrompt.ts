import type { App, TFile } from 'obsidian';
import { detectVariables } from '../prompts/variables';
import { warnAboutUse } from '../gate';
import { t } from '../i18n';
import { isPrivateNote } from '../privacy/privateNotes';
import type { PluginSettings } from '../settings/settingsSchema';
import { extractPromptBody } from '../search/noteParsing';
import { buildSkillFrontmatter } from '../storage/frontmatterSchema';
import type { VaultStorage } from '../storage/vaultStorage';
import { strictName } from '../targets/names';

export interface ExportPromptDeps {
	app: App;
	vaultStorage: VaultStorage;
	file: TFile;
}

async function readPrompt({ app, file }: ExportPromptDeps): Promise<string> {
	const prompt = extractPromptBody(await app.vault.read(file));
	if (!prompt) throw new Error(t('export.empty'));
	await warnAboutUse(file);
	return prompt;
}

/** `name`, or `name-2`, `name-3`… when taken: exporting never replaces a note. */
function freeName(app: App, folder: string, name: string): string {
	let candidate = name;
	for (let n = 2; app.vault.getAbstractFileByPath(`${folder}/${candidate}.md`); n++) candidate = `${name}-${n}`;
	return candidate;
}

/** A copy with only the prompt text: no Properties, no saved answers. Ready to send to someone. */
export async function exportPromptAsFile(deps: ExportPromptDeps, folder: string): Promise<TFile> {
	const prompt = await readPrompt(deps);
	const name = freeName(deps.app, folder, deps.file.basename);
	return deps.vaultStorage.createFile(folder, `${name}.md`, `${prompt}\n`);
}

/** A new skill note with the prompt as its instructions. The prompt note stays as it is. */
export async function exportPromptAsSkill(
	deps: ExportPromptDeps,
	folder: string,
	description: string,
	privacy: Pick<PluginSettings, 'privateFolders' | 'privateTags'> = {}
): Promise<TFile> {
	const prompt = await readPrompt(deps);
	// The copy has the same text, so it stays as private as the prompt.
	const isPrivate = await isPrivateNote(deps.app, privacy, deps.file);
	const variables = detectVariables(prompt);
	const intro = variables.length > 0 ? `${t('export.askVariables', { names: variables.join(', ') })}\n\n` : '';
	const base = strictName(deps.file.basename);
	if (!base) throw new Error(t('sync.emptySlug'));
	const name = freeName(deps.app, folder, base === deps.file.basename ? `${base}-skill` : base);
	return deps.vaultStorage.createNote(folder, name, `${intro}${prompt}\n`, () => ({
		...buildSkillFrontmatter(description),
		...(isPrivate ? { private: true } : {}),
	}));
}
