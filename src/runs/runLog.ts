/** Notes of `type: run`: one per run, or one per variant of a test, so a Base can compare them. */

import type { TFile } from 'obsidian';
import { noteLanguage, runsFolder } from '../storage/paths';
import { propertyName } from '../storage/properties';
import type { PropertyKey } from '../storage/properties';
import type { VaultStorage } from '../storage/vaultStorage';

export interface RunRecord {
	notePath: string;
	noteName: string;
	version: string;
	provider: string;
	model: string;
	/** Set when the run belongs to a test. */
	evalPath?: string;
	calls: number;
	failures: number;
	/** 0 to 100; undefined when nothing was checked. */
	passRate?: number;
	inputTokens?: number;
	outputTokens?: number;
	costUsd?: number;
	/** Identifies the text and the cases of a finished test; see `testState.ts`. */
	fingerprint?: string;
	/** Some text in the run came from a private note. */
	isPrivate?: boolean;
	/** Average time of one answer. */
	seconds: number;
	body: string;
}

export function buildRunFrontmatter(record: RunRecord): Record<string, unknown> {
	const values: Array<[PropertyKey, unknown]> = [
		['runTarget', record.notePath],
		['runVersion', record.version],
		['runProvider', record.provider],
		['runModel', record.model],
		['runDate', window.moment().format('YYYY-MM-DDTHH:mm:ss')],
		['runCalls', record.calls],
		['runFailures', record.failures],
		['runSeconds', Math.round(record.seconds * 10) / 10],
		['runTest', record.evalPath],
		['runPassRate', record.passRate === undefined ? undefined : Math.round(record.passRate * 10) / 10],
		['runFingerprint', record.fingerprint],
		['runInputTokens', record.inputTokens],
		['runOutputTokens', record.outputTokens],
		['runCost', record.costUsd === undefined ? undefined : Number(record.costUsd.toFixed(6))],
	];
	const known = values.filter(([, value]) => value !== undefined);
	return { type: 'run', ...(record.isPrivate ? { private: true } : {}), ...Object.fromEntries(known.map(([key, value]) => [propertyName(key), value])) };
}

/** Model names may contain `/` and `:`, which a file name cannot. */
const safe = (text: string) => text.replace(/[\\/:*?"<>|#^[\]]+/g, '-');

export async function saveRunRecord(
	vaultStorage: VaultStorage,
	exists: (path: string) => boolean,
	record: RunRecord
): Promise<TFile> {
	const stamp = window.moment().format('YYYY-MM-DD HHmmss');
	const base = safe(`${stamp} ${record.noteName} ${record.version} ${record.model}`).slice(0, 150).trim();
	let name = base;
	for (let n = 2; exists(`${runsFolder()}/${name}.md`); n++) name = `${base} ${n}`;
	return vaultStorage.createNote(runsFolder(), name, record.body, () => buildRunFrontmatter(record));
}

/** Column, and its heading in each language. */
const COLUMNS: ReadonlyArray<[PropertyKey, { en: string; pt: string }]> = [
	['runDate', { en: 'Date', pt: 'Data' }],
	['runTarget', { en: 'Note', pt: 'Nota' }],
	['runVersion', { en: 'Version', pt: 'Versão' }],
	['runModel', { en: 'Model', pt: 'Modelo' }],
	['runPassRate', { en: 'Pass rate (%)', pt: 'Aprovação (%)' }],
	['runCost', { en: 'Cost (US$)', pt: 'Custo (US$)' }],
	['runSeconds', { en: 'Seconds per answer', pt: 'Segundos por resposta' }],
	['runInputTokens', { en: 'Input tokens', pt: 'Tokens de entrada' }],
	['runOutputTokens', { en: 'Output tokens', pt: 'Tokens de saída' }],
	['runFailures', { en: 'Failures', pt: 'Falhas' }],
];

export function generateRunsBase(): string {
	const language = noteLanguage();
	const headings = COLUMNS.map(([key, name]) => `  note.${propertyName(key)}:\n    displayName: "${name[language]}"`);
	const order = COLUMNS.map(([key]) => `      - ${propertyName(key)}`);
	return `filters:
  and:
    - 'file.folder == "${runsFolder()}"'
    - 'type == "run"'
properties:
${headings.join('\n')}
views:
  - type: table
    name: "${language === 'pt' ? 'Execuções' : 'Runs'}"
    order:
${order.join('\n')}
      - file.name
    sort:
      - property: ${propertyName('runDate')}
        direction: DESC
    summaries:
      ${propertyName('runCost')}: Sum
`;
}
