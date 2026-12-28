/**
 * Where the plugin's own files live and in which language they are written.
 * Both are settings; `main.ts` calls `setNoteFormat` once they are loaded.
 *
 * The language here is the one of the FILES (folder names, Properties,
 * headings), chosen when the plugin is first used. It is not the display
 * language, which can change at any time without touching a note.
 */

import { normalizePath } from 'obsidian';

export type NoteLanguage = 'en' | 'pt';

/** What every version before 2.2 wrote. */
export const LEGACY_ROOT_FOLDER = 'Agentes de IA';
export const DEFAULT_ROOT_FOLDER = 'AI Studio';

const NAMES = {
	pt: {
		versions: 'Snapshots',
		runs: 'Runs',
		changelogs: 'Versionamento',
		exports: 'Exportados',
		decisions: 'Decisoes',
		reports: 'Relatorios',
		runsBase: 'execucoes.base',
	},
	en: {
		versions: 'Versions',
		runs: 'Runs',
		changelogs: 'Changelogs',
		exports: 'Exports',
		decisions: 'Decisions',
		reports: 'Reports',
		runsBase: 'runs.base',
	},
} as const;

let root: string = LEGACY_ROOT_FOLDER;
let language: NoteLanguage = 'pt';

export function setNoteFormat(format: { root: string; language: NoteLanguage }): void {
	root = format.root;
	language = format.language;
}

export function noteLanguage(): NoteLanguage {
	return language;
}

export function rootFolder(): string {
	return root;
}

/** Shared by prompts, agents, skills, instructions and tests; `type` tells them apart. */
export const studioFolder = () => `${root}/Studio`;
export const versionsFolder = () => `${root}/${NAMES[language].versions}`;
export const runsFolder = () => `${root}/${NAMES[language].runs}`;
export const changelogsFolder = () => `${root}/${NAMES[language].changelogs}`;
/** Clean copies made by "Export prompt as file". Outside the Studio folder: they are not Studio notes. */
export const exportsFolder = () => `${root}/${NAMES[language].exports}`;
/** One note for each governance decision. */
export const decisionsFolder = () => `${root}/${NAMES[language].decisions}`;
export const reportsFolder = () => `${root}/${NAMES[language].reports}`;
export const libraryBasePath = () => `${root}/prompt-agent-studio.base`;
export const runsBasePath = () => `${root}/${NAMES[language].runsBase}`;

/** The folder as Obsidian writes it, or undefined when it cannot be used as the plugin's folder. */
export function cleanRootFolder(typed: string): string | undefined {
	const folder = normalizePath(typed.trim());
	const parts = folder.split('/');
	const usable = parts.every((part) => part && !part.startsWith('.') && part === part.trim() && !/[\\:*?"<>|#^[\]]|\.$/.test(part));
	return usable ? folder : undefined;
}

/** `path` after its folder `from` became `to`; undefined when it was not inside `from`. */
export function movedPath(path: string, from: string, to: string): string | undefined {
	return path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : undefined;
}
