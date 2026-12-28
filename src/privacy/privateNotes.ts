/** Which notes must never leave this computer. */

import { TFile } from 'obsidian';
import type { App } from 'obsidian';
import { isThisComputer } from '../providers/compatible';
import type { ProviderProfile } from '../providers/profiles';
import type { PluginSettings } from '../settings/settingsSchema';
import { propertyNames } from '../storage/properties';
import { readNote } from '../storage/readNote';

type PrivacySettings = Pick<PluginSettings, 'privateFolders' | 'privateTags'>;

const MARKS = ['private', 'privado'];

/** Notes made from another one carry its text, so they are as private as it is. */
export const ORIGINS = (['versionOf', 'evalTarget', 'runTarget', 'runTest', 'changelogOf'] as const).flatMap(propertyNames);

const list = (text: string | undefined, separator: string | RegExp) =>
	(text ?? '').split(separator).map((line) => line.trim()).filter(Boolean);

/** Obsidian compares paths and tags without case on the systems most people use; so does this. */
export function isPrivatePath(path: string, { privateFolders }: PrivacySettings): boolean {
	const lower = path.toLowerCase();
	return list(privateFolders, '\n').some((folder) => lower.startsWith(`${folder.toLowerCase().replace(/^\/+|\/+$/g, '')}/`));
}

/** The list after a folder was renamed, so its notes stay private. Undefined when nothing changed. */
export function movePrivateFolder(privateFolders: string | undefined, from: string, to: string): string | undefined {
	const old = from.toLowerCase();
	const folders = list(privateFolders, '\n');
	const moved = folders.map((written) => {
		const folder = written.replace(/^\/+|\/+$/g, '');
		const inside = folder.toLowerCase() === old || folder.toLowerCase().startsWith(`${old}/`);
		return inside ? to + folder.slice(from.length) : written;
	});
	return moved.some((folder, index) => folder !== folders[index]) ? moved.join('\n') : undefined;
}

function hasPrivateTag(tags: string[], { privateTags }: PrivacySettings): boolean {
	const wanted = list(privateTags, /[\n,]/).map((tag) => tag.replace(/^#/, '').toLowerCase());
	return tags.some((tag) => {
		const name = tag.replace(/^#/, '').toLowerCase();
		return wanted.some((other) => name === other || name.startsWith(`${other}/`));
	});
}

function tagsOf(frontmatter: Record<string, unknown>, body: string): string[] {
	const listed = [frontmatter.tags, frontmatter.tag].flatMap((value) =>
		typeof value === 'string' ? value.split(/[\s,]+/) : Array.isArray(value) ? value.map(String) : []
	);
	return [...listed, ...[...body.matchAll(/(?:^|\s)#([^\s#,;.:!?'"()[\]{}]+)/g)].map((match) => match[1] ?? '')];
}

/**
 * Reads the note itself, not Obsidian's index, which may not know the last
 * edit yet. A note that cannot be read throws, and the run does not happen.
 */
export async function isPrivateNote(
	app: App,
	settings: PrivacySettings,
	file: TFile,
	visited = new Set<string>()
): Promise<boolean> {
	if (visited.has(file.path)) return false;
	visited.add(file.path);
	if (isPrivatePath(file.path, settings)) return true;
	const { frontmatter, body } = readNote(await app.vault.read(file));
	if (MARKS.some((mark) => frontmatter[mark] === true || frontmatter[mark] === 'true')) return true;
	if (hasPrivateTag(tagsOf(frontmatter, body), settings)) return true;
	for (const property of ORIGINS) {
		const path = frontmatter[property];
		if (typeof path !== 'string') continue;
		// The original may be gone; the folder it was in still says something.
		if (isPrivatePath(path, settings)) return true;
		const origin = app.vault.getAbstractFileByPath(path);
		if (origin instanceof TFile && (await isPrivateNote(app, settings, origin, visited))) return true;
	}
	return false;
}

/** True when the text stays here. Ollama also runs models in its own cloud, at the same local address. */
export function staysOnThisComputer({ baseUrl }: ProviderProfile, model: string): boolean {
	return baseUrl !== undefined && isThisComputer(baseUrl) && !/[:-]cloud$/i.test(model.trim());
}
