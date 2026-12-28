import fs from 'fs';
import os from 'os';
import path from 'path';
import { generateAgentBody, parseAgentSections, replaceSectionContent } from '../src/agents/agentAnchors';
import PromptAgentStudioPlugin from '../src/main';
import { exportPromptAsFile, exportPromptAsSkill } from '../src/commands/exportPrompt';
import { collapseDiff, lineDiff } from '../src/diff/lineDiff';
import { loadLibrary } from '../src/library/library';
import { checkNote } from '../src/quality/checkNote';
import type { PluginSettings } from '../src/settings/settingsSchema';
import { VaultStorage } from '../src/storage/vaultStorage';
import { importItems, scanForImport } from '../src/targets/importItems';
import { findBlock, writeBlock } from '../src/targets/instructionBlock';
import { syncInstructions } from './helpers/sync';
import { syncNoteToTarget } from './helpers/sync';
import type { SyncTargetDeps } from './helpers/sync';
import { moveNoteState } from '../src/targets/targetState';
import type { NoteSource } from '../src/targets/types';
import { App, Notice, Setting } from './__mocks__/obsidian';
import type { ElementStub } from './__mocks__/obsidian';
import { FileHistory } from '../src/sync/fileHistory';
import { memoryStore } from './helpers/sync';
import { SyncPreviewModal } from '../src/sync/SyncPreviewModal';
import { addNote, asApp, makeSettings, useMoment } from './helpers/vault';

/** Skills, instructions, import, panel data, quality and export (2.0), against real files in a temporary folder. */

let dir: string;
let app: App;
let settings: PluginSettings;
let asked: string[];

beforeAll(useMoment);
beforeEach(() => {
	dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pas-hub-')));
	app = new App();
	asked = [];
	settings = makeSettings({ targetFolders: { 'claude-skills': dir } });
	Notice.instances = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const SKILL = {
	type: 'skill',
	descricao: 'Resume contratos longos. Use quando receber um contrato em PDF.',
	destinos: ['claude-skills'],
};
const deps = (file: SyncTargetDeps['file'], answers = { overwrite: true, remove: true, secret: true }) => ({
	app: asApp(app),
	file,
	settings,
	saveSettings: () => Promise.resolve(),
	confirmOverwrite: (_p: string, change: { current: string; next: string }) => {
		asked.push(`overwrite ${change.current.length > 0}`);
		return Promise.resolve(answers.overwrite);
	},
	confirmRemoveOld: () => {
		asked.push('remove');
		return Promise.resolve(answers.remove);
	},
	confirmSecret: () => {
		asked.push('secret');
		return Promise.resolve(answers.secret);
	},
});
const syncSkill = (file: SyncTargetDeps['file'], answers?: Parameters<typeof deps>[1]) =>
	syncNoteToTarget({ ...deps(file, answers), targetId: 'claude-skills' });
const read = (...parts: string[]) => fs.readFileSync(path.join(dir, ...parts), 'utf8');
const write = (relative: string, text: string) => {
	fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
	fs.writeFileSync(path.join(dir, relative), text);
};
const rename = (file: SyncTargetDeps['file'], name: string) => {
	const oldPath = file.path;
	const newPath = `Agentes de IA/Studio/${name}.md`;
	const moved = { ...file, path: newPath, basename: name };
	moveNoteState(settings, oldPath, newPath);
	return moved;
};

describe('skills', () => {
	it('creates the skill folder and never touches other files in it', async () => {
		write('resumo/scripts/run.py', 'print(1)');
		const file = await addNote(app, 'resumo', SKILL, 'Leia tudo.\n');
		expect((await syncSkill(file)).ok).toBe(true);
		expect(read('resumo', 'SKILL.md')).toContain('name: resumo');
		expect(read('resumo', 'SKILL.md')).toMatch(/\nLeia tudo\.\n$/);
		expect(read('resumo', 'scripts', 'run.py')).toBe('print(1)');
		expect(asked).toEqual([]);
	});

	it('refuses a skill without description or without text, writing nothing', async () => {
		const noDescription = await addNote(app, 'a', { ...SKILL, descricao: '' }, 'x');
		const empty = await addNote(app, 'b', SKILL, '\n');
		expect(await syncSkill(noDescription)).toMatchObject({ ok: false, reason: 'no-description' });
		expect(await syncSkill(empty)).toMatchObject({ ok: false });
		expect(fs.readdirSync(dir)).toEqual([]);
	});

	it('asks before writing what looks like a key, and "no" writes nothing', async () => {
		const file = await addNote(app, 'k', SKILL, `use sk-${'a1'.repeat(20)}`);
		const result = await syncSkill(file, { overwrite: true, remove: true, secret: false });
		expect(result).toMatchObject({ ok: false, reason: 'cancelled' });
		expect(fs.readdirSync(dir)).toEqual([]);
		expect(JSON.stringify(result)).not.toContain('a1a1a1a1');
	});

	it('shows both versions before overwriting a file edited on disk', async () => {
		const file = await addNote(app, 'c', SKILL, 'one');
		await syncSkill(file);
		fs.appendFileSync(path.join(dir, 'c', 'SKILL.md'), 'edited\n');
		expect(await syncSkill(file, { overwrite: false, remove: true, secret: true })).toMatchObject({ ok: false });
		expect(asked).toEqual(['overwrite true']);
		expect(read('c', 'SKILL.md')).toContain('edited');
	});

	it('renaming removes the old SKILL.md but keeps a folder that has other files', async () => {
		const file = await addNote(app, 'old', SKILL, 'text');
		await syncSkill(file);
		write('old/notes.txt', 'mine');
		const moved = await addNote(app, 'new', SKILL, 'text');
		rename(file, 'new');
		await syncSkill(moved);
		expect(asked).toEqual(['remove']);
		expect(fs.existsSync(path.join(dir, 'new', 'SKILL.md'))).toBe(true);
		expect(fs.readdirSync(path.join(dir, 'old'))).toEqual(['notes.txt']);
	});
});

describe('instruction blocks', () => {
	const outside = '# Mine\r\n\r\nKeep  this \r\n';

	it('changes only its own block and follows the line endings of the file', () => {
		const first = writeBlock(outside, 'regras', 'a\nb');
		expect(first.startsWith('# Mine\r\n\r\nKeep  this')).toBe(true);
		expect(first.replace(/\r\n/g, '')).not.toContain('\n');
		const around = `${first}after\r\n`;
		const second = writeBlock(around, 'regras', 'c');
		expect(second.replace(/<!-- pas[\s\S]*\/pas[^\n]*\n/, '')).toBe(around.replace(/<!-- pas[\s\S]*\/pas[^\n]*\n/, ''));
		expect(findBlock(second, 'regras')).toMatchObject({ content: 'c' });
	});

	it('two notes share one file', () => {
		const both = writeBlock(writeBlock('', 'a', '1'), 'a-b', '2');
		expect(findBlock(both, 'a')).toMatchObject({ content: '1' });
		expect(findBlock(both, 'a-b')).toMatchObject({ content: '2' });
	});

	it.each([
		['<!-- pas:instructions a -->\nx\n', 'unclosed'],
		['<!-- /pas:instructions a -->\n<!-- pas:instructions a -->\n', 'out-of-order'],
		['<!-- pas:instructions a -->\n<!-- pas:instructions a -->\n<!-- /pas:instructions a -->\n', 'duplicate'],
	])('refuses a damaged block', (text, problem) => {
		expect(findBlock(text, 'a')).toEqual({ ok: false, problem });
		expect(() => writeBlock(text, 'a', 'y')).toThrow();
	});

	it('syncs, detects an edit inside the block, and ignores edits outside it', async () => {
		const target = path.join(dir, 'AGENTS.md');
		fs.writeFileSync(target, 'Intro\n');
		const file = await addNote(app, 'regras', { type: 'instructions' }, 'Use tabs.\n');
		settings.instructionFiles = { [file.path]: { [target]: '' } };
		expect(await syncInstructions(deps(file))).toEqual([target]);
		fs.writeFileSync(target, `Changed intro\n${read('AGENTS.md')}`);
		expect(await syncInstructions(deps(file))).toEqual([target]);
		expect(asked).toEqual([]);
		fs.writeFileSync(target, read('AGENTS.md').replace('Use tabs.', 'Use spaces.'));
		expect(await syncInstructions(deps(file, { overwrite: false, remove: true, secret: true }))).toEqual([]);
		expect(asked).toEqual(['overwrite true']);
		expect(read('AGENTS.md')).toContain('Use spaces.');
		expect(read('AGENTS.md')).toContain('Changed intro');
	});

	it('renaming the note moves its block instead of adding a second one', async () => {
		const target = path.join(dir, 'AGENTS.md');
		const file = await addNote(app, 'regras', { type: 'instructions' }, 'Use tabs.');
		settings.instructionFiles = { [file.path]: { [target]: '' } };
		await syncInstructions(deps(file));
		fs.appendFileSync(target, 'after\n');
		const renamed = await addNote(app, 'estilo', { type: 'instructions' }, 'Use tabs always.');
		rename(file, 'estilo');
		await syncInstructions(deps(renamed));
		expect(read('AGENTS.md')).toBe(
			'<!-- pas:instructions estilo -->\nUse tabs always.\n<!-- /pas:instructions estilo -->\nafter\n'
		);
		expect(asked).toEqual([]);
	});

	it('leaves a damaged file as it is', async () => {
		const target = path.join(dir, 'CLAUDE.md');
		const broken = '<!-- pas:instructions regras -->\nx\n';
		fs.writeFileSync(target, broken);
		const file = await addNote(app, 'regras', { type: 'instructions' }, 'New');
		settings.instructionFiles = { [file.path]: { [target]: '' } };
		expect(await syncInstructions(deps(file))).toEqual([]);
		expect(read('CLAUDE.md')).toBe(broken);
	});
});

describe('import', () => {
	const importDeps = () => ({
		app: asApp(app),
		vaultStorage: new VaultStorage(asApp(app)),
		settings,
		saveSettings: () => Promise.resolve(),
		folder: 'Agentes de IA/Studio',
	});

	it('an imported skill is in sync right away, and is not offered again', async () => {
		write('pdf/SKILL.md', '---\nname: pdf\ndescription: "Read PDFs"\nmodel: opus\nhooks: [a]\n---\n\nDo it.\n');
		const { candidates } = scanForImport(settings);
		expect(candidates.map((c) => c.baseName)).toEqual(['pdf']);
		expect(candidates[0]?.risks).toHaveLength(1);
		const { created, failed } = await importItems(importDeps(), candidates);
		expect(failed).toEqual([]);
		const [file] = created;
		if (!file) throw new Error('no note');
		app.metadataCache.setFileCache(file.path, { frontmatter: { type: 'skill' } });
		const before = read('pdf', 'SKILL.md');
		expect((await syncSkill(file)).ok).toBe(true);
		expect(read('pdf', 'SKILL.md')).toBe(before);
		expect(asked).toEqual([]);
		expect(scanForImport(settings).candidates).toEqual([]);
	});

	it('an imported agent keeps the note structure', async () => {
		settings = makeSettings({ claudeCodeSyncFolder: dir });
		write('rev.md', '---\r\nname: rev\r\ndescription: d\r\ntools: Read, Grep\r\n---\r\n\r\nReview.\r\n');
		const { created } = await importItems(importDeps(), scanForImport(settings).candidates);
		const raw = await app.vault.read(created[0] as never);
		const parsed = parseAgentSections(raw.replace(/^---\n[\s\S]*?\n---\n/, ''));
		expect(parsed.ok && parsed.sections.find((s) => s.id === 'system-prompt')?.content).toContain('Review.');
		expect(raw).toContain('cc_tools: Read, Grep');
	});

	it('flags what can run commands or skip permissions', () => {
		settings = makeSettings({ claudeCodeSyncFolder: dir, targetFolders: { 'claude-skills': path.join(dir, 's') } });
		write('safe.md', '---\nname: a\ndescription: d\n---\nWow!`no` really\n');
		write('mode.md', '---\nname: a\ndescription: d\npermissionMode: bypassPermissions\n---\nx\n');
		write('s/cmd/SKILL.md', '---\nname: cmd\ndescription: d\nallowed-tools: Bash Read\n---\nNow: !`rm x`\n');
		write('s/ok/SKILL.md', '---\nname: ok\ndescription: d\nallowed-tools: Bash(git status:*)\n---\nx\n');
		const risks = Object.fromEntries(scanForImport(settings).candidates.map((c) => [c.baseName, c.risks.length]));
		expect(risks).toEqual({ safe: 0, mode: 1, cmd: 2, ok: 0 });
	});

	it('reports unreadable files and never replaces a note', async () => {
		write('bad/SKILL.md', '---\nname: [\n---\nx\n');
		write('pdf/SKILL.md', '---\nname: pdf\ndescription: d\n---\nx\n');
		await addNote(app, 'pdf', SKILL, 'mine');
		const scan = scanForImport(settings);
		expect(scan.skipped).toHaveLength(1);
		const { created, failed } = await importItems(importDeps(), scan.candidates);
		expect([created.length, failed.length]).toEqual([0, 1]);
	});
});

describe('library', () => {
	it('gives each destination its state, and one broken note does not hide the others', async () => {
		const file = await addNote(app, 'one', SKILL, 'text');
		await addNote(app, 'broken', { type: 'agent', platform: 'claude-code' }, 'no sections');
		await addNote(app, 'p', { type: 'prompt' }, 'hi');
		await addNote(app, 'other', { type: 'memory' }, 'hi');
		const stateOf = async () =>
			(await loadLibrary(asApp(app), settings)).find((i) => i.file.basename === 'one')?.destinations[0]?.state;
		expect(await stateOf()).toBe('missing');
		await syncSkill(file);
		expect(await stateOf()).toBe('synced');
		await app.vault.process(file, (raw) => raw.replace('text', 'text 2'));
		expect(await stateOf()).toBe('vault-changed');
		fs.appendFileSync(path.join(dir, 'one', 'SKILL.md'), 'z');
		expect(await stateOf()).toBe('disk-changed');
		settings.targetFolders = {};
		expect(await stateOf()).toBe('blocked');
		const items = await loadLibrary(asApp(app), settings);
		expect(items.map((i) => i.file.basename)).toEqual(['broken', 'one', 'p']);
		expect(items[0]?.issues[0]?.level).toBe('error');
	});
});

describe('quality', () => {
	const skill = (over: Partial<NoteSource> = {}): NoteSource => ({
		kind: 'skill',
		baseName: 'resumo',
		description: SKILL.descricao,
		instructions: 'x',
		frontmatter: { destinos: ['claude-skills'] },
		...over,
	});
	const messages = (source: NoteSource) => checkNote(source).map((issue) => issue.message).join('\n');

	it('a good note has no issues', () => expect(checkNote(skill())).toEqual([]));
	it.each([
		['no description', { description: '' }, 'empty'],
		['a vague description', { description: 'Ajuda' }, 'very short'],
		['a long description', { description: 'a'.repeat(1025) }, '1024'],
		['a long skill', { instructions: 'x\n'.repeat(501) }, '500'],
		['a name that will change', { baseName: 'Resumo Bom' }, 'resumo-bom'],
		['a key', { instructions: `AKIA${'A'.repeat(16)}` }, 'access key'],
		['no destination', { frontmatter: {} }, 'No destination'],
		['a wrong type', { frontmatter: { destinos: ['claude-skills'], cc_user_invocable: 'x' } }, 'not of type boolean'],
		['an unknown value', { frontmatter: { destinos: ['claude-skills'], cc_effort: 'huge' } }, 'huge'],
	])('reports %s', (_name, over, expected) => expect(messages(skill(over))).toContain(expected));
	it('reports instructions above the limit of Copilot', () => {
		const agent = skill({ kind: 'agent', instructions: 'x'.repeat(30_001), frontmatter: { destinos: ['copilot'] } });
		expect(messages(agent)).toContain('30000');
	});
});

describe('export', () => {
	const PROMPT = { type: 'prompt', llm_model: 'secret-model', tags: ['t'] };
	const exportDeps = (file: SyncTargetDeps['file']) => ({
		app: asApp(app),
		vaultStorage: new VaultStorage(asApp(app)),
		file,
	});

	it('exports only the prompt text, and a second export does not replace the first', async () => {
		const file = await addNote(app, 'p', PROMPT, 'Hello {{name}}\n\n<!-- pas:response -->\n## Response\n\nold answer\n');
		const first = await exportPromptAsFile(exportDeps(file), 'Out');
		const second = await exportPromptAsFile(exportDeps(file), 'Out');
		expect(await app.vault.read(first)).toBe('Hello {{name}}\n');
		expect([first.path, second.path]).toEqual(['Out/p.md', 'Out/p-2.md']);
	});

	it('exports as a skill that asks for the variables', async () => {
		const file = await addNote(app, 'p', PROMPT, 'Hello {{name}}\n');
		const skill = await exportPromptAsSkill(exportDeps(file), 'Agentes de IA/Studio', 'What and when');
		const raw = await app.vault.read(skill);
		expect(skill.path).toBe('Agentes de IA/Studio/p-skill.md');
		expect(raw).toContain('type: skill');
		expect(raw).toContain('descricao: What and when');
		expect(raw).toMatch(/Before starting.*: name\./);
		expect(raw).not.toContain('secret-model');
	});
});

describe('diff', () => {
	it('rebuilds both sides', () => {
		const before = 'a\nb\nc\nd';
		const after = 'a\nx\nc\nd\ne';
		const rows = lineDiff(before, after);
		const side = (skip: string) => rows.filter((r) => r.kind !== skip).map((r) => r.text).join('\n');
		expect([side('added'), side('removed')]).toEqual([before, after]);
	});
	it('hides long unchanged stretches', () => {
		const lines = Array.from({ length: 50 }, (_, n) => String(n));
		const rows = collapseDiff(lineDiff(lines.join('\n'), [...lines, 'new'].join('\n')));
		expect(rows).toHaveLength(5);
		expect(rows[0]).toEqual({ kind: 'gap', count: 47 });
	});
});

describe('commands', () => {
	it('sync writes one agent to every destination, and each one is up to date afterwards', async () => {
		const plugin = new PromptAgentStudioPlugin(asApp(app), {} as never);
		const commands = new Map<string, () => void>();
		jest.spyOn(plugin, 'addCommand').mockImplementation((command) => {
			commands.set(command.id, () => void command.callback?.());
			return command;
		});
		await plugin.onload();
		// Jest has no IndexedDB.
		Object.assign(plugin, { fileHistory: new FileHistory(memoryStore()) });
		plugin.settings = makeSettings({
			claudeCodeSyncFolder: path.join(dir, 'claude'),
			targetFolders: { codex: path.join(dir, 'codex') },
		});
		fs.mkdirSync(path.join(dir, 'claude'));
		fs.mkdirSync(path.join(dir, 'codex'));
		const body = replaceSectionContent(generateAgentBody(), 'system-prompt', '## System Prompt\n\nReview.');
		const file = await addNote(app, 'rev', { type: 'agent', descricao: 'd', destinos: ['claude-code', 'codex'] }, body);
		app.workspace.activeFile = file;
		jest.spyOn(SyncPreviewModal.prototype, 'open').mockImplementation(function (this: SyncPreviewModal) {
			this.onOpen();
			const rows = (this.contentEl as unknown as ElementStub).children.filter((child) => child instanceof Setting);
			rows.at(-1)?.components.at(-1)?.onClickHandler?.();
		});
		commands.get('sync-claude-code-agent')?.();
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(read('claude', 'rev.md')).toContain('Review.');
		expect(read('codex', 'rev.toml')).toContain('Review.');
		const items = await loadLibrary(asApp(app), plugin.settings);
		expect(items[0]?.destinations.map((d) => d.state)).toEqual(['synced', 'synced']);
	});
});
