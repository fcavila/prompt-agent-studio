import { readFields, renderFields } from './fields';
import { flatBaseName, flatFile, keepEquivalentName, strictName } from './names';
import { readToml, tomlBlock, tomlValue } from './toml';
import type { TomlFile } from './toml';
import type { ParsedFile, Target, TargetField } from './types';

const FIELDS: TargetField[] = [
	{ property: 'codex_model', key: 'model', type: 'string' },
	{ property: 'codex_reasoning_effort', key: 'model_reasoning_effort', type: 'string' },
	{ property: 'codex_reasoning_summary', key: 'model_reasoning_summary', type: 'string' },
	{ property: 'codex_verbosity', key: 'model_verbosity', type: 'string' },
];
const INSTRUCTIONS = 'developer_instructions';
const MANAGED = new Set(['name', 'description', INSTRUCTIONS, ...FIELDS.map((field) => field.key)]);

function build(
	name: string,
	content: { description: string; instructions: string },
	properties: Record<string, unknown>,
	existing: TomlFile | undefined
): string {
	const fields = renderFields(FIELDS, properties) as Record<string, string>;
	const values = { name, description: content.description, ...fields };
	const lines = Object.entries(values).map(([key, value]) => `${key} = ${tomlValue(value)}`);
	lines.push(`${INSTRUCTIONS} = ${tomlBlock(content.instructions.trim())}`);
	const kept = existing?.entries.filter((entry) => !MANAGED.has(entry.key)).map((entry) => entry.raw) ?? [];
	const tables = existing?.tables ? `\n${existing.tables}\n` : '';
	return `${[...lines, ...kept].join('\n')}\n${tables}`;
}

const readFile = (text: string): TomlFile => readToml(text.replace(/\r\n/g, '\n'));

function readOrNothing(text: string | undefined): TomlFile | undefined {
	try {
		return text === undefined ? undefined : readFile(text);
	} catch {
		// Malformed: nothing can be carried over. The user sees the diff before it is replaced.
		return undefined;
	}
}

function parse(text: string): ParsedFile {
	const { entries, tableNames } = readFile(text);
	const data = Object.fromEntries(entries.filter((entry) => entry.key).map((entry) => [entry.key, entry.value]));
	const textOf = (key: string) => (typeof data[key] === 'string' ? data[key].trim() : '');
	return {
		name: textOf('name'),
		description: textOf('description'),
		instructions: textOf(INSTRUCTIONS),
		properties: readFields(FIELDS, data),
		unmanaged: [...new Set([...Object.keys(data).filter((key) => !MANAGED.has(key)), ...tableNames])],
	};
}

/** https://learn.chatgpt.com/docs/agent-configuration/subagents — one TOML file per agent. */
export const codexTarget: Target = {
	id: 'codex',
	label: 'Codex',
	kind: 'agent',
	folderExample: 'C:/Users/you/.codex/agents',
	homeFolder: '.codex/agents',
	needsDescription: true,
	fields: FIELDS,
	fileFor: (baseName) => flatFile(strictName(baseName), '.toml'),
	baseNameOf: (path) => flatBaseName(path, '.toml'),
	parse,
	render(source, existing) {
		const file = readOrNothing(existing);
		const current = file?.entries.find((entry) => entry.key === 'name')?.value;
		return build(keepEquivalentName(strictName(source.baseName), current), source, source.frontmatter, file);
	},
	normalize(text) {
		const parsed = parse(text);
		return build(parsed.name, parsed, parsed.properties, readFile(text));
	},
};
