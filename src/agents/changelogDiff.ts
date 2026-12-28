/**
 * D-11 layer 2 (the real write-loop convergence guarantee), D-12 (comparison
 * scope), D-15 (what an entry names) — pure functions deciding WHETHER an
 * agent note changed in a way worth a changelog entry, and WHICH sections
 * changed.
 *
 * D-11 layer 1 (the `inFlight` Set, same shape as `runPrompt.ts`/
 * `copyPrompt.ts`) is only a best-effort optimization: Obsidian does not
 * promise the `modify` event from the plugin's own write arrives before the
 * write's own Promise resolves and `finally` releases the path. `diffSnapshots`
 * returning `[]` whenever the comparable content is unchanged is what actually
 * guarantees the write loop terminates, regardless of that timing. Keeping
 * this module free of any `obsidian` import — no `Modal`, no `Vault`, no
 * `window` — is what lets that guarantee be proven by a deterministic unit
 * test instead of trusted on timer/event-loop behavior (Plan 06-05 is where
 * the real listener/timer wiring lives, deliberately outside this module).
 *
 * D-12: the comparison scope is frontmatter AND body, excluding the regions
 * the plugin itself writes — changelog, playground (its test input is saved
 * on every run) and reference notice — and the `updated` Property (also
 * touched by every write, D-16). Everything else, including `platform`/`tags` edited in
 * the Properties panel, counts. The governance record (`gov_`) does not.
 */

import { noteLanguage } from '../storage/paths';
import type { AgentSectionId, AgentSectionRegion } from './agentAnchors';

export interface ComparableSnapshot {
	properties: Record<string, string>;
	systemPrompt: string;
	exemplos: string;
	outside: string;
}

/**
 * Builds the comparable slice of a note (D-12) from already-parsed section
 * regions — the caller is responsible for having handled a D-08 parse
 * failure before calling this; `sections` is assumed complete (one region
 * per `AgentSectionId`).
 */
export function buildComparableSnapshot(
	frontmatter: Record<string, unknown>,
	body: string,
	sections: Record<AgentSectionId, AgentSectionRegion>
): ComparableSnapshot {
	const properties: Record<string, string> = {};
	for (const key of Object.keys(frontmatter)) {
		// The governance record has a history of its own.
		if (key === 'updated' || key.startsWith('gov_')) continue;
		properties[key] = JSON.stringify(frontmatter[key]);
	}

	const systemPrompt = sections['system-prompt'].content;
	const exemplos = sections['exemplos'].content;

	// "outside": the body with every anchored region removed (open line
	// through close line, inclusive), remaining lines joined by '\n'. Covers
	// text the user typed before the first anchor, between regions, or after
	// the last one, without mixing it into any named section. Optional regions
	// a note doesn't have are simply absent from `sections`.
	const regions = Object.values(sections).sort((a, b) => a.openLine - b.openLine);
	const lines = body.split('\n');
	const kept: string[] = [];
	let cursor = 0;
	for (const region of regions) {
		kept.push(...lines.slice(cursor, region.openLine));
		cursor = region.closeLine + 1;
	}
	kept.push(...lines.slice(cursor));
	const outside = kept.join('\n');

	return { properties, systemPrompt, exemplos, outside };
}

/**
 * Returns the ordered list of change labels between two comparable
 * snapshots — `[]` means "nothing relevant changed, do not write" (the D-11
 * layer 2 guarantee). Order is fixed and deterministic: body sections in
 * document order (`'System Prompt'`, then `'Exemplos'`, then `'Outros
 * trechos do corpo'`), followed by `Property <key>` for every frontmatter
 * key present on either side whose serialized value differs, sorted by
 * `Array.prototype.sort()` with no comparator — lexicographic by UTF-16 code
 * unit, deterministic and locale-independent (never `localeCompare`, whose
 * result varies by environment).
 */
export function diffSnapshots(prev: ComparableSnapshot, next: ComparableSnapshot): string[] {
	const changes: string[] = [];
	const portuguese = noteLanguage() === 'pt';

	if (prev.systemPrompt !== next.systemPrompt) changes.push('System Prompt');
	if (prev.exemplos !== next.exemplos) changes.push(portuguese ? 'Exemplos' : 'Examples');
	if (prev.outside !== next.outside) changes.push(portuguese ? 'Outros trechos do corpo' : 'Other parts of the body');

	const keys = new Set<string>([...Object.keys(prev.properties), ...Object.keys(next.properties)]);
	const changedKeys: string[] = [];
	for (const key of keys) {
		if (prev.properties[key] !== next.properties[key]) {
			changedKeys.push(key);
		}
	}
	changedKeys.sort();
	for (const key of changedKeys) {
		changes.push(`Property ${key}`);
	}

	return changes;
}
