/**
 * Writes run results into a prompt note's Response section. Every function is
 * a pure `raw note text -> raw note text` transform meant to run inside
 * `VaultStorage.editContent()`.
 *
 * A run first inserts a placeholder tagged `<!-- run:run-<epoch ms> -->` and
 * later swaps it for the outcome. The timestamp in the tag is what lets
 * `clearInterruptedRuns` recognize a placeholder whose run can no longer
 * finish (Obsidian was closed mid-run).
 */

import { t } from '../i18n';
import { RESPONSE_MARKER, findResponseBoundary, splitRaw } from '../search/noteParsing';

const RESPONSE_HEADING = '## Response';

export interface RunLabel {
	runId: string;
	provider: string;
	model: string;
	timestamp: string;
}

export function newRunId(now = Date.now()): string {
	return `run-${now}`;
}

function heading(label: RunLabel): string {
	return `### ${label.provider} / ${label.model} — ${label.timestamp}`;
}

function runTag(runId: string): string {
	return `<!-- run:${runId} -->`;
}

/** Appends `text` as a run entry, creating the section or adding the marker to one written by 1.0. */
export function appendRun(raw: string, label: RunLabel, text: string, tag = ''): string {
	const { fmBlock, body } = splitRaw(raw);
	const boundary = findResponseBoundary(body);
	let section = body.replace(/\s+$/, '');
	if (!boundary) {
		section += `\n\n${RESPONSE_MARKER}\n${RESPONSE_HEADING}`;
	} else if (!boundary.marked) {
		section = `${section.slice(0, boundary.start)}${RESPONSE_MARKER}\n${section.slice(boundary.start)}`;
	}
	return `${fmBlock}${section}\n\n${tag}${heading(label)}\n\n${text}\n`;
}

export function insertPlaceholder(raw: string, label: RunLabel): string {
	return appendRun(raw, label, `_${t('run.running')}_`, `${runTag(label.runId)}\n`);
}

/**
 * Swaps the placeholder for the outcome, touching nothing else: the user may
 * have typed around it during the wait. Appends if the placeholder is gone.
 */
export function replacePlaceholder(raw: string, label: RunLabel, text: string): string {
	const tag = runTag(label.runId);
	if (!raw.includes(tag)) return appendRun(raw, label, text);
	const placeholder = new RegExp(`${tag}(?:\\r?\\n### [^\\r\\n]*\\r?\\n\\r?\\n_[^\\r\\n]*_)?`);
	return raw.replace(placeholder, () => `${heading(label)}\n\n${text}`);
}

const PLACEHOLDER_PATTERN = /<!-- run:run-(\d+) -->\r?\n(### [^\r\n]*)\r?\n\r?\n_[^\r\n]*_/g;

/** Closes placeholders older than `maxAgeMs`; a younger one may still belong to a live run. */
export function clearInterruptedRuns(raw: string, maxAgeMs: number, now = Date.now()): string {
	return raw.replace(PLACEHOLDER_PATTERN, (block: string, startedAt: string, title: string) =>
		now - Number(startedAt) > maxAgeMs ? `${title}\n\n_${t('run.interrupted')}_` : block
	);
}
