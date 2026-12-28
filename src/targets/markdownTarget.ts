import { stringifyYaml } from 'obsidian';
import { readNote } from '../storage/readNote';
import { readFields, renderFields } from './fields';
import { keepEquivalentName } from './names';
import type { ParsedFile, Target } from './types';

type MarkdownTargetSpec = Omit<Target, 'render' | 'normalize' | 'parse'> & {
	/** `name` as written in the file. Absent for a tool that takes it from the file name. */
	nameFor?: (baseName: string) => string;
};

/** YAML frontmatter plus Markdown instructions: the format shared by every target except Codex (`codexTarget.ts`). */
export function markdownTarget({ nameFor, ...spec }: MarkdownTargetSpec): Target {
	const managed = new Set([...(nameFor ? ['name'] : []), 'description', ...spec.fields.map((field) => field.key)]);
	const unmanagedOf = (data: Record<string, unknown>) =>
		Object.fromEntries(Object.entries(data).filter(([key]) => !managed.has(key)));

	const build = (
		name: string,
		content: { description: string; instructions: string },
		properties: Record<string, unknown>,
		existing: Record<string, unknown>
	): string => {
		const frontmatter = {
			...(nameFor ? { name } : {}),
			description: content.description,
			...renderFields(spec.fields, properties),
			...unmanagedOf(existing),
		};
		return `---\n${stringifyYaml(frontmatter)}---\n\n${content.instructions.trim()}\n`;
	};

	const parse = (text: string): ParsedFile => {
		const { frontmatter, body } = readNote(text.replace(/\r\n/g, '\n'));
		return {
			name: typeof frontmatter.name === 'string' ? frontmatter.name : '',
			description: typeof frontmatter.description === 'string' ? frontmatter.description.trim() : '',
			instructions: body.trim(),
			properties: readFields(spec.fields, frontmatter),
			unmanaged: Object.keys(unmanagedOf(frontmatter)),
		};
	};

	return {
		...spec,
		parse,
		render(source, existing) {
			const current = existing === undefined ? {} : readOrEmpty(existing);
			const name = nameFor?.(source.baseName) ?? '';
			// A skill's name must match its folder; an agent's may be referred to elsewhere.
			const kept = spec.kind === 'agent' ? keepEquivalentName(name, current.name) : name;
			return build(kept, source, source.frontmatter, current);
		},
		normalize(text) {
			const parsed = parse(text);
			return build(parsed.name, parsed, parsed.properties, readOrEmpty(text));
		},
	};
}

function readOrEmpty(text: string): Record<string, unknown> {
	try {
		return readNote(text).frontmatter;
	} catch {
		// Malformed YAML: nothing can be carried over. The user sees the diff before it is replaced.
		return {};
	}
}
