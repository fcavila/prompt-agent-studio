/**
 * The history of decisions: one note each, so two computers syncing the same
 * vault never write the same file. Each one has a seal, a fingerprint of its
 * content and of the seals that came before it. Changing a note breaks its
 * seal, and removing one leaves a hole for the next.
 *
 * It reveals careless changes; it does not prevent them. Whoever rewrites
 * every note, or removes the last ones, may not be noticed.
 *
 * The path of the note a decision is about is left out of the seal: it changes
 * when that note is renamed.
 */

import type { App, TFile } from 'obsidian';
import { decisionsFolder, noteLanguage } from '../storage/paths';
import { propertyName, readProperty } from '../storage/properties';
import type { PropertyKey } from '../storage/properties';
import { readNote } from '../storage/readNote';
import type { VaultStorage } from '../storage/vaultStorage';
import { hashContent } from '../sync/claudeCodeSync';
import { dateText, dateTimeText } from './dates';

const KINDS = {
	approval: { en: 'approval', pt: 'aprovação' },
	exception: { en: 'exception', pt: 'exceção' },
	status: { en: 'status', pt: 'situação' },
	risk: { en: 'risk', pt: 'risco' },
	rules: { en: 'rules', pt: 'regras' },
	block: { en: 'block', pt: 'bloqueio' },
} as const;
export type DecisionKind = keyof typeof KINDS;

/** What the seal covers, in this order. Adding one at the end would break every seal already written. */
const SEALED = [
	'govDecision', 'govAt', 'govBy', 'govReason', 'govNewValue', 'govRisk', 'govValidUntil', 'govFingerprint', 'govVersion', 'govTest', 'govPrevious',
] as const satisfies readonly PropertyKey[];

export interface NewDecision {
	kind: DecisionKind;
	/** Absent for a change in the rules, which are about every note. */
	note?: TFile;
	by: string;
	reason?: string;
	newValue?: string;
	risk?: string;
	validUntil?: string;
	fingerprint?: string;
	version?: number;
	test?: string;
	/** For whoever opens the note. */
	text: string;
}

export interface Decision {
	file: TFile;
	kind?: DecisionKind;
	notePath: string;
	at: string;
	by: string;
	reason: string;
	newValue: string;
	validUntil: string;
	fingerprint: string;
	version: number;
	previous: string[];
	seal: string;
	/** The note is as it was written. */
	isIntact: boolean;
}

/** Obsidian may format a value again without changing it. */
function plain(value: unknown): string | string[] {
	if (Array.isArray(value)) return value.map((item) => String(item).trim());
	if (typeof value === 'number') return String(value);
	return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}
const textOf = (value: unknown): string => [plain(value)].flat().join(', ');
const listOf = (value: unknown): string[] => [plain(value)].flat().filter(Boolean);

function sealOf(frontmatter: Record<string, unknown>, body: string): string {
	const values = SEALED.map((key) => (key === 'govPrevious' ? listOf : textOf)(readProperty(frontmatter, key)));
	return hashContent(JSON.stringify([...values, textOf(body)])).slice(0, 32);
}

export interface HistoryCheck {
	count: number;
	/** Changed after they were written, or that cannot be read. */
	altered: TFile[];
	/** Decisions right after one that is gone. */
	afterMissing: TFile[];
}

export class DecisionLog {
	private queue: Promise<unknown> = Promise.resolve();
	private reading?: Promise<Map<string, Decision>>;
	/** Read again only when the file changed. */
	private cache = new Map<string, { mtime: number; size: number; decision: Decision }>();

	constructor(
		private app: App,
		private getVaultStorage: () => VaultStorage
	) {}

	/** One at a time: each has to know the one before it. `oncePerDay`: not again while the same one is there. */
	add(decision: NewDecision, oncePerDay = false): Promise<void> {
		const writing = this.queue.then(async () => {
			if (oncePerDay && (await this.hasToday(decision))) return;
			await this.write(decision);
		});
		this.queue = writing.catch(() => undefined);
		return writing;
	}

	private async hasToday({ kind, note, newValue }: NewDecision): Promise<boolean> {
		const today = dateText(new Date());
		return (await this.read()).known.some(
			(known) => known.kind === kind && known.notePath === note?.path && known.newValue === textOf(newValue) && known.at.startsWith(today)
		);
	}

	private async write({ kind, note, by, reason, newValue, risk, validUntil, fingerprint, version, test, text }: NewDecision): Promise<void> {
		const { known } = await this.read();
		const referred = new Set(known.flatMap(({ previous }) => previous));
		// Usually one. Two when another computer decided something at the same time: this one joins them again.
		const previous = [...new Set(known.map(({ seal }) => seal))].filter((seal) => seal && !referred.has(seal)).sort();
		const now = new Date();
		const word = KINDS[kind][noteLanguage()];
		const values: Array<[PropertyKey, unknown]> = [
			['govDecision', word],
			['govNote', note?.path],
			['govAt', dateTimeText(now)],
			['govBy', by],
			['govReason', reason],
			['govNewValue', newValue],
			['govRisk', risk],
			['govValidUntil', validUntil],
			['govTest', test],
			['govVersion', version],
			['govFingerprint', fingerprint],
			['govPrevious', previous],
		];
		const frontmatter: Record<string, unknown> = { type: 'decision' };
		for (const [key, value] of values) if (value !== undefined && value !== '') frontmatter[propertyName(key)] = value;
		const body = `\n${text.trim()}\n`;
		frontmatter[propertyName('govSeal')] = sealOf(frontmatter, body);

		const stamp = dateTimeText(now).replace(/:/g, '');
		const base = [stamp, note?.basename.slice(0, 80), word].filter(Boolean).join(' ');
		let name = base;
		for (let n = 2; this.app.vault.getAbstractFileByPath(`${decisionsFolder()}/${name}.md`); n++) name = `${base} ${n}`;
		await this.getVaultStorage().createNote(decisionsFolder(), name, body, () => frontmatter);
	}

	/** `unreadable`: files in the history that are not valid notes any more. */
	private async read(): Promise<{ known: Decision[]; unreadable: TFile[] }> {
		const { vault, metadataCache } = this.app;
		const known: Decision[] = [];
		const unreadable: TFile[] = [];
		for (const file of vault.getMarkdownFiles()) {
			// By folder too: Obsidian may not have indexed the one written a moment ago.
			const isCandidate = metadataCache.getFileCache(file)?.frontmatter?.type === 'decision' || file.path.startsWith(`${decisionsFolder()}/`);
			if (!isCandidate) continue;
			const { mtime, size } = file.stat;
			const cached = this.cache.get(file.path);
			if (cached && cached.mtime === mtime && cached.size === size) {
				known.push({ ...cached.decision, file });
				continue;
			}
			try {
				const { frontmatter, body } = readNote(await vault.cachedRead(file));
				if (frontmatter.type !== 'decision') continue;
				const read = (key: PropertyKey) => textOf(readProperty(frontmatter, key));
				const seal = read('govSeal');
				const word = read('govDecision');
				const decision: Decision = {
					file,
					kind: (Object.keys(KINDS) as DecisionKind[]).find((kind) => KINDS[kind].en === word || KINDS[kind].pt === word),
					notePath: read('govNote'),
					at: read('govAt'),
					by: read('govBy'),
					reason: read('govReason'),
					newValue: read('govNewValue'),
					validUntil: read('govValidUntil'),
					fingerprint: read('govFingerprint'),
					version: Number(read('govVersion')),
					previous: listOf(readProperty(frontmatter, 'govPrevious')),
					seal,
					isIntact: seal !== '' && seal === sealOf(frontmatter, body),
				};
				this.cache.set(file.path, { mtime, size, decision });
				known.push(decision);
			} catch {
				unreadable.push(file);
			}
		}
		return { known, unreadable };
	}

	/** The last decision about the approval of each note, by path. One that was changed by hand does not count. */
	standing(): Promise<Map<string, Decision>> {
		// The panel asks for every note at the same time: they share one reading.
		this.reading ??= this.readStanding().finally(() => {
			this.reading = undefined;
		});
		return this.reading;
	}

	private async readStanding(): Promise<Map<string, Decision>> {
		const latest = new Map<string, Decision>();
		for (const decision of (await this.read()).known) {
			const { kind, notePath, isIntact } = decision;
			if (!isIntact || !notePath || (kind !== 'approval' && kind !== 'exception' && kind !== 'status')) continue;
			const other = latest.get(notePath);
			if (!other || isLater(decision, other)) latest.set(notePath, decision);
		}
		return latest;
	}

	async list(): Promise<Decision[]> {
		return (await this.read()).known;
	}

	async check(): Promise<HistoryCheck> {
		const { known, unreadable } = await this.read();
		const seals = new Set(known.map(({ seal }) => seal));
		return {
			count: known.length + unreadable.length,
			altered: [...unreadable, ...known.filter(({ isIntact }) => !isIntact).map(({ file }) => file)],
			afterMissing: known.filter(({ previous }) => previous.some((seal) => !seals.has(seal))).map(({ file }) => file),
		};
	}
}

function isLater(a: Decision, b: Decision): boolean {
	return a.at === b.at ? a.previous.includes(b.seal) : a.at > b.at;
}
