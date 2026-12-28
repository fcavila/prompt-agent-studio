/**
 * Properties with a name in each language. Notes are read in either one, so
 * both can live in the same vault. Writing keeps the name a note already uses.
 */

import { noteLanguage } from './paths';

const PROPERTIES = {
	description: { en: 'description', pt: 'descricao' },
	destinations: { en: 'destinations', pt: 'destinos' },
	variables: { en: 'variables', pt: 'variaveis' },
	evalTarget: { en: 'eval_target', pt: 'eval_alvo' },
	versionOf: { en: 'version_of', pt: 'versao_de' },
	versionType: { en: 'version_type', pt: 'versao_tipo' },
	versionNumber: { en: 'version_number', pt: 'versao_numero' },
	versionSavedAt: { en: 'version_saved_at', pt: 'versao_salva_em' },
	versionReason: { en: 'version_reason', pt: 'versao_motivo' },
	changelogOf: { en: 'changelog_of', pt: 'alvo' },
	runTarget: { en: 'run_target', pt: 'run_alvo' },
	runTest: { en: 'run_test', pt: 'run_teste' },
	runVersion: { en: 'run_version', pt: 'run_versao' },
	runProvider: { en: 'run_provider', pt: 'run_provedor' },
	runModel: { en: 'run_model', pt: 'run_modelo' },
	runDate: { en: 'run_date', pt: 'run_data' },
	runCalls: { en: 'run_calls', pt: 'run_chamadas' },
	runFailures: { en: 'run_failures', pt: 'run_falhas' },
	runSeconds: { en: 'run_seconds', pt: 'run_segundos' },
	runPassRate: { en: 'run_pass_rate', pt: 'run_aprovacao' },
	runInputTokens: { en: 'run_input_tokens', pt: 'run_tokens_entrada' },
	runOutputTokens: { en: 'run_output_tokens', pt: 'run_tokens_saida' },
	runFingerprint: { en: 'run_fingerprint', pt: 'run_impressao_digital' },
	runCost: { en: 'run_cost_usd', pt: 'run_custo_usd' },
	govOwner: { en: 'gov_owner', pt: 'gov_responsavel' },
	govPurpose: { en: 'gov_purpose', pt: 'gov_finalidade' },
	govData: { en: 'gov_data', pt: 'gov_dados' },
	govRisk: { en: 'gov_risk', pt: 'gov_risco' },
	govRiskAnswers: { en: 'gov_risk_answers', pt: 'gov_risco_respostas' },
	govRiskReason: { en: 'gov_risk_reason', pt: 'gov_risco_motivo' },
	govStatus: { en: 'gov_status', pt: 'gov_situacao' },
	govValidUntil: { en: 'gov_valid_until', pt: 'gov_valido_ate' },
	govDecision: { en: 'gov_decision', pt: 'gov_decisao' },
	govNote: { en: 'gov_note', pt: 'gov_nota' },
	govAt: { en: 'gov_decided_at', pt: 'gov_decidido_em' },
	govBy: { en: 'gov_decided_by', pt: 'gov_decidido_por' },
	govReason: { en: 'gov_reason', pt: 'gov_motivo' },
	govNewValue: { en: 'gov_new_value', pt: 'gov_novo_valor' },
	govFingerprint: { en: 'gov_fingerprint', pt: 'gov_impressao_digital' },
	govVersion: { en: 'gov_version', pt: 'gov_versao' },
	govTest: { en: 'gov_test', pt: 'gov_teste' },
	govPrevious: { en: 'gov_previous', pt: 'gov_anteriores' },
	govSeal: { en: 'gov_seal', pt: 'gov_selo' },
} as const;

export type PropertyKey = keyof typeof PROPERTIES;

type Frontmatter = Record<string, unknown>;

/** The name used in new notes. */
export function propertyName(key: PropertyKey): string {
	return PROPERTIES[key][noteLanguage()];
}

export function propertyNames(key: PropertyKey): readonly string[] {
	const { en, pt } = PROPERTIES[key];
	return noteLanguage() === 'pt' ? [pt, en] : [en, pt];
}

/** The name this note uses, or the one for new notes when it has neither. */
function nameIn(frontmatter: Frontmatter, key: PropertyKey): string {
	const names = propertyNames(key);
	// A Property left blank reads as null; the other name may hold the value.
	return names.find((name) => frontmatter[name] != null) ?? names.find((name) => name in frontmatter) ?? propertyName(key);
}

export function readProperty(frontmatter: Frontmatter, key: PropertyKey): unknown {
	return frontmatter[nameIn(frontmatter, key)];
}

export function writeProperty(frontmatter: Frontmatter, key: PropertyKey, value: unknown): void {
	frontmatter[nameIn(frontmatter, key)] = value;
}
