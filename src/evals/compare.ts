/** Test results side by side: one column per version and model, one row per case. Reads back what `report.ts` wrote. */

import { t } from '../i18n';

export interface ReportAttempt {
	caseName: string;
	seconds: number;
	costUsd?: number;
	/** `passed` is undefined when it could not be decided. */
	criteria: Array<{ passed?: boolean; label: string }>;
	/** Absent when the call failed, or when only numbers are recorded. */
	answer?: string;
	/** The error, or a warning about the answer. */
	notes: string[];
}

export interface CompareColumn {
	version: string;
	model: string;
	/** Undefined when nothing was checked. */
	passRate?: number;
	costUsd?: number;
	attempts: ReportAttempt[];
}

const HEADING = /^## (?:Caso|Case) (.*) \(\d+\) — ([\d.]+) s(?: · US\$ ([\d.]+))?$/;
const CRITERION = /^- (✅|❌|❔) (.*)$/;

export function parseReport(body: string): ReportAttempt[] {
	const attempts: ReportAttempt[] = [];
	const lines = body.replace(/\r\n/g, '\n').split('\n');
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? '';
		const heading = HEADING.exec(line);
		if (heading) {
			const [, caseName = '', seconds, cost] = heading;
			attempts.push({ caseName, seconds: Number(seconds), costUsd: cost ? Number(cost) : undefined, criteria: [], notes: [] });
			continue;
		}
		const attempt = attempts[attempts.length - 1];
		if (!attempt || !line.trim()) continue;
		const fence = /^(`{3,})text$/.exec(line)?.[1];
		const criterion = CRITERION.exec(line);
		if (fence) {
			const end = lines.indexOf(fence, index + 1);
			attempt.answer = lines.slice(index + 1, end === -1 ? undefined : end).join('\n');
			index = end === -1 ? lines.length : end;
		} else if (criterion) {
			const [, mark, label = ''] = criterion;
			attempt.criteria.push({ passed: mark === '❔' ? undefined : mark === '✅', label });
		} else {
			attempt.notes.push(line.replace(/^_(.*)_$/, '$1'));
		}
	}
	return attempts;
}

export interface CriterionCount {
	label: string;
	passed: number;
	total: number;
	undecided: number;
}

/** The same criterion over the repetitions of a case. */
export function countCriteria(attempts: ReportAttempt[]): CriterionCount[] {
	const counts: CriterionCount[] = [];
	for (const { criteria } of attempts) {
		criteria.forEach(({ passed, label }, index) => {
			// With repetitions, the judge's reason is different in each one.
			const short = attempts.length > 1 ? (label.split(' — ')[0] ?? label) : label;
			const name = /^\d+$/.test(short) ? t('compare.criterion', { number: short }) : short;
			const count = (counts[index] ??= { label: name, passed: 0, total: 0, undecided: 0 });
			count.total++;
			if (passed) count.passed++;
			if (passed === undefined) count.undecided++;
		});
	}
	return counts;
}

export function renderComparison(parent: HTMLElement, columns: CompareColumn[]): void {
	const names = [...new Set(columns.flatMap(({ attempts }) => attempts.map(({ caseName }) => caseName)))];
	if (names.length === 0) return;
	// Focusable, so the keyboard can scroll it sideways.
	const box = parent.createDiv({ cls: 'studio-compare', attr: { tabindex: '0', role: 'region', 'aria-label': t('compare.heading') } });
	const table = box.createEl('table');
	const head = table.createEl('thead').createEl('tr');
	head.createEl('th', { text: t('eval.case'), attr: { scope: 'col' } });
	for (const { version, model, passRate, costUsd } of columns) {
		const cell = head.createEl('th', { attr: { scope: 'col' } });
		cell.createDiv({ text: version });
		cell.createDiv({ text: model });
		const numbers = [passRate === undefined ? undefined : `${Math.round(passRate)}%`, price(costUsd)].filter(Boolean);
		cell.createDiv({ cls: 'studio-hint', text: numbers.join(' · ') });
	}
	const body = table.createEl('tbody');
	for (const name of names) {
		const row = body.createEl('tr');
		row.createEl('th', { text: name, attr: { scope: 'row' } });
		for (const { attempts } of columns) {
			renderCell(row.createEl('td'), attempts.filter(({ caseName }) => caseName === name));
		}
	}
}

const price = (costUsd: number | undefined) => (costUsd === undefined ? undefined : `US$ ${costUsd.toFixed(4)}`);

function renderCell(cell: HTMLElement, attempts: ReportAttempt[]): void {
	if (attempts.length === 0) {
		cell.setText('—');
		return;
	}
	for (const { label, passed, total, undecided } of countCriteria(attempts)) {
		const mark = passed === total ? '✅' : passed + undecided === total ? '❔' : '❌';
		const count = total > 1 ? ` (${t('compare.passed', { passed, total })})` : '';
		cell.createDiv({ cls: 'studio-compare-criterion', text: `${mark} ${label}${count}` });
	}
	const seconds = attempts.reduce((sum, attempt) => sum + attempt.seconds, 0) / attempts.length;
	const costs = attempts.map(({ costUsd }) => costUsd);
	const cost = costs.includes(undefined) ? undefined : costs.reduce<number>((sum, value) => sum + (value ?? 0), 0);
	const numbers = [`${seconds.toFixed(1)} s`, price(cost)].filter(Boolean);
	cell.createDiv({ cls: 'studio-hint', text: numbers.join(' · ') });

	attempts.forEach(({ answer, notes }, index) => {
		let place = cell;
		if (index > 0) {
			place = cell.createEl('details');
			place.createEl('summary', { text: t('compare.answer', { number: index + 1 }) });
		}
		for (const text of notes) place.createDiv({ cls: 'studio-warning', text });
		if (answer !== undefined) place.createDiv({ cls: 'studio-compare-answer', text: answer });
	});
}
