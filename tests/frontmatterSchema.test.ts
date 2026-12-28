import {
	buildPromptFrontmatter,
	buildAgentFrontmatter,
	AgentPlatform,
	AgentFrontmatter,
	defaultCategory,
	AGENT_PLATFORMS,
} from '../src/storage/frontmatterSchema';

// `window.moment` is bundled globally by Obsidian at runtime (Pitfall 4);
// stub it here since Jest's node test environment has no `window`.
const FAKE_DATE = '2026-07-23';
beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => FAKE_DATE }),
	};
});

describe('buildPromptFrontmatter', () => {
	it('has exactly type/tags/aliases/created/updated/category and no platform key', () => {
		const fm = buildPromptFrontmatter();
		expect(fm.type).toBe('prompt');
		expect(fm.tags).toEqual([]);
		expect(fm.aliases).toEqual([]);
		expect(fm.created).toBe(FAKE_DATE);
		expect(fm.updated).toBe(FAKE_DATE);
		expect('platform' in fm).toBe(false);
		expect(Object.keys(fm).sort()).toEqual(['aliases', 'category', 'created', 'tags', 'type', 'updated']);
	});

	it('sets category to the default ("Geral") for new notes (D-04/D-05)', () => {
		const fm = buildPromptFrontmatter();
		expect(fm.category).toBe('Geral');
		expect(fm.category).toBe(defaultCategory());
		expect(defaultCategory()).toBe('Geral');
	});

	it('never emits variaveis — the field is written later by Run/Copy, not at note creation (D-06)', () => {
		const fm = buildPromptFrontmatter();
		expect(fm).not.toHaveProperty('variaveis');
	});
});

describe('buildAgentFrontmatter', () => {
	const platforms: AgentPlatform[] = ['claude-code', 'custom-gpt', 'gemini-gem'];

	it.each(platforms)('has type=agent and platform=%s within the AgentPlatform union', (platform) => {
		const fm = buildAgentFrontmatter(platform, 'Descrição de teste');
		expect(fm.type).toBe('agent');
		expect(fm.platform).toBe(platform);
		expect(['claude-code', 'custom-gpt', 'gemini-gem']).toContain(fm.platform);
	});

	it('carries the descricao argument through verbatim (D-04)', () => {
		const fm = buildAgentFrontmatter('claude-code', 'Descrição de teste');
		expect(fm.descricao).toBe('Descrição de teste');
	});

	it('never produces a type other than prompt/agent', () => {
		const prompt = buildPromptFrontmatter();
		const agent = buildAgentFrontmatter('claude-code', 'Descrição de teste');
		expect(['prompt', 'agent']).toContain(prompt.type);
		expect(['prompt', 'agent']).toContain(agent.type);
	});
});

describe('AGENT_PLATFORMS (IN-01, 06-09 gap closure)', () => {
	it('lists the tools with files first, then the two reference-only platforms', () => {
		expect(AGENT_PLATFORMS).toEqual([
			'claude-code',
			'codex',
			'copilot',
			'gemini-cli',
			'cursor',
			'opencode',
			'goose',
			'custom-gpt',
			'gemini-gem',
		]);
	});

	// The readonly-ness itself is a compile-time guarantee (`npx tsc -noEmit`),
	// not something a runtime test can meaningfully assert — TypeScript's
	// `readonly` does not freeze the array at runtime, so a test that tried to
	// mutate it and expect a thrown exception would be asserting something false.
});

describe('AgentFrontmatter.cc_tools / cc_model (D-06, Plan 08-05)', () => {
	it('buildAgentFrontmatter() never emits cc_tools nor cc_model — same precedent as variaveis/category', () => {
		const fm = buildAgentFrontmatter('claude-code', 'algo');
		expect(fm).not.toHaveProperty('cc_tools');
		expect(fm).not.toHaveProperty('cc_model');
	});

	it('Object.keys(buildAgentFrontmatter(...)) is exactly the pre-existing key set, unchanged by this task', () => {
		const fm = buildAgentFrontmatter('claude-code', 'algo');
		expect(Object.keys(fm).sort()).toEqual([
			'aliases',
			'created',
			'descricao',
			'platform',
			'tags',
			'type',
			'updated',
		]);
	});

	it('accepts an object with cc_tools (string[]) and cc_model (string) — type-level acceptance', () => {
		const fm: AgentFrontmatter = {
			type: 'agent',
			tags: [],
			aliases: [],
			created: FAKE_DATE,
			updated: FAKE_DATE,
			platform: 'claude-code',
			descricao: 'algo',
			cc_tools: ['Read', 'Grep'],
			cc_model: 'haiku',
		};
		expect(fm.cc_tools).toEqual(['Read', 'Grep']);
		expect(fm.cc_model).toBe('haiku');
	});
});
