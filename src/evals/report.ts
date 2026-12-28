/** The Markdown of a `type: run` note made by a test. */

import { t } from '../i18n';
import type { Attempt, VariantResult } from './runEval';

/** A fence longer than any run of backticks inside, so an answer can never break out of it. */
export function fenced(text: string): string {
	const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
	const fence = '`'.repeat(longest + 1);
	return `${fence}text\n${text}\n${fence}`;
}

const MARKS = { true: '✅', false: '❌', undefined: '❔' } as const;

/** `metricsOnly` leaves out every text of the test and of the answers, criteria included. */
export function reportBody(
	result: VariantResult,
	notes: string[],
	{ metricsOnly = false, costOf }: { metricsOnly?: boolean; costOf?: (attempt: Attempt) => number | undefined } = {}
): string {
	const blocks = notes.length > 0 ? [notes.map((note) => `- ${note}`).join('\n')] : [];
	const caseNumbers = [...new Set(result.attempts.map((attempt) => attempt.caseName))];
	for (const attempt of result.attempts) {
		const { caseName, repetition, seconds, outcome, verdicts } = attempt;
		const name = metricsOnly ? caseNumbers.indexOf(caseName) + 1 : caseName;
		const cost = costOf?.(attempt);
		// `compare.ts` reads this heading back.
		const price = cost === undefined ? '' : ` · US$ ${cost.toFixed(4)}`;
		blocks.push(`## ${t('eval.case')} ${name} (${repetition}) — ${seconds.toFixed(1)} s${price}`);
		if (!outcome.ok) {
			blocks.push(t('run.failedInline', { error: metricsOnly ? outcome.reason : outcome.error }));
			continue;
		}
		const lines = verdicts.map(({ passed, label, detail }, index) => {
			if (metricsOnly) return `- ${MARKS[`${passed}`]} ${index + 1}`;
			const text = detail ? `${label} — ${detail}` : label;
			return `- ${MARKS[`${passed}`]} ${text.replace(/\s*\n\s*/g, ' ')}`;
		});
		if (lines.length > 0) blocks.push(lines.join('\n'));
		if (outcome.truncated) blocks.push(`_${t('run.truncated')}_`);
		if (!metricsOnly) blocks.push(fenced(outcome.text));
	}
	return `${blocks.join('\n\n')}\n`;
}
