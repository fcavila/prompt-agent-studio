import { t } from '../i18n';
import { collapseDiff, lineDiff } from '../diff/lineDiff';

const PREFIX = { same: ' ', added: '+', removed: '-' } as const;

/** Shows what replacing `before` with `after` would change. Text only, never HTML from a file. */
export function renderDiff(containerEl: HTMLElement, before: string, after: string): void {
	const rows = collapseDiff(lineDiff(before, after));
	const changed = (kind: 'added' | 'removed') => rows.filter((row) => row.kind === kind).length;
	containerEl.createEl('p', {
		cls: 'studio-diff-summary',
		text: t('diff.summary', { added: changed('added'), removed: changed('removed') }),
	});
	const box = containerEl.createDiv({ cls: 'studio-diff' });
	for (const row of rows) {
		const text = row.kind === 'gap' ? t('diff.gap', { count: row.count }) : `${PREFIX[row.kind]} ${row.text}`;
		box.createDiv({ cls: ['studio-diff-line', `is-${row.kind}`] }).setText(text);
	}
}
