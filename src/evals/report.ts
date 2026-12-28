/** The Markdown of a `type: run` note made by a test. */

import { t } from '../i18n';
import type { VariantResult } from './runEval';

/** A fence longer than any run of backticks inside, so an answer can never break out of it. */
export function fenced(text: string): string {
	const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
	const fence = '`'.repeat(longest + 1);
	return `${fence}text\n${text}\n${fence}`;
}

const MARKS = { true: '✅', false: '❌', undefined: '❔' } as const;

export function reportBody(result: VariantResult, notes: string[]): string {
	const blocks = notes.length > 0 ? [notes.map((note) => `- ${note}`).join('\n')] : [];
	for (const { caseName, repetition, seconds, outcome, verdicts } of result.attempts) {
		blocks.push(`## ${t('eval.case')} ${caseName} (${repetition}) — ${seconds.toFixed(1)} s`);
		if (!outcome.ok) {
			blocks.push(t('run.failedInline', { error: outcome.error }));
			continue;
		}
		const lines = verdicts.map(({ passed, label, detail }) => {
			const text = detail ? `${label} — ${detail}` : label;
			return `- ${MARKS[`${passed}`]} ${text.replace(/\s*\n\s*/g, ' ')}`;
		});
		if (lines.length > 0) blocks.push(lines.join('\n'));
		if (outcome.truncated) blocks.push(`_${t('run.truncated')}_`);
		blocks.push(fenced(outcome.text));
	}
	return `${blocks.join('\n\n')}\n`;
}
