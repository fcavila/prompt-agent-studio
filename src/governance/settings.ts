/** Governance choices. They sync with the vault, except the approver's name, which belongs to the device. */

import type { App } from 'obsidian';
import { readRuleTable } from './dataRules';
import type { RuleTable } from './dataRules';
import { RISKS } from './record';
import type { Risk } from './record';

export const LOCK_LEVELS = ['block', 'warn', 'off'] as const;
export type LockLevel = (typeof LOCK_LEVELS)[number];

export interface GovernanceSettings {
	enabled: boolean;
	/** How long an approval is valid, by risk. */
	validityDays: Record<Risk, number>;
	/** What happens to an item without a valid approval, by risk. */
	lock: Record<Risk, LockLevel>;
	/** The only part that goes on protecting after the license ends, until it is turned off. */
	dataRulesOn: boolean;
	dataRules: RuleTable;
	/** Set once the inventory was created, so deleting it is final. */
	inventoryShipped?: boolean;
}

const DEFAULT_LOCK: Record<Risk, LockLevel> = { low: 'warn', medium: 'warn', high: 'block' };
const DEFAULT_VALIDITY: Record<Risk, number> = { low: 365, medium: 180, high: 90 };
export const MAX_VALIDITY_DAYS = 3650;
export const isValidity = (days: unknown): days is number =>
	typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= MAX_VALIDITY_DAYS;

/** From `data.json`, which anything may have changed: whatever is not understood takes its default. */
export function readGovernanceSettings(saved: unknown): GovernanceSettings {
	const all = (saved ?? {}) as Partial<Record<keyof GovernanceSettings, unknown>>;
	const { enabled, inventoryShipped, validityDays } = all;
	const typedLock = (all.lock ?? {}) as Partial<Record<Risk, unknown>>;
	const lock = { ...DEFAULT_LOCK };
	const typed = (validityDays ?? {}) as Partial<Record<Risk, unknown>>;
	const days = { ...DEFAULT_VALIDITY };
	for (const risk of RISKS) {
		const value = typed[risk];
		if (isValidity(value)) days[risk] = value;
		lock[risk] = LOCK_LEVELS.find((level) => level === typedLock[risk]) ?? lock[risk];
	}
	return {
		enabled: enabled === true,
		validityDays: days,
		lock,
		dataRulesOn: all.dataRulesOn !== false,
		dataRules: readRuleTable(all.dataRules),
		...(inventoryShipped === true ? { inventoryShipped } : {}),
	};
}

const APPROVER_KEY = 'prompt-agent-studio-approver';

export function approverName(app: App): string {
	const saved: unknown = app.loadLocalStorage(APPROVER_KEY);
	return typeof saved === 'string' ? saved : '';
}

export function saveApproverName(app: App, name: string): void {
	app.saveLocalStorage(APPROVER_KEY, name);
}
