/**
 * Everything the rest of the plugin may use from the governance module. This
 * folder has its own license (see `LICENSE` here): code outside it only
 * imports from this file.
 */

import { Notice, Platform, TFile } from 'obsidian';
import type { App } from 'obsidian';
import type { DataRules, Gate, Retirement, Verdict } from '../gate';
import { currentLanguage, errorText, t } from '../i18n';
import type { LibraryItem, RecordSummary } from '../library/library';
import { listProfiles, providerName } from '../providers/profiles';
import { reportsFolder, rootFolder } from '../storage/paths';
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
import { openRules } from './dataRules';
import { toCsv } from './csv';
import { dateText, daysFromNow } from './dates';
import { DecisionLog } from './decisions';
import type { Decision } from './decisions';
import { GovernanceModal } from './GovernanceModal';
import { HistoryCheckModal } from './HistoryCheckModal';
import { License } from './licenseKey';
import { generateInventoryBase, inventoryFileName, inventoryPath } from './inventoryBase';
import { DATA_TYPES, RISKS, readRecord, riskOf, wordOf, writeRecord } from './record';
import type { DataType, GovernanceRecord, RecordDraft, Risk } from './record';
import { RecordModal } from './RecordModal';
import { collectReport, reportNote, reportRows } from './report';
import type { Period } from './report';
import { ReportModal } from './ReportModal';
import type { LicenseSeller } from './seller';
import { createServerSeller, STORE } from './serverSeller';
import { approverName, readGovernanceSettings, saveApproverName } from './settings';
import type { GovernanceSettings } from './settings';
import type { SettingsSection } from '../settings/rows';
import { governanceSection } from './settingsSection';
import { simulatedSeller } from './simulatedSeller';

export { readGovernanceSettings };
export type { GovernanceSettings, LicenseSeller };

/** Replaced at build time: true only in a test build. */
declare const SIMULATED_LICENSE: boolean;

/** Undefined while there is no store: the module then does not appear at all. */
const defaultSeller: LicenseSeller | undefined = SIMULATED_LICENSE ? simulatedSeller : createServerSeller(STORE);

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
		if (seller) this.license = new License(deps.app, seller, deps.refreshPanel);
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

	async checkUse(file: TFile): Promise<Verdict | undefined> {
		const status = this.license?.status() ?? 'none';
		if (!this.isEnabled || status === 'none') return undefined;
		const { app, getSettings } = this.deps;
		const { frontmatter, record } = await readSubject(app, file);
		if (!isGoverned(frontmatter.type) || record.status === 'retired') return undefined;
		const { risk } = record;
		const level = risk ? getSettings().lock[risk] : 'warn';
		if (level === 'off') return undefined;
		if (!risk) return { level, message: t('gate.noRisk', { note: file.basename }) };
		// Only a note that says it is approved needs the history to tell.
		const last = record.status === 'approved' ? (await this.log.standing()).get(file.path) : undefined;
		const standing = await standingOf(app, file, record, last);
		if (standing === 'approved') return undefined;
		const params = {
			note: file.basename,
			risk: t(`rec.risk.${risk}`),
			standing: t(`rec.standing.${standing}`, { date: last?.validUntil ?? '' }),
		};
		if (level === 'warn') return { level, message: t('gate.notApproved', params) };
		// Nobody can approve without a license, so it must not hold the work back.
		if (status !== 'active') return { level: 'warn', message: `${t('gate.notApproved', params)} ${t('gate.lockEnded')}` };
		return { level, message: `${t('gate.notApproved', params)} ${t('gate.approveFirst')}` };
	}

	/** Goes on after the license ends: what it protects does not come back once sent. */
	get hasDataRules(): boolean {
		return this.isEnabled && this.deps.getSettings().dataRulesOn && (this.license?.status() ?? 'none') !== 'none';
	}

	async dataRules(sources: TFile[], texts: string[]): Promise<DataRules | undefined> {
		if (!this.hasDataRules) return undefined;
		return openRules(this.deps.app, this.deps.getSettings().dataRules, sources, texts);
	}

	async recordBlock(file: TFile, message: string): Promise<void> {
		try {
			await this.log.add({ kind: 'block', note: file, by: approverName(this.deps.app), newValue: message, text: message }, true);
		} catch (error) {
			// It stays blocked: only the record of it is missing.
			console.error('Prompt and Agent Studio: could not record a block', error);
		}
	}

	/** Possible without a license too, so nobody is stuck with rules that can no longer be edited. */
	async turnDataRulesOff(): Promise<void> {
		const { app, getSettings, saveSettings } = this.deps;
		const before = getSettings();
		const after = { ...before, dataRulesOn: false };
		await saveSettings(after);
		await this.recordRules(before, after, approverName(app));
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

	openReport(): void {
		new ReportModal(this.deps.app, (period) => {
			this.createReport(period).catch(showFailure);
		}).open();
	}

	private async createReport(period: Period): Promise<void> {
		const { app, getPluginSettings, getVaultStorage } = this.deps;
		if (!this.isActive) return;
		const data = await collectReport(app, getPluginSettings(), this.log, isGoverned, period, approverName(app));
		const folder = reportsFolder();
		const base = `${dateText(new Date())} ${t('report.fileName')}`;
		let name = base;
		// The note and its CSV always have the same name.
		const isTaken = () => ['md', 'csv'].some((extension) => app.vault.getAbstractFileByPath(`${folder}/${name}.${extension}`));
		for (let n = 2; isTaken(); n++) name = `${base} ${n}`;
		const vaultStorage = getVaultStorage();
		const csv = await vaultStorage.createFile(folder, `${name}.csv`, toCsv(reportRows(data), currentLanguage() === 'pt'));
		const note = await vaultStorage.createFile(folder, `${name}.md`, reportNote(data, csv.path));
		new Notice(t('report.done', { path: note.path }));
		await app.workspace.getLeaf(false).openFile(note);
	}

	/** Asks the store when a day has passed. Never throws: it runs in the background. */
	async refresh(): Promise<void> {
		try {
			await this.license?.refresh();
		} catch (error) {
			console.error('Prompt and Agent Studio: could not check the governance license', error);
		}
	}

	settingsSections(redraw: () => void): SettingsSection[] {
		return this.license ? [governanceSection(this, this.license, redraw)] : [];
	}

	/** Checked here too: the button is not the only way in, and the license may end with the settings open. */
	openForm(onSaved: () => void = () => undefined): void {
		if (!this.isLicensed) {
			new Notice(t('gov.configureLocked'));
			return;
		}
		const { app, getSettings, saveSettings, getPluginSettings } = this.deps;
		const before = getSettings();
		// Read again to get a copy the form can change.
		const form = { settings: readGovernanceSettings(before), approver: approverName(app) };
		new GovernanceModal(app, form, listProfiles(getPluginSettings().providers), ({ settings, approver }) => {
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
		const { providers } = this.deps.getPluginSettings();
		const allowedIn = ({ mode, allowed }: GovernanceSettings['dataRules'][DataType]) => {
			if (mode !== 'chosen') return t(`gov.rule.${mode}`);
			const names = Object.entries(allowed).map(([id, models]) => {
				const name = providerName(providers, id);
				return models.length > 0 ? `${name} (${models.join(', ')})` : name;
			});
			return names.length > 0 ? names.join('; ') : t('gov.rule.local');
		};
		const describe = ({ enabled, validityDays, lock, dataRulesOn, dataRules }: GovernanceSettings) => [
			t(enabled ? 'gov.configureOn' : 'gov.configureOff'),
			...RISKS.map((risk) => t('decision.validity', { risk: t(`rec.risk.${risk}`), days: validityDays[risk] })),
			...RISKS.map((risk) => t('decision.lock', { risk: t(`rec.risk.${risk}`), level: t(`gov.lock.${lock[risk]}`) })),
			t(dataRulesOn ? 'decision.dataRulesOn' : 'decision.dataRulesOff'),
			...DATA_TYPES.map((type) => t('decision.dataRule', { type: t(`rec.data.${type}`), allowed: allowedIn(dataRules[type]) })),
		];
		const old = describe(before);
		const changed = describe(after).filter((line, index) => line !== old[index]);
		if (changed.length === 0) return;
		await this.log.add({ kind: 'rules', by, newValue: changed.join(' '), text: `${t('decision.rules')}\n\n${changed.map((line) => `- ${line}`).join('\n')}` });
	}
}
