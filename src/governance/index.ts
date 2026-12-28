/**
 * Everything the rest of the plugin may use from the governance module. This
 * folder has its own license (see `LICENSE` here): code outside it only
 * imports from this file.
 */

import { Notice, Platform, TFile } from 'obsidian';
import type { App } from 'obsidian';
import type { Gate, Retirement } from '../gate';
import { errorText, t } from '../i18n';
import type { LibraryItem, RecordSummary } from '../library/library';
import { rootFolder } from '../storage/paths';
import type { VaultStorage } from '../storage/vaultStorage';
import { TestIndex } from '../evals/testState';
import { readModelChoice, writeModelChoice } from '../runs/modelChoice';
import type { OpenModelModal } from '../runs/modelChoice';
import type { PluginSettings } from '../settings/settingsSchema';
import { writeProperty } from '../storage/properties';
import { describeState, listSnapshots, saveSnapshot } from '../versions/snapshots';
import { isExpiring, readContent, readSubject, standingOf } from './approval';
import type { Standing, Subject } from './approval';
import { ApprovalModal } from './ApprovalModal';
import { daysFromNow } from './dates';
import { DecisionLog } from './decisions';
import type { Decision } from './decisions';
import { GovernanceModal } from './GovernanceModal';
import { HistoryCheckModal } from './HistoryCheckModal';
import { License } from './licenseKey';
import { generateInventoryBase, inventoryFileName, inventoryPath } from './inventoryBase';
import { RISKS, readRecord, riskOf, wordOf, writeRecord } from './record';
import type { GovernanceRecord, RecordDraft, Risk } from './record';
import { RecordModal } from './RecordModal';
import type { LicenseSeller } from './seller';
import { approverName, readGovernanceSettings, saveApproverName } from './settings';
import type { GovernanceSettings } from './settings';
import { renderGovernanceSection } from './settingsSection';
import { simulatedSeller } from './simulatedSeller';

export { readGovernanceSettings };
export type { GovernanceSettings, LicenseSeller };

/** Replaced at build time: true only in a test build. */
declare const SIMULATED_LICENSE: boolean;

/** Undefined while there is no store: the module then does not appear at all. */
const defaultSeller: LicenseSeller | undefined = SIMULATED_LICENSE ? simulatedSeller : undefined;

/** Tests, runs and versions have no record of their own. */
const GOVERNED = ['prompt', 'agent', 'skill', 'instructions'];
const isGoverned = (type: unknown): boolean => typeof type === 'string' && GOVERNED.includes(type);

const showFailure = (error: unknown): void => void new Notice(t('action.failed', { error: errorText(error) }), 0);

export interface GovernanceDeps {
	app: App;
	/** Getter: created after this class. */
	getVaultStorage: () => VaultStorage;
	/** Offers to remove the files of a note that was just retired. */
	syncNote: (file: TFile) => Promise<void>;
	refreshPanel: () => void;
	getPluginSettings: () => PluginSettings;
	pickModel: OpenModelModal;
	/** Getter, not value: the settings object is replaced when it is loaded. */
	getSettings: () => GovernanceSettings;
	saveSettings: (settings: GovernanceSettings) => Promise<void>;
}

export class Governance implements Gate {
	private license?: License;
	private log: DecisionLog;

	constructor(
		private deps: GovernanceDeps,
		readonly seller: LicenseSeller | undefined = defaultSeller
	) {
		this.log = new DecisionLog(deps.app, deps.getVaultStorage);
		if (seller) this.license = new License(deps.app, seller);
	}

	/** A working license on this device. */
	get isLicensed(): boolean {
		return this.license?.status() === 'active';
	}

	get isEnabled(): boolean {
		return this.deps.getSettings().enabled;
	}

	/** Licensed and on. Everything the module does depends on it. */
	get isActive(): boolean {
		return this.isEnabled && this.isLicensed;
	}

	retirementOf(frontmatter: Record<string, unknown>): Retirement | undefined {
		const status = this.license?.status() ?? 'none';
		if (!this.isEnabled || status === 'none' || !isGoverned(frontmatter.type)) return undefined;
		if (readRecord(frontmatter).status !== 'retired') return undefined;
		return status === 'active' ? 'block' : 'warn';
	}

	/** Adds each item's record to what the panel shows. */
	async describeItems(items: LibraryItem[]): Promise<LibraryItem[]> {
		if (!this.isActive) return items;
		const decisions = await this.log.standing();
		return Promise.all(
			items.map(async (item) =>
				isGoverned(item.type) ? { ...item, record: await this.summaryOf(item.file, decisions.get(item.file.path)) } : item
			)
		);
	}

	private async summaryOf(file: TFile, last: Decision | undefined): Promise<RecordSummary | undefined> {
		try {
			const { record } = await readSubject(this.deps.app, file);
			const standing = await standingOf(this.deps.app, file, record, last);
			const state =
				standing === 'retired' ? 'retired'
				: !record.isComplete ? 'incomplete'
				: standing === 'changed' || standing === 'expired' ? 'outdated'
				: standing === 'approved' ? 'approved'
				: 'recorded';
			const { risk } = record;
			const parts = [t(risk ? `rec.risk.${risk}` : 'rec.riskUnknown'), t(`rec.standing.${standing}`, { date: last?.validUntil ?? '' })];
			const label = state === 'incomplete' ? t('panel.record') : parts.join(' · ');
			return { label, hint: t('cmd.record'), state, isExpiring: isExpiring(standing, last) };
		} catch {
			// The panel already says that the note cannot be read.
			return undefined;
		}
	}

	/** What the module knows about a note, or undefined, after telling why, when there is nothing to know. */
	private async subjectOf(file: TFile): Promise<(Subject & { standing: Standing; last?: Decision }) | undefined> {
		if (!this.isActive) {
			new Notice(t('gov.configureLocked'));
			return undefined;
		}
		const { app } = this.deps;
		const subject = await readSubject(app, file);
		if (!isGoverned(subject.frontmatter.type)) {
			new Notice(t('rec.wrongType'));
			return undefined;
		}
		const last = (await this.log.standing()).get(file.path);
		return { ...subject, last, standing: await standingOf(app, file, subject.record, last) };
	}

	async openRecord(file: TFile): Promise<void> {
		const subject = await this.subjectOf(file);
		if (!subject) return;
		const { app } = this.deps;
		const { record, detected, standing } = subject;
		// "Approved" that the history does not confirm is not an approval to keep.
		const before = { ...record, status: standing === 'review' ? standing : record.status };
		const draft = { ...before, owner: record.owner || approverName(app) };
		new RecordModal(app, file.basename, draft, detected, (next) => {
			this.saveRecord(file, before, next).catch(showFailure);
		}).open();
	}

	private async saveRecord(file: TFile, before: GovernanceRecord, next: RecordDraft): Promise<void> {
		const { app, getVaultStorage, syncNote, refreshPanel } = this.deps;
		let type: unknown;
		await getVaultStorage().updateFrontMatter(file, (frontmatter) => {
			type = frontmatter.type;
			writeRecord(frontmatter, next);
		});
		new Notice(t('rec.saved', { note: file.basename }));

		const by = approverName(app);
		const risk = next.data.length > 0 ? (next.chosenRisk ?? riskOf(next)) : undefined;
		// The first classification is only a decision when it goes against the calculated one.
		if (risk && risk !== before.risk && (before.risk || next.chosenRisk)) {
			const from = t(before.risk ? `rec.risk.${before.risk}` : 'rec.riskUnknown');
			await this.log.add({
				kind: 'risk', note: file, by, reason: next.riskReason, newValue: wordOf('risk', risk),
				text: t('decision.risk', { note: file.basename, from, to: t(`rec.risk.${risk}`) }),
			});
		}
		if (next.status !== before.status) {
			const [from, to] = [t(`rec.status.${before.status}`), t(`rec.status.${next.status}`)];
			await this.log.add({
				kind: 'status', note: file, by, newValue: wordOf('status', next.status),
				text: t('decision.status', { note: file.basename, from, to }),
			});
		}
		await this.shipInventory();
		// A prompt has no files outside, and there are none to reach on a phone.
		const isRetiring = next.status === 'retired' && before.status !== 'retired';
		if (isRetiring && type !== 'prompt' && Platform.isDesktopApp) await syncNote(file);
		else refreshPanel();
	}

	/** Shows what is about to be approved, and what is missing for it. */
	async openApproval(file: TFile): Promise<void> {
		const subject = await this.subjectOf(file);
		if (!subject) return;
		const { app, getPluginSettings, getVaultStorage, pickModel } = this.deps;
		const { record, frontmatter, last } = subject;
		const { risk } = record;
		if (record.status === 'retired') {
			new Notice(t('approve.retired'));
			return;
		}
		if (!record.isComplete || !risk) {
			new Notice(t('approve.incomplete'));
			await this.openRecord(file);
			return;
		}
		if (frontmatter.type === 'prompt' && !readModelChoice(frontmatter, getPluginSettings())) {
			// The first run would write the model in the note, and that would end the approval.
			new Notice(t('approve.pickModel'));
			const choice = await pickModel();
			if (!choice) return;
			await getVaultStorage().updateFrontMatter(file, (fm) => writeModelChoice(fm, choice));
		}

		const content = await readContent(app, file, record);
		const problem = content.text ? content.problems.join('\n') : t('version.empty');
		if (problem) {
			new Notice(`Prompt and Agent Studio: ${problem}`, 0);
			return;
		}
		const test = await new TestIndex(app, getPluginSettings()).stateOf(file);
		const testText = t(test ? `test.${test}` : 'approve.noTest');
		const isException = risk === 'high' && test !== 'passed';
		const validUntil = daysFromNow(this.deps.getSettings().validityDays[risk]);
		const wasApproved = last !== undefined && last.kind !== 'status';
		const version = wasApproved ? (await listSnapshots(app, file.path)).find(({ number }) => number === last.version) : undefined;
		const facts = [
			t(`rec.risk.${risk}`) + (record.chosenRisk ? ` (${record.riskReason})` : ''),
			`${t('rec.owner')}: ${record.owner}`,
			`${t('rec.purpose')}: ${record.purpose}`,
			`${t('rec.data')}: ${record.data.map((id) => t(`rec.data.${id}`)).join(', ')}`,
			testText,
			...(content.linked.length > 0 ? [t('approve.linked', { notes: content.linked.join(', ') })] : []),
			t('approve.until', { date: validUntil }),
		];
		const warnings = isException ? [t('approve.needsTest')] : risk === 'medium' && test !== 'passed' ? [t('approve.noTestWarning')] : [];
		const request = {
			noteName: file.basename, facts, warnings, isException, by: approverName(app),
			before: version && describeState(version), after: content.text,
		};
		new ApprovalModal(app, request, (by, reason) => {
			const decision = { by, reason, risk, validUntil, isException, testText, fingerprint: content.fingerprint };
			this.approve(file, decision).catch(showFailure);
		}).open();
	}

	private async approve(
		file: TFile,
		seen: { by: string; reason: string; risk: Risk; validUntil: string; isException: boolean; testText: string; fingerprint: string }
	): Promise<void> {
		const { app, getVaultStorage, refreshPanel } = this.deps;
		const vaultStorage = getVaultStorage();
		const isSame = async () => (await readContent(app, file, (await readSubject(app, file)).record)).fingerprint === seen.fingerprint;
		if (!this.isActive || !(await isSame())) {
			new Notice(t('approve.changedMeanwhile'), 0);
			return;
		}
		const { number } = await saveSnapshot({ app, vaultStorage }, file, t('approve.versionReason'));
		const { by, reason, risk, validUntil, testText, fingerprint, isException } = seen;
		const params = { note: file.basename, version: number, risk: t(`rec.risk.${risk}`), date: validUntil, test: testText };
		await this.log.add({
			kind: isException ? 'exception' : 'approval', note: file, by, reason, risk: wordOf('risk', risk), validUntil,
			fingerprint, version: number, test: testText, text: t(isException ? 'decision.exception' : 'decision.approval', params),
		});
		await vaultStorage.updateFrontMatter(file, (frontmatter) => {
			writeProperty(frontmatter, 'govStatus', wordOf('status', 'approved'));
			writeProperty(frontmatter, 'govValidUntil', validUntil);
		});
		new Notice(t('approve.done', { note: file.basename, date: validUntil }));
		refreshPanel();
	}

	async checkHistory(): Promise<void> {
		try {
			new HistoryCheckModal(this.deps.app, await this.log.check()).open();
		} catch (error) {
			showFailure(error);
		}
	}

	/** Once per vault, and never over an existing file. */
	private async shipInventory(): Promise<void> {
		const settings = this.deps.getSettings();
		if (settings.inventoryShipped) return;
		await this.createInventory();
		await this.deps.saveSettings({ ...settings, inventoryShipped: true });
	}

	private async createInventory(): Promise<void> {
		const { app, getVaultStorage } = this.deps;
		if (await app.vault.adapter.exists(inventoryPath())) return;
		await getVaultStorage().createFile(rootFolder(), inventoryFileName(), generateInventoryBase());
	}

	/** Asked for by the user, so a deleted one is created again. */
	async openInventory(): Promise<void> {
		const { app } = this.deps;
		try {
			await this.createInventory();
			const file = app.vault.getAbstractFileByPath(inventoryPath());
			if (file instanceof TFile) await app.workspace.getLeaf(false).openFile(file);
		} catch (error) {
			showFailure(error);
		}
	}

	/** Asks the store when a day has passed. Never throws: it runs in the background. */
	async refresh(): Promise<void> {
		try {
			await this.license?.refresh();
		} catch (error) {
			console.error('Prompt and Agent Studio: could not check the governance license', error);
		}
	}

	renderSettings(containerEl: HTMLElement, redraw: () => void): void {
		if (this.license) renderGovernanceSection(containerEl, this, this.license, redraw);
	}

	/** Checked here too: the button is not the only way in, and the license may end with the settings open. */
	openForm(onSaved: () => void = () => undefined): void {
		if (!this.isLicensed) {
			new Notice(t('gov.configureLocked'));
			return;
		}
		const { app, getSettings, saveSettings } = this.deps;
		const before = getSettings();
		const form = { settings: { ...before, validityDays: { ...before.validityDays } }, approver: approverName(app) };
		new GovernanceModal(app, form, ({ settings, approver }) => {
			saveApproverName(app, approver);
			saveSettings(settings)
				.then(async () => {
					await this.recordRules(before, settings, approver);
					new Notice(t(settings.enabled ? 'gov.savedOn' : 'gov.savedOff'));
					onSaved();
					this.deps.refreshPanel();
				})
				.catch((error) => {
					console.error('Prompt and Agent Studio: could not save the governance settings', error);
					new Notice(t('gov.saveFailed'));
				});
		}).open();
	}

	private async recordRules(before: GovernanceSettings, after: GovernanceSettings, by: string): Promise<void> {
		const describe = ({ enabled, validityDays }: GovernanceSettings) => [
			t(enabled ? 'gov.configureOn' : 'gov.configureOff'),
			...RISKS.map((risk) => t('decision.validity', { risk: t(`rec.risk.${risk}`), days: validityDays[risk] })),
		];
		const old = describe(before);
		const changed = describe(after).filter((line, index) => line !== old[index]);
		if (changed.length === 0) return;
		await this.log.add({ kind: 'rules', by, newValue: changed.join(' '), text: `${t('decision.rules')}\n\n${changed.map((line) => `- ${line}`).join('\n')}` });
	}
}
