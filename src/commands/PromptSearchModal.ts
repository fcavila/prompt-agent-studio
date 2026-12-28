/**
 * Prompt search "quick switcher" (D-01/D-02/D-03/D-07/D-08/D-09/D-10/D-11) —
 * extends `SuggestModal<T>` directly, NOT `FuzzySuggestModal` (04-RESEARCH.md
 * Pattern 1): `FuzzySuggestModal` bakes in Obsidian's own single-field fuzzy
 * matcher, which conflicts with D-07 (multi-field weighted search) and D-08
 * (Fuse.js as the single ranking engine). All matching/ordering logic lives
 * in the injected `PromptIndex` (`../search/promptIndex`), so this class is
 * intentionally thin — keyboard navigation and live filter-as-you-type come
 * "for free" from `SuggestModal`, and `onChoose`/`actions` are
 * injected (rather than this class calling `app.workspace`/`runPrompt()`
 * itself) so every action stays swappable/testable, mirroring how
 * `ProviderModelModal` resolves its choice via an injected `onSubmit`
 * callback instead of acting on the vault directly.
 *
 * Plan 04-04 adds the three-action row (Open/Run/Copy, D-03), the D-10
 * zero-result state, and the D-09 debounce on top of Plan 04-01's
 * Open-only tracer.
 */

import { SuggestModal, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import type { PromptIndex } from '../search/promptIndex';
import type { PromptMatch } from '../search/types';

/** D-09: live update with a short debounce — 200ms sits in the middle of the 150-250ms range left to Claude's Discretion. */
const DEBOUNCE_MS = 200;

export class PromptSearchModal extends SuggestModal<PromptMatch> {
	private debounceTimer?: ReturnType<typeof setTimeout>;

	constructor(
		app: App,
		private index: PromptIndex,
		private onChoose: (path: string) => void,
		/** Without this one the modal only picks a prompt. */
		private actions?: { run: (path: string) => void; copy: (path: string) => void }
	) {
		super(app);
		// UI-SPEC (Surface Fix): scopes every `.suggestion-item`-touching rule in
		// styles.css to this modal only, so the layout never leaks into the
		// command palette, the native quick switcher, or other plugins' modals.
		this.modalEl.addClass('prompt-search-modal');
		this.setPlaceholder(t(actions ? 'search.placeholder' : 'selection.pick'));
		if (!actions) return;
		this.setInstructions([
			{ command: '↵', purpose: t('search.toOpen') },
			{ command: '▶', purpose: t('search.toRun') },
			{ command: '⧉', purpose: t('search.toCopy') },
		]);
	}

	/**
	 * D-09: debounced — every keystroke clears the previous pending timer
	 * (so only the most recent query ever resolves) rather than searching on
	 * every keystroke. The timer is cleared again in `onClose()` so a
	 * still-pending search never fires after the modal is gone.
	 */
	getSuggestions(query: string): Promise<PromptMatch[]> {
		if (this.debounceTimer !== undefined) {
			clearTimeout(this.debounceTimer);
		}
		return new Promise((resolve) => {
			this.debounceTimer = setTimeout(() => {
				this.debounceTimer = undefined;
				resolve(this.index.search(query));
			}, DEBOUNCE_MS);
		});
	}

	/**
	 * V5 (RESEARCH.md Security Domain): every text node here goes through
	 * `createDiv`/`setText`'s `text` option — never a string assigned as
	 * HTML — since note content (including previously saved LLM response
	 * text, D-07) can be adversarial and must never be interpreted as markup.
	 */
	renderSuggestion(match: PromptMatch, el: HTMLElement): void {
		const row = el.createDiv({ cls: 'prompt-search-row' });
		row.createDiv({ cls: 'prompt-search-title', text: match.title });
		const metaParts = [match.category, ...match.tags].filter((part): part is string => Boolean(part));
		if (metaParts.length > 0) {
			row.createDiv({ cls: 'prompt-search-meta', text: metaParts.join(' · ') });
		}
		const { actions } = this;
		if (!actions) return;
		const buttons = row.createDiv({ cls: 'prompt-search-actions' });
		this.addAction(buttons, 'play', t('search.runAria'), () => actions.run(match.path));
		this.addAction(buttons, 'copy', t('search.copyAria'), () => actions.copy(match.path));
	}

	/**
	 * A single Run/Copy action icon (D-03), rendered as a real `<button>` so
	 * it is natively keyboard-focusable and fires on Enter/Space with no
	 * hand-rolled `keydown` handler. `aria-label` supplies the accessible
	 * name since icon-only buttons can't rely on the glyph alone.
	 * `stopPropagation()` is what keeps a click here from also bubbling into
	 * the row's own click handler and firing `onChooseSuggestion` (Open) a
	 * second time.
	 */
	private addAction(container: HTMLElement, icon: string, ariaLabel: string, handler: () => void): void {
		const btn = container.createEl('button', { cls: 'prompt-search-action' });
		btn.setAttribute('type', 'button');
		btn.setAttribute('aria-label', ariaLabel);
		setIcon(btn, icon);
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.close();
			handler();
		});
	}

	/**
	 * D-10: a search with no matches shows an explicit message plus a
	 * "clear filters" action — never a bare "no results" string. Overrides
	 * the native `SuggestModal.onNoSuggestion()` hook (rather than relying
	 * on the plain-text `emptyStateText` property) so the affordance can
	 * actually clear the query and re-trigger a search.
	 */
	onNoSuggestion(): void {
		this.resultContainerEl.empty();
		const container = this.resultContainerEl.createDiv({ cls: 'prompt-search-empty' });

		// Plan 04-07 (UI-SPEC E4/empty): an empty query is exactly the condition
		// that makes PromptIndex.search() return every indexed doc (D-11). So
		// reaching here with an empty query can only mean the index itself is
		// empty — never "the filter didn't match" — hence no `Clear filters`
		// affordance for this branch, since there is no filter to clear.
		if (this.inputEl.value.trim().length === 0) {
			container.createDiv({ text: t('search.none') });
			return;
		}

		container.createDiv({ text: t('search.noMatch') });
		const clearBtn = container.createEl('button', { cls: 'prompt-search-clear', text: t('search.clear') });
		clearBtn.addEventListener('click', () => {
			this.inputEl.value = '';
			this.inputEl.dispatchEvent(new Event('input'));
		});
	}

	/** Enter/click on the row (outside the action icons) = Open — the least destructive default action (D-03). */
	onChooseSuggestion(match: PromptMatch): void {
		this.onChoose(match.path);
	}

	/** Debounce cleanup (D-09) — a still-pending timer from the last keystroke must not fire after the modal has closed. */
	onClose(): void {
		if (this.debounceTimer !== undefined) {
			clearTimeout(this.debounceTimer);
			this.debounceTimer = undefined;
		}
	}
}
