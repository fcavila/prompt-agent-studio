import { readProperty } from '../storage/properties';
import { slugify } from '../storage/slugify';
import { codexTarget } from './codexTarget';
import { markdownTarget } from './markdownTarget';
import { flatBaseName, flatFile, strictName } from './names';
import type { NoteKind, Target, TargetField, TargetId } from './types';

const EFFORT = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

/** https://code.claude.com/docs/en/sub-agents */
const claudeCode = markdownTarget({
	id: 'claude-code',
	label: 'Claude Code',
	kind: 'agent',
	folderExample: 'C:/Users/you/.claude/agents',
	homeFolder: '.claude/agents',
	// Claude Code loads it anyway, so the sync only warns.
	needsDescription: false,
	nameFor: slugify,
	fileFor: (baseName) => flatFile(slugify(baseName), '.md'),
	baseNameOf: (path) => flatBaseName(path, '.md'),
	fields: [
		{ property: 'cc_tools', key: 'tools', type: 'csv' },
		{ property: 'cc_model', key: 'model', type: 'string' },
		{
			property: 'cc_color',
			key: 'color',
			type: 'string',
			values: ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'],
		},
		{ property: 'cc_disallowed_tools', key: 'disallowedTools', type: 'csv' },
		{
			property: 'cc_permission_mode',
			key: 'permissionMode',
			type: 'string',
			values: ['default', 'manual', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions', 'plan'],
		},
		{ property: 'cc_max_turns', key: 'maxTurns', type: 'number' },
		{ property: 'cc_skills', key: 'skills', type: 'list' },
		{ property: 'cc_memory', key: 'memory', type: 'string', values: ['user', 'project', 'local'] },
		{ property: 'cc_effort', key: 'effort', type: 'string', values: EFFORT },
		{ property: 'cc_isolation', key: 'isolation', type: 'string', values: ['worktree'] },
		{ property: 'cc_background', key: 'background', type: 'boolean' },
	],
});

/** https://github.com/github/docs/blob/main/content/copilot/reference/custom-agents-configuration.md */
const copilot = markdownTarget({
	id: 'copilot',
	label: 'GitHub Copilot',
	kind: 'agent',
	folderExample: 'C:/projects/app/.github/agents',
	homeFolder: '.copilot/agents',
	needsDescription: true,
	maxInstructions: 30_000,
	nameFor: (baseName) => baseName,
	fileFor: (baseName) => flatFile(strictName(baseName), '.agent.md'),
	baseNameOf: (path) => flatBaseName(path, '.agent.md'),
	fields: [
		{ property: 'copilot_tools', key: 'tools', type: 'list' },
		{ property: 'copilot_model', key: 'model', type: 'string' },
		{ property: 'copilot_target', key: 'target', type: 'string', values: ['vscode', 'github-copilot'] },
		{ property: 'copilot_disable_model_invocation', key: 'disable-model-invocation', type: 'boolean' },
		{ property: 'copilot_user_invocable', key: 'user-invocable', type: 'boolean' },
	],
});

/** https://github.com/google-gemini/gemini-cli/blob/main/docs/core/subagents.md */
const geminiCli = markdownTarget({
	id: 'gemini-cli',
	label: 'Gemini CLI',
	kind: 'agent',
	folderExample: 'C:/Users/you/.gemini/agents',
	homeFolder: '.gemini/agents',
	needsDescription: true,
	nameFor: strictName,
	fileFor: (baseName) => flatFile(strictName(baseName), '.md'),
	baseNameOf: (path) => flatBaseName(path, '.md'),
	fields: [
		{ property: 'gemini_tools', key: 'tools', type: 'list' },
		{ property: 'gemini_model', key: 'model', type: 'string' },
		{ property: 'gemini_temperature', key: 'temperature', type: 'number' },
		{ property: 'gemini_max_turns', key: 'max_turns', type: 'number' },
		{ property: 'gemini_timeout_mins', key: 'timeout_mins', type: 'number' },
	],
});

/** https://cursor.com/docs/subagents (redirects to docs.grok.com since the rename) */
const cursor = markdownTarget({
	id: 'cursor',
	label: 'Cursor',
	kind: 'agent',
	folderExample: 'C:/Users/you/.cursor/agents',
	homeFolder: '.cursor/agents',
	needsDescription: false,
	nameFor: strictName,
	fileFor: (baseName) => flatFile(strictName(baseName), '.md'),
	baseNameOf: (path) => flatBaseName(path, '.md'),
	fields: [
		{ property: 'cursor_model', key: 'model', type: 'string' },
		{ property: 'cursor_readonly', key: 'readonly', type: 'boolean' },
		{ property: 'cursor_background', key: 'is_background', type: 'boolean' },
	],
});

/**
 * https://github.com/sst/opencode/blob/dev/services/site/src/docs/v1/content/agents.mdx
 * Only the fields both versions 1 and 2 read. The name comes from the file: version 1
 * would send an unknown `name` to the model's provider as an option.
 */
const openCode = markdownTarget({
	id: 'opencode',
	label: 'OpenCode',
	kind: 'agent',
	folderExample: 'C:/Users/you/.config/opencode/agents',
	homeFolder: '.config/opencode/agents',
	needsDescription: true,
	fileFor: (baseName) => flatFile(strictName(baseName), '.md'),
	baseNameOf: (path) => flatBaseName(path, '.md'),
	fields: [
		{ property: 'opencode_mode', key: 'mode', type: 'string', values: ['primary', 'subagent', 'all'] },
		{ property: 'opencode_model', key: 'model', type: 'string' },
		{ property: 'opencode_steps', key: 'steps', type: 'number' },
		{ property: 'opencode_hidden', key: 'hidden', type: 'boolean' },
		{ property: 'opencode_color', key: 'color', type: 'string' },
	],
});

/** https://github.com/block/goose/blob/main/documentation/docs/guides/context-engineering/custom-agents.md */
const goose = markdownTarget({
	id: 'goose',
	label: 'Goose',
	kind: 'agent',
	folderExample: 'C:/Users/you/.agents/agents',
	homeFolder: '.agents/agents',
	needsDescription: false,
	nameFor: strictName,
	fileFor: (baseName) => flatFile(strictName(baseName), '.md'),
	baseNameOf: (path) => flatBaseName(path, '.md'),
	fields: [{ property: 'goose_model', key: 'model', type: 'string' }],
});

const SKILL_FILE = '/SKILL.md';

const skillLayout = {
	kind: 'skill' as const,
	needsDescription: true,
	nameFor: strictName,
	fileFor: (baseName: string) => flatFile(strictName(baseName), SKILL_FILE),
	baseNameOf: (path: string) => (path.endsWith(SKILL_FILE) ? path.slice(0, -SKILL_FILE.length) : null),
};

/** https://github.com/agentskills/agentskills/blob/main/docs/specification.mdx */
const SKILL_SPEC_FIELDS: TargetField[] = [
	{ property: 'skill_license', key: 'license', type: 'string' },
	{ property: 'skill_compatibility', key: 'compatibility', type: 'string' },
	{ property: 'skill_allowed_tools', key: 'allowed-tools', type: 'spaced' },
];

/** The standard fields plus Claude Code's own: https://code.claude.com/docs/en/skills */
const claudeSkills = markdownTarget({
	...skillLayout,
	id: 'claude-skills',
	label: 'Skills (Claude Code)',
	folderExample: 'C:/Users/you/.claude/skills',
	homeFolder: '.claude/skills',
	fields: [
		...SKILL_SPEC_FIELDS,
		{ property: 'cc_when_to_use', key: 'when_to_use', type: 'string' },
		{ property: 'cc_argument_hint', key: 'argument-hint', type: 'string' },
		{ property: 'cc_disable_model_invocation', key: 'disable-model-invocation', type: 'boolean' },
		{ property: 'cc_user_invocable', key: 'user-invocable', type: 'boolean' },
		{ property: 'cc_disallowed_tools', key: 'disallowed-tools', type: 'csv' },
		{ property: 'cc_model', key: 'model', type: 'string' },
		{ property: 'cc_effort', key: 'effort', type: 'string', values: EFFORT },
		{ property: 'cc_context', key: 'context', type: 'string', values: ['fork'] },
		{ property: 'cc_agent', key: 'agent', type: 'string' },
		{ property: 'cc_paths', key: 'paths', type: 'list' },
	],
});

const agentsSkills = markdownTarget({
	...skillLayout,
	id: 'agents-skills',
	label: 'Skills (.agents)',
	folderExample: 'C:/Users/you/.agents/skills',
	homeFolder: '.agents/skills',
	fields: SKILL_SPEC_FIELDS,
});

/** https://github.com/cline/cline/blob/main/docs/customization/skills.mdx */
const clineSkills = markdownTarget({
	...skillLayout,
	id: 'cline-skills',
	label: 'Skills (Cline)',
	folderExample: 'C:/Users/you/.cline/skills',
	homeFolder: '.cline/skills',
	fields: SKILL_SPEC_FIELDS,
});

export const TARGETS: readonly Target[] = [
	claudeCode,
	codexTarget,
	copilot,
	geminiCli,
	cursor,
	openCode,
	goose,
	claudeSkills,
	agentsSkills,
	clineSkills,
];

export const TARGET_IDS: readonly TargetId[] = TARGETS.map((target) => target.id);

export function isTargetId(value: unknown): value is TargetId {
	return TARGET_IDS.includes(value as TargetId);
}

export function getTarget(id: TargetId): Target {
	const target = TARGETS.find((candidate) => candidate.id === id);
	if (!target) throw new Error(`Unknown target: ${id}`);
	return target;
}

export function targetsFor(kind: NoteKind): Target[] {
	return TARGETS.filter((target) => target.kind === kind);
}

/** Without a list of destinations, an agent goes to its own `platform`. */
export function destinationsOf(kind: NoteKind, frontmatter: Record<string, unknown>): TargetId[] {
	const listed = readProperty(frontmatter, 'destinations');
	const values: unknown[] = Array.isArray(listed)
		? listed
		: typeof listed === 'string'
			? listed.split(',').map((value) => value.trim())
			: kind === 'agent'
				? [frontmatter.platform]
				: [];
	return targetsFor(kind)
		.map((target) => target.id)
		.filter((id) => values.includes(id));
}
