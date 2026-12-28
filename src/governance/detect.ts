/** What a note's own settings let it do. A tool that gets no limit gets every tool: that is how all of them work. */

import { fieldValue } from '../targets/fields';
import { noteKind } from '../targets/noteSource';
import { destinationsOf, getTarget } from '../targets/registry';
import type { TargetId } from '../targets/types';
import type { Trait } from './record';

const COMMAND_TOOLS = /^(?:\*|bash|shell|execute|powershell|run_shell_command|run_command)$/i;
const FILE_TOOLS = /^(?:\*|write|edit|multiedit|notebookedit|write_file|replace|str_replace_editor)$/i;
/** `!` before a command in backquotes: Claude Code runs it as soon as the skill is loaded. */
const COMMAND_IN_SKILL = /(?:^|\s)!`[^`\n]+`/m;

/** One entry per tool: `Bash`, or `Bash(git *)` with the commands it is about. */
const entriesOf = (value: unknown): string[] => {
	const text = Array.isArray(value) ? value.join(', ') : value;
	return typeof text === 'string' ? (text.match(/[^\s,(]+(?:\([^)]*\))?/g) ?? []) : [];
};
/** Allowed only for some commands, it still runs commands. */
const toolNames = (value: unknown): string[] => entriesOf(value).map((entry) => entry.replace(/\(.*$/, ''));

/** The names of the tools a destination gets, or undefined when nothing limits them. */
function toolsFor(id: TargetId, frontmatter: Record<string, unknown>): string[] | undefined {
	if (id === 'cursor') return frontmatter.cursor_readonly === true ? [] : undefined;
	const field = getTarget(id).fields.find(({ key }) => key === 'tools');
	const value = field && fieldValue(field, frontmatter[field.property]);
	return value === undefined ? undefined : toolNames(value);
}

export function detectTraits(frontmatter: Record<string, unknown>, body: string): Trait[] {
	const kind = noteKind(frontmatter.type);
	const found = new Set<Trait>();
	const look = (names: string[]): void => {
		if (names.some((name) => COMMAND_TOOLS.test(name))) found.add('commands');
		if (names.some((name) => FILE_TOOLS.test(name))) found.add('files');
	};
	if (kind === 'skill') {
		// Only what the skill asks for: without a list it uses what the conversation already allows.
		look(toolNames(frontmatter.skill_allowed_tools));
		if (COMMAND_IN_SKILL.test(body)) found.add('commands');
	} else if (kind === 'agent') {
		for (const id of destinationsOf(kind, frontmatter)) {
			const denied = id === 'claude-code' ? entriesOf(frontmatter.cc_disallowed_tools) : [];
			// Denied only for some commands, the entry has them in its name and removes nothing here.
			const everything = ['Bash', 'Write', 'Edit'];
			look((toolsFor(id, frontmatter) ?? everything).filter((name) => !denied.includes(name)));
		}
	}
	return [...found];
}
