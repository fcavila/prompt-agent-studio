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
	'providerBindings',
] as const;

export type DeviceState = Pick<PluginSettings, (typeof DEVICE_FIELDS)[number]>;

const DEVICE_KEY = 'prompt-agent-studio-device';

/** Falls back to the values 1.0 saved in `data.json` until this device has its own. */
export function loadDeviceState(app: App, legacy: Partial<DeviceState> | null): DeviceState {
	const device = app.loadLocalStorage(DEVICE_KEY) as Partial<DeviceState> | null;
	const saved = device ?? legacy ?? {};
	return {
		claudeCodeSyncFolder: saved.claudeCodeSyncFolder ?? '',
		claudeCodeSyncMarks: { ...saved.claudeCodeSyncMarks },
		targetFolders: { ...saved.targetFolders },
		targetMarks: { ...saved.targetMarks },
		instructionFiles: { ...saved.instructionFiles },
		// Never from `data.json`: a synced file must not approve a server on this device.
		providerBindings: { ...device?.providerBindings },
	};
}

export function saveDeviceState(app: App, settings: PluginSettings): void {
	app.saveLocalStorage(DEVICE_KEY, Object.fromEntries(DEVICE_FIELDS.map((field) => [field, settings[field]])));
}

/** Address of the single extra server versions 2.0 and 2.1 supported, kept only on this device. */
export function legacyCustomAddress(app: App): string {
	const saved = app.loadLocalStorage(DEVICE_KEY) as { customBaseUrl?: unknown } | null;
	return typeof saved?.customBaseUrl === 'string' ? saved.customBaseUrl : '';
}

/** The settings that belong in the synced `data.json`. */
export function withoutDeviceState(settings: PluginSettings): Omit<PluginSettings, keyof DeviceState> {
	const synced: Partial<PluginSettings> = { ...settings };
	for (const field of DEVICE_FIELDS) delete synced[field];
	return synced as Omit<PluginSettings, keyof DeviceState>;
}
