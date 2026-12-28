import type { App as ObsidianApp } from 'obsidian';
import { VariableFillModal } from '../src/commands/VariableFillModal';
import { App, Setting, Notice } from './__mocks__/obsidian';

/**
 * WR-03 (05-REVIEW.md): direct unit coverage for `VariableFillModal`'s
 * `submitted` flag + single `onClose()` hook — the mechanism its own doc
 * comment (VariableFillModal.ts:6-12) singles out as guaranteeing that every
 * dismissal path (Esc, the (X) icon, click-outside, and the explicit Cancel
 * button) fires exactly one callback (the `obsidian-modal-form` #374 defect
 * class this design avoids). Instantiates the REAL class against the
 * Obsidian mock's `Modal`/`Setting` stubs (added for this fix) — not a fake
 * — since this project has a documented history (Phase 2 code review) of
 * assertions passing against a mock while the real UI class ships a bug the
 * mock can't see.
 *
 * The mock's `Modal` stub funnels Esc/the (X) icon/click-outside/`.close()`
 * all through the same bare `close()` call (it doesn't model three separate
 * DOM dismissal surfaces) — which is exactly the point: `VariableFillModal`
 * itself doesn't distinguish between them either, all four paths reach
 * `onClose()` uniformly. The second test below stands in for all three of
 * the non-Cancel-button dismissal paths at once.
 */

function makeApp(): App {
	return new App();
}

/** Locates the Cancel/Confirm button row — the last child pushed into `contentEl` (built last inside `onOpen()`). */
function confirmCancelRow(modal: VariableFillModal): Setting {
	const contentEl = (modal as unknown as { contentEl: { children: unknown[] } }).contentEl;
	const last = contentEl.children[contentEl.children.length - 1];
	if (!(last instanceof Setting)) {
		throw new Error('Expected the last contentEl child to be the Cancel/Confirm Setting row.');
	}
	return last;
}

describe('VariableFillModal', () => {
	afterEach(() => {
		Notice.instances = [];
	});

	it('Confirm invokes onSubmit with the filled Map exactly once, and never also fires the cancel branch', () => {
		const app = makeApp();
		const calls: Array<Map<string, string> | undefined> = [];
		const modal = new VariableFillModal(app as unknown as ObsidianApp, ['a'], '{{a}}', 'Copy', (values) =>
			calls.push(values)
		);

		modal.open();
		const row = confirmCancelRow(modal);
		const confirmBtn = row.components[1];
		confirmBtn?.onClickHandler?.();

		expect(calls).toHaveLength(1);
		expect(calls[0]).toBeInstanceOf(Map);
		expect(Notice.instances.some((n) => n.message.includes('cancelled'))).toBe(false);
	});

	it('closing without clicking Confirm (stands in for Esc/the (X) icon/click-outside) invokes onSubmit(undefined) exactly once', () => {
		const app = makeApp();
		const calls: Array<Map<string, string> | undefined> = [];
		const modal = new VariableFillModal(app as unknown as ObsidianApp, ['a'], '{{a}}', 'Copy', (values) =>
			calls.push(values)
		);

		modal.open();
		modal.close();

		expect(calls).toEqual([undefined]);
		expect(Notice.instances.filter((n) => n.message.includes('cancelled'))).toHaveLength(1);
	});

	it('clicking Cancel invokes onSubmit(undefined) exactly once', () => {
		const app = makeApp();
		const calls: Array<Map<string, string> | undefined> = [];
		const modal = new VariableFillModal(app as unknown as ObsidianApp, ['a'], '{{a}}', 'Copy', (values) =>
			calls.push(values)
		);

		modal.open();
		const row = confirmCancelRow(modal);
		const cancelBtn = row.components[0];
		cancelBtn?.onClickHandler?.();

		expect(calls).toEqual([undefined]);
		expect(Notice.instances.filter((n) => n.message.includes('cancelled'))).toHaveLength(1);
	});
});
