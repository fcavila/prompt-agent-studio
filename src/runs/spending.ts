/** What was spent on this device, day by day, and the limits the user set. An estimate: the provider's bill is what counts. */

import type { App } from 'obsidian';
import { t } from '../i18n';
import type { PluginSettings } from '../settings/settingsSchema';

const STORAGE_KEY = 'prompt-agent-studio-spending';
const DAYS_KEPT = 62;

type Days = Record<string, number>;
export type Limits = Pick<PluginSettings, 'dailyLimitUsd' | 'monthlyLimitUsd'>;

/** Of calls already sent and not answered yet, so calls made at the same time do not all fit in the last cent. */
let pending = 0;

function dayOf(now: Date): string {
	const two = (value: number) => String(value).padStart(2, '0');
	return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

const load = (app: App) => ({ ...(app.loadLocalStorage(STORAGE_KEY) as Days | null) });

export function spent(app: App, now = new Date()): { today: number; month: number } {
	const today = dayOf(now);
	const days = Object.entries(load(app));
	const sum = (prefix: string) => days.reduce((total, [day, usd]) => (day.startsWith(prefix) ? total + usd : total), 0);
	return { today: sum(today), month: sum(today.slice(0, 7)) };
}

export function addSpending(app: App, usd: number, now = new Date()): void {
	if (!(usd > 0)) return;
	const days = load(app);
	const today = dayOf(now);
	days[today] = (days[today] ?? 0) + usd;
	const kept = Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).slice(-DAYS_KEPT);
	app.saveLocalStorage(STORAGE_KEY, Object.fromEntries(kept));
}

/** Counts `estimate` as spent while the call is in flight. */
export async function whilePending<T>(estimate: number, call: () => Promise<T>): Promise<T> {
	pending += estimate;
	try {
		return await call();
	} finally {
		pending -= estimate;
	}
}

export const hasLimit = ({ dailyLimitUsd, monthlyLimitUsd }: Limits) =>
	dailyLimitUsd !== undefined || monthlyLimitUsd !== undefined;

/** Why no other call may start, or undefined. `extra` is what is about to be spent. */
export function limitReached(app: App, { dailyLimitUsd, monthlyLimitUsd }: Limits, extra = 0): string | undefined {
	const { today, month } = spent(app);
	const reached = (used: number, limit: number | undefined) => limit !== undefined && used + pending + extra >= limit;
	if (reached(today, dailyLimitUsd)) return t('limit.daily', { limit: money(dailyLimitUsd ?? 0) });
	if (reached(month, monthlyLimitUsd)) return t('limit.monthly', { limit: money(monthlyLimitUsd ?? 0) });
	return undefined;
}

/** Small costs keep their digits instead of becoming zero. */
export function money(usd: number): string {
	return `US$ ${usd.toFixed(usd > 0 && usd < 1 ? 4 : 2)}`;
}
