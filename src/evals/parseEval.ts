/**
 * Reads a `type: eval` note. Only these headings mean something, in either
 * language; any other heading is part of the text above it:
 *
 *   ## Caso / ## Case            starts a case (the rest of the line names it)
 *   ### Entrada / ### Input      what the user would send
 *   ### Variáveis / ### Variables   `- name: value` lines; indented lines continue the value
 *   ### Critérios / ### Criteria    `- rule: value` lines
 */

import { t } from '../i18n';

export type Criterion =
	| { kind: 'contains' | 'not-contains'; text: string }
	| { kind: 'regex'; source: string; flags: string }
	| { kind: 'json' }
	| { kind: 'judge'; question: string };

export interface EvalCase {
	name: string;
	input: string;
	variables: Map<string, string>;
	criteria: Criterion[];
}

type Section = 'input' | 'variables' | 'criteria';

const CASE_HEADING = /^## (?:caso|case)\b[ \t]*(.*)$/i;
const SECTION_HEADINGS: Array<[Section, RegExp]> = [
	['input', /^### (?:entrada|input)\s*$/i],
	['variables', /^### (?:vari[aá]veis|variables)\s*$/i],
	['criteria', /^### (?:crit[eé]rios|criteria)\s*$/i],
];

export const isSectionHeading = (line: string) => SECTION_HEADINGS.some(([, pattern]) => pattern.test(line));

export interface ParsedEval {
	cases: EvalCase[];
	problems: string[];
}

export function parseEval(body: string): ParsedEval {
	const cases: EvalCase[] = [];
	const problems: string[] = [];
	let sections: Record<Section, string[]> | undefined;
	let current: Section | undefined;
	let title = '';

	const finish = (): void => {
		if (!sections) return;
		const name = title || String(cases.length + 1);
		const criteria: Criterion[] = [];
		for (const { key, value } of readList(sections.criteria)) {
			const criterion = readCriterion(key, value);
			if (typeof criterion === 'string') problems.push(t('eval.inCase', { name, problem: criterion }));
			else criteria.push(criterion);
		}
		const variables = new Map(readList(sections.variables).map(({ key, value }) => [key, value]));
		cases.push({ name, input: sections.input.join('\n').trim(), variables, criteria });
	};

	for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
		const heading = CASE_HEADING.exec(line);
		if (heading) {
			finish();
			title = (heading[1] ?? '').trim();
			sections = { input: [], variables: [], criteria: [] };
			current = undefined;
			continue;
		}
		const section = SECTION_HEADINGS.find(([, pattern]) => pattern.test(line))?.[0];
		if (section) current = section;
		else if (sections && current) sections[current].push(line);
	}
	finish();
	if (cases.length === 0) problems.push(t('eval.noCases'));
	return { cases, problems };
}

/** `- key: value` items. Indented lines after an item belong to its value. */
function readList(lines: string[]): Array<{ key: string; value: string }> {
	const items: Array<{ key: string; value: string }> = [];
	for (const line of lines) {
		const item = /^[-*] +([^:]+?)[ \t]*(?::[ \t]*(.*))?$/.exec(line);
		const last = items[items.length - 1];
		if (item) items.push({ key: item[1] ?? '', value: (item[2] ?? '').trim() });
		else if (last && /^\s+\S/.test(line)) last.value = `${last.value}\n${line.trim()}`.trim();
	}
	return items;
}

/** The criterion, or a message saying what is wrong with it. */
function readCriterion(key: string, value: string): Criterion | string {
	const rule = key
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
	if (rule === 'json') return { kind: 'json' };
	const known = ['contem', 'contains', 'nao contem', 'not contains', 'regex', 'juiz', 'judge'];
	if (!known.includes(rule)) return t('eval.unknownRule', { rule: key });
	if (!value) return t('eval.emptyRule', { rule: key });
	if (rule === 'juiz' || rule === 'judge') return { kind: 'judge', question: value };
	if (rule !== 'regex') return { kind: rule.startsWith('n') ? 'not-contains' : 'contains', text: value };

	const [, source = value, flags = ''] = /^\/(.+)\/([a-z]*)$/s.exec(value) ?? [];
	try {
		new RegExp(source, flags);
		return { kind: 'regex', source, flags };
	} catch {
		return t('eval.badRegex', { value });
	}
}

/** First body of a new test note. Written in the interface language; the reader accepts both. */
export function evalTemplate(needsInput: boolean, variables: string[]): string {
	const values = variables.map((name) => `- ${name}: `);
	return [
		t('eval.templateIntro'),
		'',
		`## ${t('eval.case')} 1`,
		'',
		...(needsInput ? [`### ${t('eval.input')}`, '', '', ''] : []),
		...(values.length > 0 ? [`### ${t('eval.variables')}`, '', ...values, ''] : []),
		`### ${t('eval.criteria')}`,
		'',
		`- ${t('eval.contains')}: `,
		'',
	].join('\n');
}
