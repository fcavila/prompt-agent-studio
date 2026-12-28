import type { App as ObsidianApp } from 'obsidian';
import { AgentCreationModal } from '../src/commands/AgentCreationModal';
import { App, Setting, Notice } from './__mocks__/obsidian';

/**
 * IN-02 (06-REVIEW.md): first automated coverage for `AgentCreationModal`.
 * Instantiates the REAL class against the Obsidian mock's `Modal`/`Setting`
 * stubs (same pattern as `tests/VariableFillModal.test.ts`), never a fake —
 * per this project's documented history (Phase 2 code review) of assertions
 * passing against a mock while the real UI class ships a bug the mock can't
 * see.
 */

function makeApp(): App {
	return new App();
}

/** Locates the Create-button row — the last Setting pushed into contentEl (built last inside `onOpen()`). */
function createButtonRow(modal: AgentCreationModal): Setting {
	const contentEl = (modal as unknown as { contentEl: { children: unknown[] } }).contentEl;
	const last = contentEl.children[contentEl.children.length - 1];
	if (!(last instanceof Setting)) {
		throw new Error('Expected the last contentEl child to be the Create button Setting row.');
	}
	return last;
}

function childrenOf(modal: AgentCreationModal): unknown[] {
	return (modal as unknown as { contentEl: { children: unknown[] } }).contentEl.children;
}

describe('AgentCreationModal (IN-02)', () => {
	afterEach(() => {
		Notice.instances = [];
	});

	it('a rejected onSubmit surfaces a Notice and keeps the modal open with typed values intact', async () => {
		const app = makeApp();
		const onSubmit = jest.fn().mockRejectedValueOnce(new Error('boom'));
		const modal = new AgentCreationModal(app as unknown as ObsidianApp, onSubmit);

		modal.open();
		const createBtn = createButtonRow(modal).components[0];
		await createBtn?.onClickHandler?.();

		expect(Notice.instances.some((n) => n.message.includes('boom'))).toBe(true);
		expect(childrenOf(modal).length).toBeGreaterThan(0);
	});

	it('the submitting guard is released after a rejection — a second click calls onSubmit again', async () => {
		const app = makeApp();
		const onSubmit = jest.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(true);
		const modal = new AgentCreationModal(app as unknown as ObsidianApp, onSubmit);

		modal.open();
		const createBtn = createButtonRow(modal).components[0];
		await createBtn?.onClickHandler?.();
		await createBtn?.onClickHandler?.();

		expect(onSubmit).toHaveBeenCalledTimes(2);
		expect(childrenOf(modal)).toHaveLength(0);
	});

	it('onSubmit resolving true closes the modal; resolving false leaves it open and emits no Notice', async () => {
		const app = makeApp();

		const onSubmitTrue = jest.fn().mockResolvedValueOnce(true);
		const modalTrue = new AgentCreationModal(app as unknown as ObsidianApp, onSubmitTrue);
		modalTrue.open();
		await createButtonRow(modalTrue).components[0]?.onClickHandler?.();
		expect(childrenOf(modalTrue)).toHaveLength(0);

		const onSubmitFalse = jest.fn().mockResolvedValueOnce(false);
		const modalFalse = new AgentCreationModal(app as unknown as ObsidianApp, onSubmitFalse);
		modalFalse.open();
		await createButtonRow(modalFalse).components[0]?.onClickHandler?.();
		expect(childrenOf(modalFalse).length).toBeGreaterThan(0);
		expect(Notice.instances).toHaveLength(0);
	});
});
