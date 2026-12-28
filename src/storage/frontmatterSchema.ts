/**
 * Frontmatter Properties schema for prompt/agent notes (ORG-01, D-07–D-10).
 *
 * `type` names what the note is and nothing else (D-10) —
 * sub-typing (agent platform, prompt category) is never encoded in `type`;
 * it lives in dedicated fields like `platform` instead, so `type` stays a
 * stable, Base-groupable discriminator.
 */

import type { ProviderId } from '../settings/settingsSchema';
import type { AgentTargetId } from '../targets/types';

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
	/** Free-text category (D-04/D-05) — defaulted to DEFAULT_CATEGORY for new notes by buildPromptFrontmatter(); backfilled for pre-existing notes by backfillCategory.ts (D-06). */
	category?: string;
	/**
	 * `variaveis` — names of `{{var}}` placeholders detected in the note body,
	 * written as a Property of type List for Obsidian Properties/Bases
	 * discovery (D-05). Absent on new notes — only appears after the first
	 * Run or Copy, written by runPrompt.ts and the Copy path in main.ts,
	 * never by hand (D-06). The body is the single source of truth: this
	 * field is always overwritten in full to match it, never merged (D-07).
	 * Holds names only, never the user's filled-in values (D-08).
	 */
	variaveis?: string[];
}

/** Default category (D-04/D-05/D-06) — new prompt notes get this in buildPromptFrontmatter(); backfillCategory.ts imports this same constant so the default lives in exactly one place. */
export const DEFAULT_CATEGORY = 'Geral';

export interface AgentFrontmatter {
	type: 'agent';
	tags: string[];
	aliases: string[];
	created: string;
	updated: string;
	platform: AgentPlatform;
	/**
	 * Free-text description of the agent (D-04) — always present, never
	 * omitted; written as an empty string when the wizard's Description
	 * field is left blank. Exists as a Property so it becomes a
	 * filterable/visible column in Base views.
	 */
	descricao: string;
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
		category: DEFAULT_CATEGORY,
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
export function buildAgentFrontmatter(platform: AgentPlatform, descricao: string): AgentFrontmatter {
	const today = window.moment().format('YYYY-MM-DD');
	return {
		type: 'agent',
		tags: [],
		aliases: [],
		created: today,
		updated: today,
		platform,
		descricao,
	};
}

export interface SkillFrontmatter {
	type: 'skill';
	tags: string[];
	aliases: string[];
	created: string;
	updated: string;
	/** What the skill does and when to use it: tools read only this to decide whether to load it. */
	descricao: string;
	/** Target ids; see `destinationsOf()`. Starts empty: a new skill goes nowhere until the user says so. */
	destinos: string[];
}

export function buildSkillFrontmatter(descricao: string): SkillFrontmatter {
	const today = window.moment().format('YYYY-MM-DD');
	return { type: 'skill', tags: [], aliases: [], created: today, updated: today, descricao, destinos: [] };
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
	/** Vault path of the note under test. Follows it when it is renamed inside Obsidian. */
	eval_alvo: string;
}

export function buildEvalFrontmatter(target: string): EvalFrontmatter {
	return { type: 'eval', tags: [], created: window.moment().format('YYYY-MM-DD'), eval_alvo: target };
}
