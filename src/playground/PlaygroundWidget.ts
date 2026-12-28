/**
 * Playground widget (Phase 7, D-17) — DOM vanilla (`createEl()` +
 * Obsidian's own `MarkdownRenderChild`/`MarkdownRenderer`), the only file in
 * `src/playground/` with an `obsidian` runtime import beyond types. Built by
 * the `pas-playground` code block processor registered in `main.ts`, and
 * bound to the block's lifecycle via `ctx.addChild()`.
 *
 * Layout (07-UI-SPEC.md Interaction Contract): `.pas-playground` root >
 * `textarea.pas-playground-input` > `.pas-playground-actions` (single
 * "Run"/"Stop waiting" button) > `.pas-playground-response`. All four states
 * (idle/running/result/error) go through the single `applyState()` method
 * below (Plan 07-04) — the three top-level children are created exactly
 * once, in `render()`, and never reordered or added to again. Every
 * response/error/status text is set via `setText()`, never raw-HTML content
 * assignment (V5, project-wide).
 *
 * Generation-token discard pattern (D-09/D-12, 07-RESEARCH.md Pattern 2): a
 * token incremented on every new Run, on a "Stop waiting" click, AND on
 * `onunload()`; a response that resolves after the token has moved on
 * (widget destroyed, discarded, or a newer Run started) is silently
 * ignored — never rendered, never written anywhere. `onunload()` is a
 * best-effort backstop, not the real mechanism (07-RESEARCH.md Pitfall 3) —
 * the generation check inside `onRunClick()`'s continuation is what
 * actually guarantees the discard, independent of `onunload()` firing.
 *
 * Plan 07-07 (T-07-26, WR-01/WR-05 of 07-REVIEW.md): `onRunClick()`'s whole
 * async body — from the `playgroundRun()` call through the markdown
 * render, inclusive — is wrapped in a `try`/`catch`. Without it, any
 * unhandled rejection along that path (a failing `app.vault.read()`,
 * corrupted YAML, a throwing renderer) left the widget stuck in "Running…"
 * forever with no disclosure. The `catch` applies the SAME discard check
 * the success path already does (destroyed widget / stale generation) and
 * otherwise routes to the error state through `applyState()` — the single
 * point of state transition never gains a second one. This tail (await,
 * discard check, success/error branching) is shared with the CR-01
 * adoption path below via `awaitRunResult()`.
 *
 * CR-01 fix (07-REVIEW.md, this pass): the D-08 write-back in
 * `playgroundRun.ts` can make Obsidian re-render the `pas-playground` block
 * mid-run, tearing down THIS widget and mounting a fresh one in its place
 * before the provider responds. `render()` below checks
 * `getRunningPlaygroundRun()` for an in-flight run keyed by this widget's
 * file — if one exists, the fresh instance adopts it (enters `running`,
 * awaits the SAME promise) instead of starting idle, so the response still
 * reaches a live widget instead of being discarded by the torn-down
 * instance's `destroyed`/stale-generation guard.
 */

import { MarkdownRenderChild, MarkdownRenderer, Notice } from 'obsidian';
import type { App, TFile } from 'obsidian';
import type { VaultStorage } from '../storage/vaultStorage';
import type { PluginSettings } from '../settings/settingsSchema';
import { errorText as describeError, t } from '../i18n';
import type { OpenModelModal } from '../runs/modelChoice';
import { discardRunningPlaygroundRun, getRunningPlaygroundRun, playgroundRun } from './playgroundRun';
import type { PlaygroundRunResult } from './playgroundRun';

export interface PlaygroundWidgetDeps {
	app: App;
	vaultStorage: VaultStorage;
	settings: PluginSettings;
	file: TFile;
	sourcePath: string;
	/** The code block's current raw text — pre-fills the textarea (D-08's read side; the write-back itself is Plan 07-06's scope). */
	source: string;
	openModal: OpenModelModal;
}

/** UI-SPEC "Os quatro estados" — idle/running/result/error, driven entirely through `applyState()`. */
type WidgetState = 'idle' | 'running' | 'result' | 'error';

export class PlaygroundWidget extends MarkdownRenderChild {
	private generation = 0;
	private destroyed = false;
	/** Mirrors the button's current role — the click handler branches on this to tell a Run click from a discard click. */
	private running = false;
	private inputEl!: HTMLTextAreaElement;
	private runButton!: HTMLButtonElement;
	private responseEl!: HTMLElement;

	constructor(
		containerEl: HTMLElement,
		private deps: PlaygroundWidgetDeps
	) {
		super(containerEl);
	}

	onunload(): void {
		// D-12 (best-effort backstop) — the generation-token check inside
		// onRunClick()'s continuation below is the REAL discard mechanism,
		// independent of onunload() firing reliably for every D-12 trigger
		// (07-RESEARCH.md Pitfall 3). This just anticipates it.
		this.destroyed = true;
		this.generation++;
	}

	render(): void {
		this.containerEl.addClass('pas-playground');

		this.inputEl = this.containerEl.createEl('textarea', {
			cls: 'pas-playground-input',
			placeholder: t('play.placeholder'),
			attr: { rows: '4' },
		});
		this.inputEl.value = this.deps.source;

		const actionsEl = this.containerEl.createDiv({ cls: 'pas-playground-actions' });
		this.runButton = actionsEl.createEl('button', { text: t('play.run'), cls: 'mod-cta' });
		this.runButton.addEventListener('click', () => {
			if (this.running) {
				this.onDiscardClick();
			} else {
				void this.onRunClick();
			}
		});

		this.responseEl = this.containerEl.createDiv({ cls: 'pas-playground-response' });

		// CR-01 fix: adopt an in-flight run for this file, if one exists,
		// instead of always starting idle — see the file header comment.
		const inFlightRun = getRunningPlaygroundRun(this.deps.file.path);
		if (inFlightRun) {
			const myGeneration = ++this.generation;
			this.applyState('running');
			void this.awaitRunResult(inFlightRun, myGeneration);
		} else {
			this.applyState('idle');
		}
	}

	private async onRunClick(): Promise<void> {
		// UI-SPEC #10 / D-15's symmetric guard: an empty textarea is refused
		// locally, BEFORE the widget ever enters the "running" state — no
		// need to await the orchestrator for a check the widget already has
		// the answer to.
		if (!this.inputEl.value.trim()) {
			new Notice(`Prompt and Agent Studio: ${t('play.empty')}`);
			return;
		}

		const myGeneration = ++this.generation;
		this.applyState('running');

		const resultPromise = playgroundRun({
			app: this.deps.app,
			vaultStorage: this.deps.vaultStorage,
			settings: this.deps.settings,
			file: this.deps.file,
			input: this.inputEl.value,
			openModal: this.deps.openModal,
		});

		await this.awaitRunResult(resultPromise, myGeneration);
	}

	/**
	 * Shared tail of `onRunClick()` and the CR-01 mid-run adoption in
	 * `render()`: awaits `resultPromise`, then applies the SAME discard check
	 * (destroyed widget / stale generation, D-09/D-12) before touching the
	 * DOM, whether the promise resolves or rejects. `myGeneration` is
	 * whatever the caller's own `++this.generation` produced — a genuine
	 * "Stop waiting" click on THIS widget instance still discards the
	 * eventual result, exactly as it does for a Run started via
	 * `onRunClick()` itself.
	 */
	private async awaitRunResult(resultPromise: Promise<PlaygroundRunResult>, myGeneration: number): Promise<void> {
		try {
			const result = await resultPromise;

			// D-09/D-12: discard a stale response — the note closed, the widget
			// unloaded/discarded, or a newer Run started while this one was in
			// flight. This check is the REAL discard mechanism; it fires whether
			// or not onunload() ever ran (07-RESEARCH.md Pitfall 3).
			if (this.destroyed || myGeneration !== this.generation) {
				return;
			}

			if (result.ok) {
				this.applyState('result');
				// D-07: markdown, via the official renderer — no raw-HTML assignment.
				await MarkdownRenderer.render(this.deps.app, result.text, this.responseEl, this.deps.sourcePath, this);
			} else {
				// D-18/D-19 — message + action text via setText, not raw HTML.
				// playgroundRun() already raised the corresponding Notice for
				// every failure reason; the widget doesn't duplicate it.
				this.applyState('error', result.message);
			}
		} catch (error) {
			// 07-07 (T-07-26): the same discard check the success path uses —
			// an exception arriving after the widget was destroyed, discarded,
			// or superseded by a newer Run is ignored in silence, exactly like
			// a late successful response already is.
			if (this.destroyed || myGeneration !== this.generation) {
				return;
			}
			const message = describeError(error);
			new Notice(`Prompt and Agent Studio: ${message}`);
			// applyState() remains the ONLY point of state transition — the
			// catch never reaches into the textarea/button/response DOM itself.
			this.applyState('error', message);
		}
	}

	/**
	 * UI-SPEC "Clique em Stop waiting" (D-09/D-10): bumps the generation
	 * token so the response that resolves after this is silently ignored by
	 * the check above, resets the widget to idle immediately, and writes
	 * nothing — the test input was already persisted at Run time (D-08,
	 * Plan 07-06's scope); discarding never undoes or repeats that write. No
	 * extra Notice: the button's own honest "Stop waiting" label is already
	 * the disclosure that the HTTP call keeps running and is still billed.
	 *
	 * WR-01 fix (07-REVIEW.md, this pass): also invalidates the shared
	 * `runningByPath` entry for this file (via `discardRunningPlaygroundRun()`)
	 * so a LATER remount of this block can't adopt and resurrect the run this
	 * click just cancelled — see that function's own comment in
	 * `playgroundRun.ts` for the full rationale.
	 */
	private onDiscardClick(): void {
		this.generation++;
		discardRunningPlaygroundRun(this.deps.file.path);
		this.applyState('idle');
	}

	/**
	 * Single point of state transition (07-UI-SPEC.md "Os quatro estados"):
	 * applies textarea enablement, button role+label, and response-area
	 * content together, every time. The card's three top-level children
	 * (textarea, actions row, response area) are created exactly once in
	 * render() and never reordered or added to — only this method's effect
	 * on their state/content changes across idle/running/result/error.
	 */
	private applyState(state: WidgetState, errorText?: string): void {
		this.running = state === 'running';
		this.inputEl.disabled = this.running;

		this.runButton.setText(this.running ? t('play.stop') : t('play.run'));
		if (this.running) {
			this.runButton.removeClass('mod-cta');
		} else {
			this.runButton.addClass('mod-cta');
		}

		this.responseEl.empty();
		this.responseEl.removeClass('pas-playground-empty');
		this.responseEl.removeClass('pas-playground-status');
		this.responseEl.removeClass('pas-playground-error');

		switch (state) {
			case 'idle':
				this.responseEl.addClass('pas-playground-empty');
				this.responseEl.setText(t('play.idle'));
				break;
			case 'running':
				this.responseEl.addClass('pas-playground-status');
				this.responseEl.setText(t('run.running'));
				break;
			case 'error':
				this.responseEl.addClass('pas-playground-error');
				this.responseEl.setText(errorText ?? '');
				break;
			case 'result':
				// Left empty here — the caller renders markdown directly into
				// responseEl via MarkdownRenderer.render() (D-07) right after
				// this call returns.
				break;
		}
	}
}
