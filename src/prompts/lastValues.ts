/** The values typed last time for each prompt. Kept on this device, never in the note or in `data.json`. */

import type { App } from 'obsidian';

const STORAGE_KEY = 'prompt-agent-studio-last-values';
const MAX_NOTES = 200;
/** A pasted document is not worth keeping twice. */
const MAX_VALUE_LENGTH = 2000;

type Stored = Record<string, Record<string, string>>;

function load(app: App): Stored {
	return (app.loadLocalStorage(STORAGE_KEY) ?? {}) as Stored;
}

export function lastValues(app: App, notePath: string): Record<string, string> {
	return load(app)[notePath] ?? {};
}

/** Blank values are forgotten, so the default shows up again next time. */
export function rememberValues(app: App, notePath: string, values: Map<string, string>): void {
	const { [notePath]: _previous, ...others } = load(app);
	const kept = [...values].filter(([, value]) => value.trim() && value.length <= MAX_VALUE_LENGTH);
	const entries = Object.entries(others);
	if (kept.length > 0) entries.push([notePath, Object.fromEntries(kept)]);
	app.saveLocalStorage(STORAGE_KEY, Object.fromEntries(entries.slice(-MAX_NOTES)));
}

export function moveLastValues(app: App, oldPath: string, newPath: string): void {
	const { [oldPath]: moved, ...others } = load(app);
	if (moved) app.saveLocalStorage(STORAGE_KEY, { ...others, [newPath]: moved });
}
