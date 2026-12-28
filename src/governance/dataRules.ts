/**
 * Which providers may get each type of data. A model that runs on this
 * computer may always get it. With more than one type, all of them have to
 * allow it.
 */

import { TFile } from 'obsidian';
import type { App } from 'obsidian';
import type { DataRules } from '../gate';
import { t } from '../i18n';
import { ORIGINS, staysOnThisComputer } from '../privacy/privateNotes';
import { findSensitive } from '../privacy/sensitive';
import type { ProviderProfile } from '../providers/profiles';
import { readNote } from '../storage/readNote';
import { DATA_TYPES, readRecord } from './record';
import type { DataType } from './record';

export const RULE_MODES = ['any', 'chosen', 'local'] as const;
export type RuleMode = (typeof RULE_MODES)[number];

export interface DataRule {
	mode: RuleMode;
	/** For `chosen`: the models by provider id. An empty list allows all of them. */
	allowed: Record<string, string[]>;
}
export type RuleTable = Record<DataType, DataRule>;

const DEFAULT_MODES: Record<DataType, RuleMode> = { public: 'any', internal: 'any', confidential: 'local', personal: 'local' };

/** From `data.json`: what is not understood never allows more than the default. */
export function readRuleTable(saved: unknown): RuleTable {
	const typed = (saved ?? {}) as Partial<Record<DataType, unknown>>;
	const readRule = (type: DataType): DataRule => {
		const { mode, allowed } = (typed[type] ?? {}) as Partial<Record<keyof DataRule, unknown>>;
		const entries = Object.entries((allowed ?? {}) as Record<string, unknown>);
		return {
			mode: RULE_MODES.find((known) => known === mode) ?? DEFAULT_MODES[type],
			// Reading a broken list as empty would allow every model.
			allowed: Object.fromEntries(
				entries.filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].every((model) => typeof model === 'string'))
			),
		};
	};
	return Object.fromEntries(DATA_TYPES.map((type) => [type, readRule(type)])) as RuleTable;
}

export function allows({ mode, allowed }: DataRule, { profile, model }: { profile: ProviderProfile; model: string }): boolean {
	if (staysOnThisComputer(profile, model) || mode === 'any') return true;
	if (mode === 'local' || !Object.keys(allowed).includes(profile.id)) return false;
	const models = allowed[profile.id] ?? [];
	return models.length === 0 || models.some((name) => name.trim().toLowerCase() === model.trim().toLowerCase());
}

/** The types a note declares, or the note it was made from. */
async function declaredBy(app: App, file: TFile, found: Map<DataType, TFile>, visited: Set<string>): Promise<void> {
	if (visited.has(file.path)) return;
	visited.add(file.path);
	const { frontmatter } = readNote(await app.vault.read(file));
	for (const type of readRecord(frontmatter).data) if (!found.has(type)) found.set(type, file);
	for (const property of ORIGINS) {
		const path = frontmatter[property];
		const origin = typeof path === 'string' ? app.vault.getAbstractFileByPath(path) : null;
		if (origin instanceof TFile) await declaredBy(app, origin, found, visited);
	}
}

export async function openRules(app: App, table: RuleTable, sources: TFile[], texts: string[]): Promise<DataRules> {
	const declared = new Map<DataType, TFile>();
	const visited = new Set<string>();
	for (const file of sources) await declaredBy(app, file, declared, visited);

	const warnings: string[] = [];
	const note = sources[0]?.basename ?? '';
	if (declared.size === 0) warnings.push(t('data.undeclared', { note }));
	else if (!declared.has('personal') && findSensitive(texts.join('\n')).some(({ kind }) => kind === 'EMAIL' || kind === 'CPF')) {
		warnings.push(t('data.personalFound', { note }));
	}
	return {
		warnings,
		problemWith: (destination) => {
			for (const [type, file] of declared) {
				if (allows(table[type], destination)) continue;
				const params = { note: file.basename, type: t(`rec.data.${type}`), provider: destination.profile.name, model: destination.model };
				return { file, message: t('data.blocked', params) };
			}
			return undefined;
		},
	};
}
