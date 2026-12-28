/** Notes of `type: run`: one per run, or one per variant of a test, so a Base can compare them. */

import type { TFile } from 'obsidian';
import type { VaultStorage } from '../storage/vaultStorage';

export const RUNS_FOLDER = 'Agentes de IA/Runs';
export const RUNS_BASE_NAME = 'execucoes.base';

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
	/** Average time of one answer. */
	seconds: number;
	body: string;
}

export function buildRunFrontmatter(record: RunRecord): Record<string, unknown> {
	const optional = {
		run_teste: record.evalPath,
		run_aprovacao: record.passRate === undefined ? undefined : Math.round(record.passRate * 10) / 10,
		run_tokens_entrada: record.inputTokens,
		run_tokens_saida: record.outputTokens,
		run_custo_usd: record.costUsd === undefined ? undefined : Number(record.costUsd.toFixed(6)),
	};
	return {
		type: 'run',
		run_alvo: record.notePath,
		run_versao: record.version,
		run_provedor: record.provider,
		run_modelo: record.model,
		run_data: window.moment().format('YYYY-MM-DDTHH:mm:ss'),
		run_chamadas: record.calls,
		run_falhas: record.failures,
		run_segundos: Math.round(record.seconds * 10) / 10,
		...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
	};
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
	for (let n = 2; exists(`${RUNS_FOLDER}/${name}.md`); n++) name = `${base} ${n}`;
	return vaultStorage.createNote(RUNS_FOLDER, name, record.body, () => buildRunFrontmatter(record));
}

export function generateRunsBase(): string {
	return `filters:
  and:
    - 'file.folder == "${RUNS_FOLDER}"'
    - 'type == "run"'
properties:
  note.run_data:
    displayName: "Data"
  note.run_alvo:
    displayName: "Nota"
  note.run_versao:
    displayName: "Versão"
  note.run_modelo:
    displayName: "Modelo"
  note.run_aprovacao:
    displayName: "Aprovação (%)"
  note.run_custo_usd:
    displayName: "Custo (US$)"
  note.run_segundos:
    displayName: "Segundos por resposta"
  note.run_tokens_entrada:
    displayName: "Tokens de entrada"
  note.run_tokens_saida:
    displayName: "Tokens de saída"
  note.run_falhas:
    displayName: "Falhas"
views:
  - type: table
    name: "Execuções"
    order:
      - run_data
      - run_alvo
      - run_versao
      - run_modelo
      - run_aprovacao
      - run_custo_usd
      - run_segundos
      - run_tokens_entrada
      - run_tokens_saida
      - run_falhas
      - file.name
    sort:
      - property: run_data
        direction: DESC
    summaries:
      run_custo_usd: Sum
`;
}
