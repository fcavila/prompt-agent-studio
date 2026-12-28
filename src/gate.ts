/**
 * What the governance module may forbid, asked at the two places where a note
 * leaves the vault: `openRun` (to a model) and `planNote` (to a tool's files).
 * Without the module, or with it off, nothing is forbidden.
 */

/** `block`: not run and not written anywhere; its files are offered for removal. `warn`: the license ended, so it only tells. */
export type Retirement = 'block' | 'warn';

export interface Gate {
	/** Undefined for a note that is not retired. */
	retirementOf(frontmatter: Record<string, unknown>): Retirement | undefined;
}

let gate: Gate = { retirementOf: () => undefined };

export function setGate(next: Gate): void {
	gate = next;
}

export const retirementOf: Gate['retirementOf'] = (frontmatter) => gate.retirementOf(frontmatter);
