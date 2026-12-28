/** Governance choices. They sync with the vault, except the approver's name, which belongs to the device. */

import type { App } from 'obsidian';

export interface GovernanceSettings {
	enabled: boolean;
	/** Set once the inventory was created, so deleting it is final. */
	inventoryShipped?: boolean;
}

/** From `data.json`, which anything may have changed: whatever is not understood takes its default. */
export function readGovernanceSettings(saved: unknown): GovernanceSettings {
	const { enabled, inventoryShipped } = (saved ?? {}) as Partial<Record<keyof GovernanceSettings, unknown>>;
	return { enabled: enabled === true, ...(inventoryShipped === true ? { inventoryShipped } : {}) };
}

const APPROVER_KEY = 'prompt-agent-studio-approver';

export function approverName(app: App): string {
	const saved: unknown = app.loadLocalStorage(APPROVER_KEY);
	return typeof saved === 'string' ? saved : '';
}

export function saveApproverName(app: App, name: string): void {
	app.saveLocalStorage(APPROVER_KEY, name);
}
