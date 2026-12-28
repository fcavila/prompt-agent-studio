/** Governance choices. They sync with the vault, except the approver's name, which belongs to the device. */

import type { App } from 'obsidian';
import { RISKS } from './record';
import type { Risk } from './record';

export interface GovernanceSettings {
	enabled: boolean;
	/** How long an approval is valid, by risk. */
	validityDays: Record<Risk, number>;
	/** Set once the inventory was created, so deleting it is final. */
	inventoryShipped?: boolean;
}

const DEFAULT_VALIDITY: Record<Risk, number> = { low: 365, medium: 180, high: 90 };
export const MAX_VALIDITY_DAYS = 3650;
export const isValidity = (days: unknown): days is number =>
	typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= MAX_VALIDITY_DAYS;

/** From `data.json`, which anything may have changed: whatever is not understood takes its default. */
export function readGovernanceSettings(saved: unknown): GovernanceSettings {
	const { enabled, inventoryShipped, validityDays } = (saved ?? {}) as Partial<Record<keyof GovernanceSettings, unknown>>;
	const typed = (validityDays ?? {}) as Partial<Record<Risk, unknown>>;
	const days = { ...DEFAULT_VALIDITY };
	for (const risk of RISKS) {
		const value = typed[risk];
		if (isValidity(value)) days[risk] = value;
	}
	return { enabled: enabled === true, validityDays: days, ...(inventoryShipped === true ? { inventoryShipped } : {}) };
}

const APPROVER_KEY = 'prompt-agent-studio-approver';

export function approverName(app: App): string {
	const saved: unknown = app.loadLocalStorage(APPROVER_KEY);
	return typeof saved === 'string' ? saved : '';
}

export function saveApproverName(app: App, name: string): void {
	app.saveLocalStorage(APPROVER_KEY, name);
}
