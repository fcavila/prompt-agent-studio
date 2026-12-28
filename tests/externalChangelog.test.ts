import type { App as ObsidianApp } from 'obsidian';
import {
	buildExternalChangelogSkeleton,
	externalChangelogPath,
	insertExternalChangelogEntry,
	parseCarimbosRegion,
} from '../src/agents/externalChangelog';
import { insertEntryAtTop } from '../src/agents/changelogEntry';
import { createChangelogRecorder } from '../src/changelog/changelogListener';
import { NOT_INDEXED_ERROR, VaultStorage } from '../src/storage/vaultStorage';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { App, Notice, TFile } from './__mocks__/obsidian';

const CARIMBOS_OPEN = '<!-- pas:carimbos -->';
const CARIMBOS_CLOSE = '<!-- /pas:carimbos -->';
const FAKE_DATETIME = '2026-10-03 10:32';
const FAKE_DATE = '2026-10-03';

beforeAll(() => {
	(globalThis as unknown as { window: unknown }).window = {
		...window,
		moment: () => ({
			format: (fmt: string) => (fmt === 'YYYY-MM-DD HH:mm' ? FAKE_DATETIME : FAKE_DATE),
		}),
	};
});

afterEach(() => {
	Notice.instances = [];
	jest.restoreAllMocks();
});

const SKELETON = buildExternalChangelogSkeleton({
	basename: 'Zelador',
	sourcePathNoExt: 'Agentes de IA/Studio/agentes/Zelador',
	today: '2026-10-03',
});

function carimbos(content: string): string[] {
	const lines = content.split('\n');
	const open = lines.findIndex((l) => l.trim() === CARIMBOS_OPEN);
	const close = lines.findIndex((l) => l.trim() === CARIMBOS_CLOSE);
	return lines.slice(open + 1, close).filter((l) => l.trim() !== '');
}

describe('insertEntryAtTop', () => {
	it('puts the entry on top, drops leading blanks and keeps exactly one trailing blank line', () => {
		expect(insertEntryAtTop('', '- a')).toBe('- a\n');
		expect(insertEntryAtTop('\n\n- old\n\n\n', '- new')).toBe('- new\n- old\n');
	});

	it('inserts below the first heading line when the region has one', () => {
		expect(insertEntryAtTop('## Changelog\n\n- old\n', '- new')).toBe('## Changelog\n\n- new\n- old\n');
	});
});

describe('externalChangelog — pure module', () => {
	it('path is <folder>/<basename>-changelog.md, basename kept verbatim (spaces, accents)', () => {
		expect(externalChangelogPath('Agentes de IA/Versionamento', 'Zé - OpenAI (GPT)')).toBe(
			'Agentes de IA/Versionamento/Zé - OpenAI (GPT)-changelog.md'
		);
	});

	it('skeleton uses Portuguese date keys, type changelog, quoted title/alvo, and an empty stamp block', () => {
		expect(SKELETON).toContain('type: changelog');
		expect(SKELETON).toContain('criado: 2026-10-03');
		expect(SKELETON).toContain('atualizado: 2026-10-03');
		expect(SKELETON).not.toMatch(/^(created|updated):/m);
		expect(SKELETON).toContain('title: "Zelador — changelog"');
		expect(SKELETON).toContain('alvo: "[[Agentes de IA/Studio/agentes/Zelador|Zelador]]"');
		expect(SKELETON).toContain('## Histórico');
		expect(parseCarimbosRegion(SKELETON)).toMatchObject({ ok: true });
		expect(carimbos(SKELETON)).toEqual([]);
	});

	it('first insertion goes inside the block and does not reshape the rest of the file', () => {
		const once = insertExternalChangelogEntry(SKELETON, '- 2026-10-03 10:00 — System Prompt');
		expect(carimbos(once)).toEqual(['- 2026-10-03 10:00 — System Prompt']);
		const withoutEntry = once.replace('- 2026-10-03 10:00 — System Prompt\n', '');
		expect(withoutEntry).toBe(SKELETON);
	});

	it('newest stamp on top across several insertions', () => {
		let content = SKELETON;
		content = insertExternalChangelogEntry(content, '- 1');
		content = insertExternalChangelogEntry(content, '- 2');
		content = insertExternalChangelogEntry(content, '- 3');
		expect(carimbos(content)).toEqual(['- 3', '- 2', '- 1']);
	});

	it('a changelog written by hand without the block gets the block appended; text above stays byte-identical', () => {
		const manual = '---\ntype: changelog\n---\n\n# X — changelog\n\n## Histórico\n\n### 2026-10-01 — algo\n- **Motivo:** y\n';
		const out = insertExternalChangelogEntry(manual, '- stamp');
		expect(out.startsWith(manual.replace(/\s+$/, ''))).toBe(true);
		expect(carimbos(out)).toEqual(['- stamp']);
	});

	it('duplicate or out-of-order markers throw — never repaired by inference', () => {
		const dup = SKELETON + `\n${CARIMBOS_OPEN}\n${CARIMBOS_CLOSE}\n`;
		expect(() => insertExternalChangelogEntry(dup, '- x')).toThrow(/duplicate/);
		const swapped = `${CARIMBOS_CLOSE}\n\n${CARIMBOS_OPEN}\n`;
		expect(() => insertExternalChangelogEntry(swapped, '- x')).toThrow(/out-of-order/);
	});

	it('a marker mentioned inline in human text is not a marker', () => {
		const content = SKELETON.replace('## Histórico', `## Histórico\n\nO bloco ${CARIMBOS_OPEN} é da máquina.`);
		expect(parseCarimbosRegion(content)).toMatchObject({ ok: true });
	});
});

function makeApp(): { app: App; storage: VaultStorage } {
	const app = new App();
	const storage = new VaultStorage(app as unknown as ObsidianApp);
	return { app, storage };
}

function makeRaw(systemPrompt?: string): string {
	const fm = `---\ntype: agent\nplatform: claude-code\ndescricao: test agent\nupdated: 2026-07-26\n---\n`;
	let body = generateAgentBody();
	if (systemPrompt !== undefined) body = replaceSectionContent(body, 'system-prompt', systemPrompt);
	return fm + body;
}

const FOLDER = 'Agentes de IA/Versionamento';

describe('VaultStorage.upsertNote', () => {
	it('creates parent folder and the file with edit(buildInitial()) in one write', async () => {
		const { app, storage } = makeApp();
		await storage.upsertNote(`${FOLDER}/n-changelog.md`, () => 'base', (c) => `${c}+edit`);
		const file = app.vault.getAbstractFileByPath(`${FOLDER}/n-changelog.md`) as TFile;
		expect(await app.vault.read(file)).toBe('base+edit');
		expect(app.vault.getAbstractFileByPath(FOLDER)).not.toBeNull();
	});

	it('edits an existing file through process(), never create()', async () => {
		const { app, storage } = makeApp();
		await app.vault.create(`${FOLDER}/n-changelog.md`, 'humano');
		const createSpy = jest.spyOn(app.vault, 'create');
		const before = app.vault.processCallCount;
		await storage.upsertNote(`${FOLDER}/n-changelog.md`, () => 'base', (c) => `${c}+edit`);
		expect(app.vault.processCallCount).toBe(before + 1);
		expect(createSpy).not.toHaveBeenCalled();
	});

	it('throws NOT_INDEXED when the file is on disk but not in the index — and does not overwrite it', async () => {
		const { app, storage } = makeApp();
		await app.vault.create(`${FOLDER}/n-changelog.md`, 'historico escrito a mao');
		app.vault.hideFromIndex(`${FOLDER}/n-changelog.md`);
		const createSpy = jest.spyOn(app.vault, 'create');
		await expect(storage.upsertNote(`${FOLDER}/n-changelog.md`, () => 'base', (c) => c)).rejects.toThrow(NOT_INDEXED_ERROR);
		expect(createSpy).not.toHaveBeenCalled();
	});

	it('throws when a folder sits at the target path', async () => {
		const { app, storage } = makeApp();
		await app.vault.createFolder(`${FOLDER}/n-changelog.md`);
		await expect(storage.upsertNote(`${FOLDER}/n-changelog.md`, () => 'b', (c) => c)).rejects.toThrow(/folder exists/);
	});
});

describe('changelogListener — external target', () => {
	const external = () => ({ changelogTarget: 'external' as const, changelogFolder: FOLDER });

	async function seededAgent(name = 'agente') {
		const { app, storage } = makeApp();
		const path = `Agentes de IA/Studio/agentes/${name}.md`;
		const file = await app.vault.create(path, makeRaw());
		const recorder = createChangelogRecorder({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			getSettings: external,
		});
		await recorder.handleSettled(file); // seeds silently
		return { app, storage, file, recorder, path };
	}

	it('creates the external changelog with the stamp inside the block; the agent note stays byte-identical, updated untouched', async () => {
		const { app, file, recorder } = await seededAgent();
		await app.vault.process(file, () => makeRaw('Novo prompt.'));
		const noteBefore = await app.vault.read(file);

		await recorder.handleSettled(file);

		expect(await app.vault.read(file)).toBe(noteBefore);
		expect(noteBefore).toContain('updated: 2026-07-26');
		const log = app.vault.getAbstractFileByPath(`${FOLDER}/agente-changelog.md`) as TFile;
		expect(log).not.toBeNull();
		const content = await app.vault.read(log);
		expect(carimbos(content)).toEqual([`- ${FAKE_DATETIME} — System Prompt`]);
		expect(content).toContain('alvo: "[[Agentes de IA/Studio/agentes/agente|agente]]"');
	});

	it('a second change stacks on top; an unchanged settle writes nothing (layer 2 still converges)', async () => {
		const { app, file, recorder } = await seededAgent();
		await app.vault.process(file, () => makeRaw('v1'));
		await recorder.handleSettled(file);
		await app.vault.process(file, () => makeRaw('v2'));
		await recorder.handleSettled(file);

		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(before);

		const log = app.vault.getAbstractFileByPath(`${FOLDER}/agente-changelog.md`) as TFile;
		expect(carimbos(await app.vault.read(log))).toHaveLength(2);
	});

	it('appends the block to a pre-existing hand-written changelog that lacks it', async () => {
		const { app, file, recorder } = await seededAgent();
		await app.vault.create(`${FOLDER}/agente-changelog.md`, '---\ntype: changelog\n---\n\n## Histórico\n');
		await app.vault.process(file, () => makeRaw('v1'));
		await recorder.handleSettled(file);
		const log = app.vault.getAbstractFileByPath(`${FOLDER}/agente-changelog.md`) as TFile;
		const content = await app.vault.read(log);
		expect(content.startsWith('---\ntype: changelog\n---\n\n## Histórico')).toBe(true);
		expect(carimbos(content)).toHaveLength(1);
	});

	it('malformed stamp block → one Notice, error propagates, snapshot not advanced (retried after repair)', async () => {
		const { app, file, recorder } = await seededAgent();
		const target = `${FOLDER}/agente-changelog.md`;
		await app.vault.create(target, `${CARIMBOS_OPEN}\n${CARIMBOS_CLOSE}\n${CARIMBOS_OPEN}\n${CARIMBOS_CLOSE}\n`);
		await app.vault.process(file, () => makeRaw('v1'));

		await expect(recorder.handleSettled(file)).rejects.toThrow(/duplicate/);
		await expect(recorder.handleSettled(file)).rejects.toThrow(/duplicate/);
		expect(Notice.instances.filter((n) => n.message.includes('changelog not recorded'))).toHaveLength(1);

		const log = app.vault.getAbstractFileByPath(target) as TFile;
		await app.vault.process(log, () => SKELETON);
		await recorder.handleSettled(file);
		expect(carimbos(await app.vault.read(log))).toHaveLength(1);
	});

	it('changelog on disk but not indexed → one Notice, no write, no throw, retried later', async () => {
		const { app, file, recorder } = await seededAgent();
		const target = `${FOLDER}/agente-changelog.md`;
		await app.vault.create(target, SKELETON);
		app.vault.hideFromIndex(target);
		await app.vault.process(file, () => makeRaw('v1'));

		await recorder.handleSettled(file);
		expect(Notice.instances.some((n) => n.message.includes('not indexed yet'))).toBe(true);
		expect(await app.vault.read(file)).toBe(makeRaw('v1'));
	});

	it('empty folder setting → one Notice, nothing written anywhere', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create('Agentes de IA/Studio/agentes/x.md', makeRaw());
		const recorder = createChangelogRecorder({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			getSettings: () => ({ changelogTarget: 'external', changelogFolder: '  ' }),
		});
		await recorder.handleSettled(file);
		await app.vault.process(file, () => makeRaw('v1'));
		const before = app.vault.processCallCount;
		await recorder.handleSettled(file);
		await recorder.handleSettled(file);
		expect(app.vault.processCallCount).toBe(before);
		expect(Notice.instances.filter((n) => n.message.includes('"Changelog folder" is empty'))).toHaveLength(1);
	});

	it('the setting is read on every settle: switching back to "note" writes in the note again', async () => {
		const { app, storage } = makeApp();
		const file = await app.vault.create('Agentes de IA/Studio/agentes/y.md', makeRaw());
		let target: 'note' | 'external' = 'external';
		const recorder = createChangelogRecorder({
			app: app as unknown as ObsidianApp,
			vaultStorage: storage,
			getSettings: () => ({ changelogTarget: target, changelogFolder: FOLDER }),
		});
		await recorder.handleSettled(file);
		target = 'note';
		await app.vault.process(file, () => makeRaw('v1'));
		await recorder.handleSettled(file);
		expect(await app.vault.read(file)).toContain(`- ${FAKE_DATETIME} — System Prompt`);
		expect(app.vault.getAbstractFileByPath(`${FOLDER}/y-changelog.md`)).toBeNull();
	});

	it('renamePath warns when the old changelog exists and the new one does not; never renames it', async () => {
		const { app, file, recorder } = await seededAgent('antigo');
		await app.vault.create(`${FOLDER}/antigo-changelog.md`, SKELETON);
		await app.vault.rename(file, 'Agentes de IA/Studio/agentes/novo.md');
		recorder.renamePath('Agentes de IA/Studio/agentes/antigo.md', file);
		expect(Notice.instances.some((n) => n.message.includes('rename its changelog too'))).toBe(true);
		expect(app.vault.getAbstractFileByPath(`${FOLDER}/antigo-changelog.md`)).not.toBeNull();
		expect(app.vault.getAbstractFileByPath(`${FOLDER}/novo-changelog.md`)).toBeNull();
	});
});
