/**
 * What the governance module may forbid, asked wherever a note leaves the
 * vault: `openRun` and `Permit.send` (to a model), `planNote` (to a tool's
 * files), copying and exporting. Without the module, or with it off, nothing
 * is forbidden.
 */

import { Notice } from 'obsidian';
import type { TFile } from 'obsidian';
import type { ProviderProfile } from './providers/profiles';

/** `block`: not run and not written anywhere; its files are offered for removal. `warn`: the license ended, so it only tells. */
export type Retirement = 'block' | 'warn';

export interface Verdict {
	level: 'block' | 'warn';
	message: string;
}

/** The rules as they were when the run was agreed on. */
export interface DataRules {
	/** To tell once, when something leaves this computer. */
	warnings: string[];
	/** Why the text may not go there, or undefined when it may. */
	problemWith(destination: { profile: ProviderProfile; model: string }): { file: TFile; message: string } | undefined;
}

export interface Gate {
	/** Undefined for a note that is not retired. */
	retirementOf(frontmatter: Record<string, unknown>): Retirement | undefined;
	/** Whether the note, as it is now, may be used without an approval. Undefined: nothing against it. */
	checkUse(file: TFile): Promise<Verdict | undefined>;
	/** `sources`: every note whose text is in `texts`. Undefined when there are no rules. */
	dataRules(sources: TFile[], texts: string[]): Promise<DataRules | undefined>;
	/** Keeps a block in the history. Never rejects. */
	recordBlock(file: TFile, message: string): Promise<void>;
}

export const OPEN_GATE: Gate = {
	retirementOf: () => undefined,
	checkUse: () => Promise.resolve(undefined),
	dataRules: () => Promise.resolve(undefined),
	recordBlock: () => Promise.resolve(),
};

let current: Gate = OPEN_GATE;

export function setGate(next: Gate): void {
	current = next;
}

export const gate = (): Gate => current;

export const retirementOf: Gate['retirementOf'] = (frontmatter) => current.retirementOf(frontmatter);

/** For copying and exporting, which are never blocked: the text is already on the user's screen. */
export async function warnAboutUse(file: TFile): Promise<void> {
	const verdict = await current.checkUse(file).catch(() => undefined);
	if (verdict) new Notice(`Prompt and Agent Studio: ${verdict.message}`);
}
