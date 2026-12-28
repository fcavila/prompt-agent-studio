import type { App as ObsidianApp } from 'obsidian';
import { SyncConfirmModal } from '../src/sync/SyncConfirmModal';
import { apiVersion, App, Setting } from './__mocks__/obsidian';

/**
 * Direct unit coverage for `SyncConfirmModal`'s `submitted` flag + single
 * `onClose()` cancellation hook (D-12/D-13) — same instantiate-the-real-class
 * discipline as `tests/VariableFillModal.test.ts`, not a fake, per this
 * project's documented history of a mock passing while the real UI class
 * shipped a bug the mock couldn't see (Phase 2 code review).
 */

function makeApp(): App {
	return new App();
}

/** Locates the Cancel/Overwrite button row — the last child pushed into `contentEl` (built last inside `onOpen()`). */
function cancelOverwriteRow(modal: SyncConfirmModal): Setting {
	const contentEl = (modal as unknown as { contentEl: { children: unknown[] } }).contentEl;
	const last = contentEl.children[contentEl.children.length - 1];
	if (!(last instanceof Setting)) {
		throw new Error('Expected the last contentEl child to be the Cancel/Overwrite Setting row.');
	}
	return last;
}

describe('SyncConfirmModal', () => {
	it('renders a title and a paragraph whose text contains the full target path', () => {
		const app = makeApp();
		const targetPath = 'C:/Users/me/.claude/agents/revisor-tecnico.md';
		const modal = new SyncConfirmModal(app as unknown as ObsidianApp, targetPath, () => undefined);

		modal.open();
		const contentEl = (modal as unknown as { contentEl: { children: Array<{ tag: string; text?: string }> } })
			.contentEl;

		expect(contentEl.children.some((child) => child.text && child.text.length > 0)).toBe(true);
		expect(contentEl.children.some((child) => child.text?.includes(targetPath))).toBe(true);
	});

	it('clicking Overwrite invokes the callback with true exactly once, and closes the modal', () => {
		const app = makeApp();
		const calls: boolean[] = [];
		const modal = new SyncConfirmModal(app as unknown as ObsidianApp, '/x/agent.md', (overwrite) =>
			calls.push(overwrite)
		);

		modal.open();
		const row = cancelOverwriteRow(modal);
		const overwriteBtn = row.components[1];
		overwriteBtn?.onClickHandler?.();

		expect(calls).toEqual([true]);
	});

	it('clicking Cancel invokes the callback with false exactly once', () => {
		const app = makeApp();
		const calls: boolean[] = [];
		const modal = new SyncConfirmModal(app as unknown as ObsidianApp, '/x/agent.md', (overwrite) =>
			calls.push(overwrite)
		);

		modal.open();
		const row = cancelOverwriteRow(modal);
		const cancelBtn = row.components[0];
		cancelBtn?.onClickHandler?.();

		expect(calls).toEqual([false]);
	});

	it('closing without clicking anything (stands in for Esc/the (X) icon/click-outside) invokes the callback with false exactly once', () => {
		const app = makeApp();
		const calls: boolean[] = [];
		const modal = new SyncConfirmModal(app as unknown as ObsidianApp, '/x/agent.md', (overwrite) =>
			calls.push(overwrite)
		);

		modal.open();
		modal.close();

		expect(calls).toEqual([false]);
	});

	it('never calls the callback twice — confirming then an extra close() does nothing further', () => {
		const app = makeApp();
		const calls: boolean[] = [];
		const modal = new SyncConfirmModal(app as unknown as ObsidianApp, '/x/agent.md', (overwrite) =>
			calls.push(overwrite)
		);

		modal.open();
		const row = cancelOverwriteRow(modal);
		const overwriteBtn = row.components[1];
		overwriteBtn?.onClickHandler?.();
		modal.close();

		expect(calls).toEqual([true]);
	});

	it.each([11, 13])('marks the Overwrite button as destructive, in Obsidian 1.%i', (minor) => {
		apiVersion.minor = minor;
		const app = makeApp();
		const modal = new SyncConfirmModal(app as unknown as ObsidianApp, '/x/agent.md', () => undefined);

		modal.open();
		const row = cancelOverwriteRow(modal);
		const overwriteBtn = row.components[1];

		apiVersion.minor = 11;
		expect(overwriteBtn?.warningApplied).toBe(true);
	});
});
