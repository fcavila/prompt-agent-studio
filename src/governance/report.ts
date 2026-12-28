/**
 * The report of a period: a note to read and a CSV for a spreadsheet. It has
 * names, records and decisions, and never the text of a prompt or an answer.
 */

import type { App, TFile } from 'obsidian';
import { TestIndex } from '../evals/testState';
import type { TestState } from '../evals/testState';
import { t } from '../i18n';
import { noteTypeOf } from '../library/library';
import type { NoteType } from '../storage/frontmatterSchema';
import { money } from '../runs/spending';
import type { PluginSettings } from '../settings/settingsSchema';
import { readProperty } from '../storage/properties';
import type { PropertyKey } from '../storage/properties';
import { isExpiring, readSubject, standingOf } from './approval';
import type { Standing } from './approval';
import type { Cell } from './csv';
import { dateTimeText } from './dates';
import type { Decision, DecisionLog, HistoryCheck } from './decisions';
import { RISKS } from './record';
import type { GovernanceRecord } from './record';

/** Both days included, as `2026-12-28`. */
export interface Period {
	from: string;
	to: string;
}

export interface ReportItem {
	file: TFile;
	type: NoteType;
	/** Absent when the note cannot be read. */
	record?: GovernanceRecord;
	standing?: Standing;
	last?: Decision;
	isExpiring: boolean;
	test?: TestState;
	exceptions: number;
	blocks: number;
	calls: number;
	costUsd: number;
}

export interface ModelSpending {
	name: string;
	calls: number;
	costUsd: number;
	/** Notes of runs whose price was not known. */
	unpriced: number;
}

export interface ReportData {
	period: Period;
	by: string;
	items: ReportItem[];
	/** Of the period, oldest first. */
	decisions: Decision[];
	spending: ModelSpending[];
	history: HistoryCheck;
}

const isIn = ({ from, to }: Period, date: string): boolean => date.slice(0, 10) >= from && date.slice(0, 10) <= to;

export async function collectReport(
	app: App,
	settings: PluginSettings,
	log: DecisionLog,
	isGoverned: (type: unknown) => boolean,
	period: Period,
	by: string
): Promise<ReportData> {
	const standing = await log.standing();
	const decisions = (await log.list()).filter(({ at }) => isIn(period, at)).sort((a, b) => (a.at < b.at ? -1 : 1));
	const spending = new Map<string, ModelSpending>();
	const byNote = new Map<string, { calls: number; costUsd: number }>();
	const files: Array<[TFile, NoteType]> = [];
	for (const file of app.vault.getMarkdownFiles()) {
		const type = noteTypeOf(app, file);
		if (type && isGoverned(type)) files.push([file, type]);
		const run = app.metadataCache.getFileCache(file)?.frontmatter;
		if (run?.type !== 'run' || !isIn(period, String(readProperty(run, 'runDate')))) continue;
		const text = (key: PropertyKey) => {
			const value = readProperty(run, key);
			return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
		};
		const cost = readProperty(run, 'runCost');
		const calls = Number(readProperty(run, 'runCalls')) || 0;
		const costUsd = typeof cost === 'number' ? cost : 0;
		const name = `${text('runProvider')} / ${text('runModel')}`;
		const model = spending.get(name) ?? { name, calls: 0, costUsd: 0, unpriced: 0 };
		spending.set(name, {
			name,
			calls: model.calls + calls,
			costUsd: model.costUsd + costUsd,
			unpriced: model.unpriced + (typeof cost === 'number' ? 0 : 1),
		});
		const note = byNote.get(text('runTarget')) ?? { calls: 0, costUsd: 0 };
		byNote.set(text('runTarget'), { calls: note.calls + calls, costUsd: note.costUsd + costUsd });
	}

	const tests = new TestIndex(app, settings);
	const items: ReportItem[] = [];
	for (const [file, type] of files) {
		const count = (kind: Decision['kind']) => decisions.filter((one) => one.kind === kind && one.notePath === file.path).length;
		const used = byNote.get(file.path) ?? { calls: 0, costUsd: 0 };
		const item: ReportItem = { file, type, isExpiring: false, exceptions: count('exception'), blocks: count('block'), ...used };
		items.push(item);
		try {
			const { record } = await readSubject(app, file);
			const last = standing.get(file.path);
			const now = await standingOf(app, file, record, last);
			Object.assign(item, { record, standing: now, last, isExpiring: isExpiring(now, last), test: await tests.stateOf(file) });
		} catch (error) {
			// Listed as unreadable: a note missing from the report would look like it does not exist.
			console.error(`Prompt and Agent Studio: could not read ${file.path} for the report`, error);
			delete item.record;
		}
	}
	items.sort((a, b) => a.file.basename.localeCompare(b.file.basename));
	return {
		period,
		by,
		items,
		decisions,
		spending: [...spending.values()].sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls),
		history: await log.check(),
	};
}

const typeName = (type: NoteType): string => t(`report.type.${type}`);
const riskName = ({ record }: ReportItem): string => (record?.risk ? t(`rec.risk.${record.risk}`) : t('rec.riskUnknown'));
const testName = ({ test }: ReportItem): string => t(test ? `report.test.${test}` : 'report.test.none');
const dataNames = ({ record }: ReportItem): string => (record?.data ?? []).map((id) => t(`rec.data.${id}`)).join(', ');

function standingName({ record, standing, last }: ReportItem): string {
	if (!record || !standing) return t('report.unreadable');
	const name = t(`rec.standing.${standing}`, { date: last?.validUntil ?? '' });
	return record.isComplete || standing === 'retired' ? name : `${name} (${t('panel.record').toLowerCase()})`;
}

const isApproved = ({ standing }: ReportItem) => standing === 'approved';

export function reportRows({ items }: ReportData): Cell[][] {
	const header = [
		'report.note', 'report.path', 'report.type', 'rec.owner', 'rec.purpose', 'rec.data', 'rec.risk', 'rec.reason', 'rec.status', 'report.validUntil',
		'report.decidedBy', 'report.test', 'report.exceptions', 'report.blocks', 'report.calls', 'report.cost',
	] as const;
	return [
		header.map((key) => t(key)),
		...items.map((item): Cell[] => [
			item.file.basename, item.file.path, typeName(item.type), item.record?.owner, item.record?.purpose, dataNames(item), riskName(item),
			item.record?.riskReason, standingName(item), isApproved(item) ? item.last?.validUntil : '', isApproved(item) ? item.last?.by : '',
			testName(item), item.exceptions, item.blocks, item.calls, Number(item.costUsd.toFixed(6)),
		]),
	];
}

/** What people typed must not become a link, a tag or a new column. */
const plain = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[\\|<>[\]*_`~$%=!#&^]/g, '\\$&');

function noteLink(path: string, name = path.split('/').pop()?.replace(/\.md$/, '') ?? path): string {
	return /[[\]#^|]/.test(path) ? plain(name) : `[[${path}\\|${name}]]`;
}

/** Cells come ready: whoever builds a row decides what is a link. */
function table(headers: string[], rows: string[][]): string {
	const line = (cells: string[]) => `| ${cells.map((cell) => cell || '-').join(' | ')} |`;
	return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
}

export function reportNote({ period, by, items, decisions, spending, history }: ReportData, csvPath: string): string {
	const section = (title: string, content: string) => `## ${title}\n\n${content}`;
	const count = (matches: (item: ReportItem) => boolean) => items.filter(matches).length;
	const inUse = items.filter(({ standing }) => standing !== 'retired');
	const total = spending.reduce((sum, { costUsd }) => sum + costUsd, 0);
	const unpriced = spending.reduce((sum, model) => sum + model.unpriced, 0);
	const decisionTable = (kinds: Array<Decision['kind']>) => {
		const rows = decisions
			.filter(({ kind }) => kinds.includes(kind))
			.map((one) => [
				one.at.slice(0, 16),
				one.notePath ? noteLink(one.notePath) : '',
				one.kind ? t(`report.kind.${one.kind}`) : '',
				plain(one.by),
				plain([one.newValue, one.reason].filter(Boolean).join(' - ')) + (one.isIntact ? '' : ` **${t('report.altered')}**`),
			]);
		if (rows.length === 0) return t('report.nothing');
		return table([t('report.when'), t('report.note'), t('report.decision'), t('report.who'), t('report.details')], rows);
	};
	const risks = [...RISKS].reverse();
	const summary = table(
		[t('rec.risk'), t('report.total'), t('report.approved'), t('report.notApproved'), t('report.testPassed')],
		[...risks, undefined].map((risk) => {
			const those = inUse.filter(({ record }) => record?.risk === risk);
			const approved = those.filter(isApproved).length;
			const passed = those.filter(({ test }) => test === 'passed').length;
			return [t(risk ? `rec.risk.${risk}` : 'rec.riskUnknown'), String(those.length), String(approved), String(those.length - approved), String(passed)];
		})
	);
	const facts = [
		t('report.inUse', { count: inUse.length }),
		t('report.retired', { count: items.length - inUse.length }),
		t('report.incomplete', { count: count(({ record, standing }) => standing !== 'retired' && !record?.isComplete) }),
		t('report.outdated', { count: count(({ standing }) => standing === 'changed' || standing === 'expired') }),
	];
	const expiring = items.filter((item) => item.isExpiring);
	const problems = [...history.altered, ...history.afterMissing];
	return [
		`# ${t('report.title')}`,
		`${t('report.period', { ...period })}  \n${t('report.made', { date: dateTimeText(new Date()).slice(0, 16), by: plain(by) || '-' })}  \n${t('report.csv', { path: plain(csvPath) })}`,
		section(t('report.summary'), `${facts.map((fact) => `- ${fact}`).join('\n')}\n\n${summary}`),
		section(
			t('panel.expiring'),
			expiring.length === 0
				? t('report.nothing')
				: table([t('report.note'), t('rec.risk'), t('rec.status')], expiring.map((item) => [noteLink(item.file.path), riskName(item), plain(standingName(item))]))
		),
		section(t('report.approvals'), decisionTable(['approval'])),
		section(t('report.exceptions'), decisionTable(['exception'])),
		section(t('report.blocks'), decisionTable(['block'])),
		section(t('report.otherDecisions'), decisionTable(['status', 'risk', 'rules'])),
		section(
			t('report.spending'),
			[
				spending.length === 0
					? t('report.nothing')
					: table(
							[t('model.model'), t('report.calls'), t('report.cost')],
							spending.map(({ name, calls, costUsd, unpriced: unknown }) => [
								plain(name), String(calls), unknown > 0 && costUsd === 0 ? t('report.unknownCost') : money(costUsd),
							])
						),
				`${t('report.spendingTotal', { cost: money(total) })} ${t('report.spendingNote')}`,
				...(unpriced > 0 ? [t('report.unpriced', { count: unpriced })] : []),
			].join('\n\n')
		),
		section(
			t('report.inventory'),
			items.length === 0
				? t('report.nothing')
				: table(
						[t('report.note'), t('report.type'), t('rec.owner'), t('rec.purpose'), t('rec.data'), t('rec.risk'), t('rec.status'), t('report.test')],
						items.map((item) => [
							noteLink(item.file.path), typeName(item.type), plain(item.record?.owner ?? ''), plain(item.record?.purpose ?? ''),
							dataNames(item), riskName(item), plain(standingName(item)), testName(item),
						])
					)
		),
		section(
			t('report.history'),
			problems.length === 0
				? t(history.count > 0 ? 'history.clean' : 'history.empty', { count: history.count })
				: [
						...(history.altered.length > 0 ? [t('history.altered'), history.altered.map(({ path }) => `- ${noteLink(path).replace('\\|', '|')}`).join('\n')] : []),
						...(history.afterMissing.length > 0 ? [t('history.missing'), history.afterMissing.map(({ path }) => `- ${noteLink(path).replace('\\|', '|')}`).join('\n')] : []),
					].join('\n\n')
		),
		section(t('report.limits'), [t('report.limitName'), t('report.limitHistory'), t('report.limitScope'), t('report.limitLaw')].map((text) => `- ${text}`).join('\n')),
	].join('\n\n') + '\n';
}
