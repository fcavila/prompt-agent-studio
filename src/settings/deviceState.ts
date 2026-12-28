/**
 * State that describes THIS computer's disk: the folders of each target and
 * what was last written there. Kept in Obsidian's per-vault local storage,
 * because `data.json` is synced and the paths differ per computer.
 */

import type { App } from 'obsidian';
import type { PluginSettings } from './settingsSchema';

export const DEVICE_FIELDS = [
	'claudeCodeSyncFolder',
	'claudeCodeSyncMarks',
	'targetFolders',
	'targetMarks',
	'instructionFiles',
	'customBaseUrl',
] as const;

export type DeviceState = Pick<PluginSettings, (typeof DEVICE_FIELDS)[number]>;

const DEVICE_KEY = 'prompt-agent-studio-device';

/** Falls back to the values 1.0 saved in `data.json` until this device has its own. */
export function loadDeviceState(app: App, legacy: Partial<DeviceState> | null): DeviceState {
	const saved = (app.loadLocalStorage(DEVICE_KEY) ?? legacy ?? {}) as Partial<DeviceState>;
	return {
		claudeCodeSyncFolder: saved.claudeCodeSyncFolder ?? '',
		claudeCodeSyncMarks: { ...saved.claudeCodeSyncMarks },
		targetFolders: { ...saved.targetFolders },
		targetMarks: { ...saved.targetMarks },
		instructionFiles: { ...saved.instructionFiles },
		customBaseUrl: saved.customBaseUrl ?? '',
	};
}

export function saveDeviceState(app: App, settings: PluginSettings): void {
	app.saveLocalStorage(DEVICE_KEY, Object.fromEntries(DEVICE_FIELDS.map((field) => [field, settings[field]])));
}

/** The settings that belong in the synced `data.json`. */
export function withoutDeviceState(settings: PluginSettings): Omit<PluginSettings, keyof DeviceState> {
	const synced: Partial<PluginSettings> = { ...settings };
	for (const field of DEVICE_FIELDS) delete synced[field];
	return synced as Omit<PluginSettings, keyof DeviceState>;
}
