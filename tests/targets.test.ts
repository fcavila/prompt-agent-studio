import { targetsFor, TARGETS, destinationsOf, getTarget } from '../src/targets/registry';
import { strictName } from '../src/targets/names';
import type { NoteSource, TargetId } from '../src/targets/types';

const SAMPLE = { string: 'x: "1" #a', csv: 'A, B', spaced: 'A B', list: ['A', 'B'], number: 3, boolean: false };

const sourceFor = (id: TargetId): NoteSource => {
	const target = getTarget(id);
	return {
		kind: target.kind,
		baseName: 'revisor-de-codigo',
		description: 'Revisa código: use "sempre" que houver um PR #novo.',
		instructions: '# Título\n\nLinha com `código` e --- traços.\n\n---\n\nFim.',
		frontmatter: {
			descricao: 'never copied as is',
			tags: ['private'],
			...Object.fromEntries(target.fields.map((f) => [f.property, SAMPLE[f.type]])),
		},
	};
};

describe.each(TARGETS.map((target) => target.id))('target %s', (id) => {
	const target = getTarget(id);
	const source = sourceFor(id);

	it('recovers everything it wrote', () => {
		const parsed = target.parse(target.render(source));
		expect(parsed.description).toBe(source.description);
		expect(parsed.instructions).toBe(source.instructions);
		expect(parsed.unmanaged).toEqual([]);
		const { descricao: _d, tags: _t, ...fields } = source.frontmatter;
		expect(parsed.properties).toEqual(fields);
	});

	it('writes only its own fields, and leaves out the empty ones', () => {
		const bare = target.render({ ...source, frontmatter: { tags: ['private'], cc_model: '', other: 'private' } });
		expect(bare).not.toContain('private');
		for (const { key } of target.fields) expect(bare).not.toMatch(new RegExp(`^${key}\\b`, 'm'));
	});

	it('maps a note name to a file and back', () => {
		const file = target.fileFor('Revisor de Código');
		expect(target.baseNameOf(file)).toBe('revisor-de-codigo');
		expect(target.fileFor('!!!')).toBe(id === 'claude-code' ? '!!!.md' : '');
	});

	it('does not count Windows line endings as a change', () => {
		const text = target.render(source);
		expect(target.normalize(text.replace(/\n/g, '\r\n'))).toBe(text);
	});
});

it.each(['claude-code', 'claude-skills', 'copilot'] as const)('%s keeps keys the plugin does not manage', (id) => {
	const target = getTarget(id);
	const source = sourceFor(id);
	const existing = '---\nname: x\nhooks:\n  - a\ndescription: old\n---\n\nold\n';
	const written = target.render(source, existing);
	expect(target.parse(written).unmanaged).toEqual(['hooks']);
	expect(target.parse(written).description).toBe(source.description);
});

it('OpenCode takes the name from the file, and a name already there stays', () => {
	const target = getTarget('opencode');
	expect(target.render(sourceFor('opencode'))).not.toMatch(/^name:/m);
	expect(target.render(sourceFor('opencode'), '---\nname: team/x\n---\nold\n')).toMatch(/^name: team\/x$/m);
});

describe('codex TOML', () => {
	const codex = getTarget('codex');
	const official = [
		'# reviewed by me',
		'name = "ui_fixer"',
		"description = 'Fixes \\d things'",
		'nickname_candidates = [ # both',
		'  "a]", "b",',
		']',
		'features.shell_tool = false',
		'developer_instructions = """',
		'Own the fix. \\',
		'   Joined. "quoted" \\u00e9',
		'[not a table]',
		'"""',
		'',
		'[[skills.config]]',
		'path = "/x/SKILL.md"',
		'enabled = false',
		'',
	].join('\n');

	it('reads every string form', () => {
		expect(codex.parse(official)).toEqual({
			name: 'ui_fixer',
			description: 'Fixes \\d things',
			instructions: 'Own the fix. Joined. "quoted" é\n[not a table]',
			properties: {},
			unmanaged: ['nickname_candidates', 'features', 'skills'],
		});
	});

	it('rewriting keeps comments, unknown keys, tables and the original name', () => {
		const written = codex.render({ ...sourceFor('codex'), baseName: 'ui-fixer' }, official);
		expect(written).toContain('name = "ui_fixer"');
		expect(written).toContain('# reviewed by me');
		expect(written).toContain('nickname_candidates = [ # both\n  "a]", "b",\n]');
		expect(written).toContain('features.shell_tool = false');
		expect(written.endsWith('\n[[skills.config]]\npath = "/x/SKILL.md"\nenabled = false\n')).toBe(true);
		expect(codex.normalize(written)).toBe(written);
	});

	it.each(['C:\\new\\table', 'a """"" b', 'ends with "', 'tab\t bell\u0007', "'''"])('survives %j', (text) => {
		const source = { ...sourceFor('codex'), instructions: text, description: text };
		const parsed = codex.parse(codex.render(source));
		expect([parsed.instructions, parsed.description]).toEqual([text, text]);
	});

	it.each(['name = "a', 'name "a"', 'x = [1', 'name = "a"\nname = "b"', 'name = "\\q"'])('rejects %j', (text) => {
		expect(() => codex.parse(text)).toThrow('TOML');
	});
});

it('an agent keeps an equivalent name; a skill always takes the name of its folder', () => {
	const existing = '---\nname: Rev_Codigo\ndescription: d\n---\nx\n';
	const nameIn = (id: TargetId) =>
		getTarget(id).parse(getTarget(id).render({ ...sourceFor(id), baseName: 'rev-codigo' }, existing)).name;
	expect(nameIn('claude-code')).toBe('Rev_Codigo');
	expect(nameIn('claude-skills')).toBe('rev-codigo');
});

it('a value of the wrong type is left out instead of guessed', () => {
	const text = getTarget('claude-code').render({
		...sourceFor('claude-code'),
		frontmatter: { cc_max_turns: 'many', cc_background: 'yes', cc_tools: 5 },
	});
	expect(text).not.toMatch(/maxTurns|background|tools/);
});

describe('strictName', () => {
	it.each([
		['Análise de Editais (v2)', 'analise-de-editais-v2'],
		['--a__b--', 'a-b'],
		['日本', ''],
	])('%s -> %s', (title, expected) => expect(strictName(title)).toBe(expected));

	it('never passes 64 characters nor ends in a hyphen', () => {
		const name = strictName(`${'a'.repeat(63)} b`);
		expect(name).toBe('a'.repeat(63));
	});
});

describe('destinationsOf', () => {
	it('an agent without the property goes to its platform; a reference-only one goes nowhere', () => {
		expect(destinationsOf('agent', { platform: 'claude-code' })).toEqual(['claude-code']);
		expect(destinationsOf('agent', { platform: 'custom-gpt' })).toEqual([]);
	});
	it('an explicit list wins, even when empty, and other kinds or unknown names are ignored', () => {
		expect(destinationsOf('agent', { platform: 'claude-code', destinos: [] })).toEqual([]);
		expect(destinationsOf('agent', { destinos: ['copilot', 'claude-skills', 'nope'] })).toEqual(['copilot']);
		expect(destinationsOf('skill', { destinos: 'agents-skills, claude-skills' })).toEqual([
			'claude-skills',
			'agents-skills',
		]);
	});
	it('a skill goes nowhere by default', () => expect(destinationsOf('skill', {})).toEqual([]));
	it('every target belongs to exactly one kind', () => {
		expect(targetsFor('agent').length + targetsFor('skill').length).toBe(TARGETS.length);
	});
});
