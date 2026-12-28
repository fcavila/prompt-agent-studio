/**
 * The governance record of a note: who answers for it, what it is for, the
 * data it handles, its risk and its status. Kept in `gov_` Properties, in the
 * language of the notes, and read in either one. Nothing here writes a file.
 */

import { noteLanguage } from '../storage/paths';
import { propertyNames, readProperty, writeProperty } from '../storage/properties';
import type { PropertyKey } from '../storage/properties';

/** The words written in the notes. */
const WORDS = {
	data: {
		public: { en: 'public', pt: 'público' },
		internal: { en: 'internal', pt: 'interno' },
		confidential: { en: 'confidential', pt: 'confidencial' },
		personal: { en: 'personal', pt: 'pessoal' },
	},
	traits: {
		commands: { en: 'runs commands', pt: 'executa comandos' },
		people: { en: 'affects people', pt: 'afeta pessoas' },
		files: { en: 'writes files', pt: 'grava arquivos' },
		published: { en: 'is published', pt: 'é publicado' },
	},
	risk: {
		low: { en: 'low', pt: 'baixo' },
		medium: { en: 'medium', pt: 'médio' },
		high: { en: 'high', pt: 'alto' },
	},
	status: {
		draft: { en: 'draft', pt: 'rascunho' },
		review: { en: 'in review', pt: 'em revisão' },
		approved: { en: 'approved', pt: 'aprovado' },
		retired: { en: 'retired', pt: 'aposentado' },
	},
} as const;

export type DataType = keyof (typeof WORDS)['data'];
/** What makes an item risky, besides its data. */
export type Trait = keyof (typeof WORDS)['traits'];
export type Risk = keyof (typeof WORDS)['risk'];
export type Status = keyof (typeof WORDS)['status'];

const idsOf = <Group extends keyof typeof WORDS>(group: Group) => Object.keys(WORDS[group]) as Array<keyof (typeof WORDS)[Group]>;
export const DATA_TYPES = idsOf('data');
export const TRAITS = idsOf('traits');
export const RISKS = idsOf('risk');

/** Typed by hand, a word may come without its accents or in capitals. */
const plain = (text: string) => text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function idOf<Group extends keyof typeof WORDS>(group: Group, value: unknown): keyof (typeof WORDS)[Group] | undefined {
	if (typeof value !== 'string') return undefined;
	const words = WORDS[group] as Record<string, { en: string; pt: string }>;
	return idsOf(group).find((id) => [words[id as string]?.en, words[id as string]?.pt].some((word) => word && plain(word) === plain(value)));
}

export function wordOf<Group extends keyof typeof WORDS>(group: Group, id: keyof (typeof WORDS)[Group]): string {
	return (WORDS[group][id] as { en: string; pt: string })[noteLanguage()];
}

function readList<Group extends keyof typeof WORDS>(group: Group, value: unknown): Array<keyof (typeof WORDS)[Group]> {
	const written: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
	const found = written.map((word) => idOf(group, word));
	return idsOf(group).filter((id) => found.includes(id));
}

export interface RiskAnswers {
	data: DataType[];
	traits: Trait[];
}

/** High: runs commands or affects people. Medium: sensitive data, files or publishing. Low: the rest. */
export function riskOf({ data, traits }: RiskAnswers): Risk {
	if (traits.includes('commands') || traits.includes('people')) return 'high';
	const isSensitive = data.includes('personal') || data.includes('confidential');
	return isSensitive || traits.length > 0 ? 'medium' : 'low';
}

/** What the form edits. */
export interface RecordDraft extends RiskAnswers {
	owner: string;
	purpose: string;
	/** Chosen instead of the calculated risk. Only counts with a reason. */
	chosenRisk?: Risk;
	riskReason: string;
	/** As written. `approved` still has to be confirmed by the history: see `standingOf`. */
	status: Status;
}

export interface GovernanceRecord extends RecordDraft {
	/** What the answers and the tools add up to. */
	calculatedRisk: Risk;
	/** The one that counts. Undefined while the note was never classified. */
	risk?: Risk;
	/** Has owner, purpose, data types and risk. */
	isComplete: boolean;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** `detected`: what the note's own settings allow, whatever its answers say. */
export function readRecord(frontmatter: Record<string, unknown>, detected: readonly Trait[] = []): GovernanceRecord {
	const read = (key: PropertyKey) => readProperty(frontmatter, key);
	const data = readList('data', read('govData'));
	const answered = readList('traits', read('govRiskAnswers'));
	const traits = TRAITS.filter((trait) => answered.includes(trait) || detected.includes(trait));
	const calculatedRisk = riskOf({ data, traits });
	const written = idOf('risk', read('govRisk'));
	const riskReason = textOf(read('govRiskReason'));
	const chosenRisk = written && written !== calculatedRisk && riskReason ? written : undefined;
	const status = idOf('status', read('govStatus')) ?? 'draft';
	const owner = textOf(read('govOwner'));
	const purpose = textOf(read('govPurpose'));
	return {
		owner,
		purpose,
		data,
		traits,
		calculatedRisk,
		chosenRisk,
		// Changed without a reason, or outdated by the tools the note has now: the calculated one counts.
		risk: written && (chosenRisk ?? calculatedRisk),
		riskReason: chosenRisk ? riskReason : '',
		status,
		isComplete: Boolean(owner && purpose && data.length > 0 && written),
	};
}

export function writeRecord(frontmatter: Record<string, unknown>, draft: RecordDraft): void {
	const { owner, purpose, data, traits, chosenRisk, riskReason, status } = draft;
	const values: Array<[PropertyKey, unknown]> = [
		['govOwner', owner],
		['govPurpose', purpose],
		['govData', data.map((id) => wordOf('data', id))],
		// Without the data types there is no risk to speak of yet.
		['govRisk', data.length > 0 ? wordOf('risk', chosenRisk ?? riskOf(draft)) : ''],
		['govRiskAnswers', traits.map((id) => wordOf('traits', id))],
		['govRiskReason', chosenRisk ? riskReason : ''],
		['govStatus', wordOf('status', status)],
	];
	for (const [key, value] of values) {
		// An optional one is not left behind empty.
		if (key === 'govRiskReason' && !value) for (const name of propertyNames(key)) delete frontmatter[name];
		else writeProperty(frontmatter, key, value);
	}
	if (status !== 'approved') for (const name of propertyNames('govValidUntil')) delete frontmatter[name];
}
