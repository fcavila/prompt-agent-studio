/** Problems found while using 2.2 in the real app. */

import path from 'path';
import { generateAgentBody, replaceSectionContent } from '../src/agents/agentAnchors';
import { ImportModal } from '../src/commands/ImportModal';
import { starterItems } from '../src/library/starter';
import { setNoteFormat } from '../src/storage/paths';
import { FolderBusyError, moveRootFolder } from '../src/storage/moveRoot';
import { VaultStorage } from '../src/storage/vaultStorage';
import { isVisibleIn } from '../src/sync/claudeCodeSync';
import type { ImportCandidate } from '../src/targets/importItems';
import { toNoteSource } from '../src/targets/noteSource';
import { readInstructionText } from '../src/versions/instructionText';
import { App, ElementStub } from './__mocks__/obsidian';
import { asApp, useMoment } from './helpers/vault';

beforeAll(useMoment);

describe('the heading of the System Prompt', () => {
	it.each([
		['as created', '## System Prompt\n\nYou review.\n'],
		['with blank lines above it', '\n\n## System Prompt\n\nYou review.\n'],
		['translated by the user', '## Prompt do sistema\n\nYou review.\n'],
		['deleted', 'You review.\n'],
		['deleted, with a blank line left', '\nYou review.\n'],
	])('never reaches the tool or the model: %s', (_, section) => {
		const body = replaceSectionContent(generateAgentBody(), 'system-prompt', section);
		expect(readInstructionText('agent', body)).toBe('You review.');
		expect(toNoteSource('agent', 'a', {}, body)).toMatchObject({ ok: true, source: { instructions: 'You review.' } });
	});

	it('is not confused with a heading of the text', () => {
		const section = '\n## System Prompt\n\n## Role\n\nYou review.\n';
		const body = replaceSectionContent(generateAgentBody(), 'system-prompt', section);
		expect(readInstructionText('agent', body)).toBe('## Role\n\nYou review.');
	});
});

describe('moving the folder while another program uses it', () => {
	const busy = new Error("EPERM: operation not permitted, rename 'a' -> 'b'");

	async function prepare(failures: number, error = busy) {
		const app = new App();
		await app.vault.createFolder('Old');
		await app.vault.create('Old/n.md', 'x');
		const rename = app.fileManager.renameFile.bind(app.fileManager);
		let calls = 0;
		app.fileManager.renameFile = async (...args: Parameters<typeof rename>) => {
			if (calls++ < failures) throw error;
			return rename(...args);
		};
		window.setTimeout = ((run: () => void) => run()) as unknown as typeof window.setTimeout;
		const move = moveRootFolder(asApp(app), new VaultStorage(asApp(app)), 'Old', 'New');
		return { app, move, calls: () => calls };
	}

	it('tries again until the folder is free', async () => {
		const { app, move } = await prepare(2);
		await move;
		expect(app.vault.getAbstractFileByPath('New/n.md')).not.toBeNull();
	});

	it('gives up saying that nothing changed', async () => {
		const { app, move } = await prepare(99);
		const error: unknown = await move.catch((thrown: unknown) => thrown);
		expect(error).toBeInstanceOf(FolderBusyError);
		expect((error as Error).message).toContain('Nothing was changed');
		expect(app.vault.getAbstractFileByPath('Old/n.md')).not.toBeNull();
	});

	it('does not insist on any other error', async () => {
		const { move, calls } = await prepare(99, new Error('disk full'));
		await expect(move).rejects.toThrow('disk full');
		expect(calls()).toBe(1);
	});
});

it('knows when a destination folder shows up in the vault', () => {
	const vault = path.resolve('/v/vault');
	expect(isVisibleIn(vault, vault)).toBe(true);
	expect(isVisibleIn(vault, path.join(vault, 'agents'))).toBe(true);
	expect(isVisibleIn(vault, path.join(vault, '.claude', 'agents'))).toBe(false);
	expect(isVisibleIn(vault, path.resolve('/v/vault-2'))).toBe(false);
	expect(isVisibleIn(vault, path.resolve('/v'))).toBe(false);
});

it('the import shows each warning on a line of its own', () => {
	const candidate = {
		targetId: 'claude-skills', path: '/s/x/SKILL.md', baseName: 'x', hash: '', content: '',
		parsed: { unmanaged: [] }, risks: ['risk one', 'risk two'], hosts: ['example.com'],
	} as unknown as ImportCandidate;
	const modal = new ImportModal(asApp(new App()), { candidates: [candidate], skipped: [] }, () => {});
	modal.onOpen();
	const lines = (el: ElementStub): string[] =>
		el.children.flatMap((child) => (child instanceof ElementStub ? [child.text, ...lines(child)] : []));
	expect(lines(modal.contentEl as unknown as ElementStub)).toEqual(
		expect.arrayContaining(['risk one', 'risk two', 'Points to: example.com'])
	);
});

it.each(['en', 'pt'] as const)('no example has a line of text that Markdown turns into a heading (%s)', (language) => {
	setNoteFormat({ root: 'AI Studio', language });
	for (const { text } of starterItems()) expect(text).not.toMatch(/\S\n(?:-{2,}|=+)(?:\n|$)/);
});
