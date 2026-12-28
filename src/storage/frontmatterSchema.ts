/**
 * Frontmatter Properties schema for prompt/agent notes (ORG-01, D-07–D-10).
 *
 * `type` names what the note is and nothing else (D-10) —
 * sub-typing (agent platform, prompt category) is never encoded in `type`;
 * it lives in dedicated fields like `platform` instead, so `type` stays a
 * stable, Base-groupable discriminator.
 */

import type { ProviderId } from '../providers/profiles';
import type { AgentTargetId } from '../targets/types';
import { noteLanguage } from './paths';
import { propertyName } from './properties';

export const NOTE_TYPES = ['prompt', 'agent', 'skill', 'instructions', 'eval'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

/** Tools the plugin writes files for, plus two that keep agents online and can only be referenced. */
export type AgentPlatform = AgentTargetId | 'custom-gpt' | 'gemini-gem';

/**
 * Every platform an agent note can name (D-08 dropdown
 * source). Moved here from `main.ts` so `AgentCreationModal` can import it
 * without depending on `main.ts`. `readonly` + `as const` (IN-01, 06-09 gap
 * closure): a single module-scoped array instance shared for the whole
 * plugin session — `readonly` makes `AGENT_PLATFORMS.push(...)`/`.sort()`
 * a compile-time error instead of a silent corruption of every future
 * consumer, ahead of Phase 8 growing this list for other-platform sync.
 */
export const AGENT_PLATFORMS: readonly AgentPlatform[] = [
	'claude-code',
	'codex',
	'copilot',
	'gemini-cli',
	'cursor',
	'opencode',
	'goose',
	'custom-gpt',
	'gemini-gem',
] as const;

/** True for a platform whose agents are not files: its notes never leave the vault. */
export function isReferenceOnly(platform: unknown): boolean {
	return platform === 'custom-gpt' || platform === 'gemini-gem';
}

export interface PromptFrontmatter {
	type: 'prompt';
	tags: string[];
	aliases: string[];
	created: string;
	updated: string;
	/** Persisted Run Prompt choice (D-04) — absent means "must choose on first run". Written later by runPrompt.ts, not by buildPromptFrontmatter(). */
	llm_provider?: ProviderId;
	llm_model?: string;
	/** Free-text category (D-04/D-05) — defaulted to defaultCategory() for new notes by buildPromptFrontmatter(); backfilled for pre-existing notes by backfillCategory.ts (D-06). */
	category?: string;
	// The variables list (`properties.ts`) is written by the first Run or Copy, never at creation:
	// names only, always overwritten in full from the body, which is the source of truth.
}

/** Default category (D-04/D-05/D-06) — new prompt notes get this in buildPromptFrontmatter(); backfillCategory.ts imports this same function so the default lives in exactly one place. */
export const defaultCategory = () => (noteLanguage() === 'pt' ? 'Geral' : 'General');

export interface AgentFrontmatter {
	type: 'agent';
	tags: string[];
	aliases: string[];
	created: string;
	updated: string;
	platform: AgentPlatform;
	/**
	 * `cc_tools` — Claude Code tool names (D-06). Modeled as `string[]` here
	 * so it renders as a Property of type List in the Obsidian Properties
	 * panel, mirroring `variaveis?`; joined with `', '` only at file-generation
	 * time (`syncClaudeCodeAgent.ts`), because every file-based example in the
	 * official Claude Code documentation shows `tools` as a single
	 * comma-separated string, never a YAML list. Absent on new/legacy notes —
	 * only appears once the user types it into Properties by hand, same
	 * precedent as `variaveis`/`category` never being defaulted at note
	 * creation.
	 */
	cc_tools?: string[];
	/**
	 * `cc_model` — a Claude Code model alias (`sonnet`/`opus`/`haiku`/`fable`),
	 * a full model id, or `inherit` (D-06). Becomes `model:` in the generated
	 * file when present and is omitted entirely when absent — never emitted
	 * as an empty key. Absent on new/legacy notes, same precedent as
	 * `cc_tools` above.
	 */
	cc_model?: string;
}

/**
 * Builds the Properties object for a new prompt note. `created`/`updated`
 * are formatted via `window.moment().format('YYYY-MM-DD')` (Pitfall 4) —
 * plain ISO date strings, not JS Date objects, so Obsidian's Properties UI
 * recognizes them as its "Date" property type.
 */
export function buildPromptFrontmatter(): PromptFrontmatter {
	const today = window.moment().format('YYYY-MM-DD');
	return {
		type: 'prompt',
		tags: [],
		aliases: [],
		created: today,
		updated: today,
		category: defaultCategory(),
	};
}

/**
 * Builds the Properties object for a new agent note. Authored now (D-08)
 * even though the sync logic that consumes `platform` doesn't land until
 * Phase 8 — this lets Bases group/filter agents by platform immediately.
 *
 * Deliberately does NOT set `cc_tools`/`cc_model` (Plan 08-05, D-06) — same
 * precedent as `variaveis`/`category`: those two Properties only ever appear
 * after the user types them into the Properties panel by hand. Defaulting
 * them here would also trip the `BASE_EXCLUDED_PROPERTIES` Base-column-drift
 * invariant in `tests/exampleBase.test.ts`.
 */
/** The description is always present, even empty, so it shows up as a Property to fill in. */
export function buildAgentFrontmatter(platform: AgentPlatform, description: string): AgentFrontmatter {
	const today = window.moment().format('YYYY-MM-DD');
	return {
		type: 'agent',
		tags: [],
		aliases: [],
		created: today,
		updated: today,
		platform,
		[propertyName('description')]: description,
	};
}

export interface SkillFrontmatter {
	type: 'skill';
	tags: string[];
	aliases: string[];
	created: string;
	updated: string;
}

/** Destinations start empty: a new skill goes nowhere until the user says so. */
export function buildSkillFrontmatter(description: string): SkillFrontmatter {
	const today = window.moment().format('YYYY-MM-DD');
	return {
		type: 'skill',
		tags: [],
		aliases: [],
		created: today,
		updated: today,
		[propertyName('description')]: description,
		[propertyName('destinations')]: [],
	};
}

export interface InstructionsFrontmatter {
	type: 'instructions';
	tags: string[];
	aliases: string[];
	created: string;
	updated: string;
}

export function buildInstructionsFrontmatter(): InstructionsFrontmatter {
	const today = window.moment().format('YYYY-MM-DD');
	return { type: 'instructions', tags: [], aliases: [], created: today, updated: today };
}

export interface EvalFrontmatter {
	type: 'eval';
	tags: string[];
	created: string;
}

/** Points to the note under test by path, which follows it when it is renamed inside Obsidian. */
export function buildEvalFrontmatter(target: string): EvalFrontmatter {
	return { type: 'eval', tags: [], created: window.moment().format('YYYY-MM-DD'), [propertyName('evalTarget')]: target };
}
