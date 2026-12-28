import * as fs from 'fs';
import * as path from 'path';
import { generateExampleBase } from '../src/bases/exampleBase';
import { buildAgentFrontmatter } from '../src/storage/frontmatterSchema';

// js-yaml is an existing transitive devDependency (see package-lock.json /
// package.json) with no bundled TypeScript declarations. Loading it via the
// untyped `require` global (typed `any` by @types/node's NodeRequire) avoids
// pulling in `@types/js-yaml` just for this one test, per RESEARCH.md's
// Don't Hand-Roll guidance (no YAML library in src/ — test-only usage here).
// eslint-disable-next-line @typescript-eslint/no-require-imports -- justification above (no typed js-yaml import path)
const yaml = require('js-yaml') as { load: (input: string) => unknown };

// `window.moment` is bundled globally by Obsidian at runtime; stub it here
// since Jest's node test environment has no `window`, and the invariant
// describe block below calls buildAgentFrontmatter() which depends on it
// (same stub shape as tests/frontmatterSchema.test.ts).
beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({ format: () => '2026-07-23' }),
	};
});

interface ParsedBaseView {
	type: string;
	name?: string;
	groupBy?: { property: string; direction?: string };
	order?: string[];
}

interface ParsedBase {
	filters?: unknown;
	views: ParsedBaseView[];
}

describe('generateExampleBase', () => {
	it('parses as valid YAML with no error', () => {
		expect(() => yaml.load(generateExampleBase())).not.toThrow();
	});

	it('has a views array with a table view grouped by type', () => {
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		expect(Array.isArray(parsed.views)).toBe(true);
		expect(parsed.views.length).toBeGreaterThan(0);

		const tableView = parsed.views.find((view) => view.type === 'table');
		expect(tableView).toBeDefined();
		expect(tableView?.groupBy).toEqual({ property: 'type', direction: 'ASC' });
	});

	it("includes type, tags, platform, and descricao in the table view's order (D-19)", () => {
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		const tableView = parsed.views.find((view) => view.type === 'table');
		expect(tableView?.order).toEqual(
			expect.arrayContaining(['file.name', 'type', 'tags', 'platform', 'descricao'])
		);
	});

	it('places descricao after platform in order, preserving append-only growth (D-19)', () => {
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		const tableView = parsed.views.find((view) => view.type === 'table');
		const order = tableView?.order ?? [];
		const platformIndex = order.indexOf('platform');
		const descricaoIndex = order.indexOf('descricao');
		expect(platformIndex).toBeGreaterThanOrEqual(0);
		expect(descricaoIndex).toBeGreaterThan(platformIndex);
	});

	it('scopes filters to the plugin notes by folder AND type (prompt or agent), not the whole vault (WR-04)', () => {
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		expect(parsed.filters).toBeDefined();
		const filtersText = JSON.stringify(parsed.filters);
		expect(filtersText).toContain('prompt');
		expect(filtersText).toContain('agent');
		expect(filtersText).toContain('file.folder');
		expect(filtersText).toContain('Agentes de IA/Studio');
	});

	it('keeps groupBy as an OBJECT ({ property, direction }), never a scalar (regression, UAT G-01-3)', () => {
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		const tableView = parsed.views.find((view) => view.type === 'table');
		expect(tableView?.groupBy).toEqual({ property: 'type', direction: 'ASC' });
	});

	it("shipExampleBase()'s idempotency guard (early return when the file already exists) is still present in main.ts (T-01-04, D-19)", () => {
		const mainPath = path.join(process.cwd(), 'src', 'main.ts');
		const mainSource = fs.readFileSync(mainPath, 'utf-8');
		const shipMethodMatch = mainSource.match(
			/private async shipExampleBase\(\): Promise<void> \{[\s\S]*?\n\t\}/
		);
		expect(shipMethodMatch).not.toBeNull();
		const shipMethodBody = shipMethodMatch?.[0] ?? '';
		expect(shipMethodBody).toContain('getAbstractFileByPath(libraryBasePath())');
		expect(shipMethodBody).toContain('return;');
	});
});

describe('generateExampleBase / buildAgentFrontmatter Base-column drift invariant', () => {
	// Property names that deliberately do NOT appear as a column in the
	// shipped .base table view's `order` list. Each exclusion is a versioned
	// decision, not an oversight — this is the companion test to Plan
	// 06-01's assumption-delta checkpoint: any Property added to
	// buildAgentFrontmatter() must either join `order` or be added here with
	// a reason, or the invariant test below goes red.
	const BASE_EXCLUDED_PROPERTIES = [
		// `aliases` is search-noise in a table column (Obsidian already
		// surfaces it in the Properties panel / search), not something a
		// user scans a grouped agent table for.
		'aliases',
		// `created`/`updated` are sort/metadata fields already covered by
		// the Base's native file sorting and this view's `groupBy` — adding
		// them as columns would duplicate information the table already
		// exposes structurally.
		'created',
		'updated',
	];

	it('every buildAgentFrontmatter() key is either in order or in BASE_EXCLUDED_PROPERTIES', () => {
		const frontmatter = buildAgentFrontmatter('claude-code', 'descrição de teste');
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		const tableView = parsed.views.find((view) => view.type === 'table');
		const order = tableView?.order ?? [];

		// Collect into an array (rather than asserting inside the loop) so a
		// failure's diff names every undecided key at once, not just the
		// first one — the whole point of this invariant is legibility for
		// whoever adds the next Property.
		const undecidedKeys = Object.keys(frontmatter).filter(
			(key) => !order.includes(key) && !BASE_EXCLUDED_PROPERTIES.includes(key)
		);
		expect(undecidedKeys).toEqual([]);
	});

	it('BASE_EXCLUDED_PROPERTIES and order are disjoint (no name appears in both)', () => {
		const parsed = yaml.load(generateExampleBase()) as ParsedBase;
		const tableView = parsed.views.find((view) => view.type === 'table');
		const order = tableView?.order ?? [];

		const intersection = BASE_EXCLUDED_PROPERTIES.filter((name) => order.includes(name));
		expect(intersection).toEqual([]);
	});
});
