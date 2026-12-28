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
import { readNote } from '../storage/readNote';
import type { VaultStorage } from '../storage/vaultStorage';
import { detectTraits } from './detect';
import { GovernanceModal } from './GovernanceModal';
import { License } from './licenseKey';
import { generateInventoryBase, inventoryFileName, inventoryPath } from './inventoryBase';
import { readRecord, writeRecord } from './record';
import type { RecordDraft } from './record';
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

export interface GovernanceDeps {
	app: App;
	/** Getter: created after this class. */
	getVaultStorage: () => VaultStorage;
	/** Offers to remove the files of a note that was just retired. */
	syncNote: (file: TFile) => Promise<void>;
	refreshPanel: () => void;
	/** Getter, not value: the settings object is replaced when it is loaded. */
	getSettings: () => GovernanceSettings;
	saveSettings: (settings: GovernanceSettings) => Promise<void>;
}

export class Governance implements Gate {
	private license?: License;

	constructor(
		private deps: GovernanceDeps,
		readonly seller: LicenseSeller | undefined = defaultSeller
	) {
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
		return Promise.all(
			items.map(async (item) => (isGoverned(item.type) ? { ...item, record: await this.summaryOf(item.file) } : item))
		);
	}

	private async summaryOf(file: TFile): Promise<RecordSummary | undefined> {
		try {
			const { frontmatter, body } = readNote(await this.deps.app.vault.cachedRead(file));
			const { risk, status, isComplete } = readRecord(frontmatter, detectTraits(frontmatter, body));
			const isRetired = status === 'retired';
			const isIncomplete = !isRetired && !isComplete;
			const parts = [t(risk ? `rec.risk.${risk}` : 'rec.riskUnknown'), t(`rec.status.${status}`)];
			const label = isIncomplete ? t('panel.record') : parts.join(' · ');
			return { label, hint: t('cmd.record'), isIncomplete, isRetired };
		} catch {
			// The panel already says that the note cannot be read.
			return undefined;
		}
	}

	async openRecord(file: TFile): Promise<void> {
		if (!this.isActive) {
			new Notice(t('gov.configureLocked'));
			return;
		}
		const { app } = this.deps;
		const { frontmatter, body } = readNote(await app.vault.read(file));
		if (!isGoverned(frontmatter.type)) {
			new Notice(t('rec.wrongType'));
			return;
		}
		const detected = detectTraits(frontmatter, body);
		const record = readRecord(frontmatter, detected);
		const draft = { ...record, owner: record.owner || approverName(app) };
		new RecordModal(app, file.basename, draft, detected, (next) => {
			this.saveRecord(file, next, record.status !== 'retired' && next.status === 'retired').catch((error) =>
				new Notice(t('action.failed', { error: errorText(error) }))
			);
		}).open();
	}

	private async saveRecord(file: TFile, draft: RecordDraft, isRetiring: boolean): Promise<void> {
		const { getVaultStorage, syncNote, refreshPanel } = this.deps;
		let type: unknown;
		await getVaultStorage().updateFrontMatter(file, (frontmatter) => {
			type = frontmatter.type;
			writeRecord(frontmatter, draft);
		});
		new Notice(t('rec.saved', { note: file.basename }));
		await this.shipInventory();
		// A prompt has no files outside, and there are none to reach on a phone.
		if (isRetiring && type !== 'prompt' && Platform.isDesktopApp) await syncNote(file);
		else refreshPanel();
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
			new Notice(t('action.failed', { error: errorText(error) }));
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
		const form = { settings: { ...getSettings() }, approver: approverName(app) };
		new GovernanceModal(app, form, ({ settings, approver }) => {
			saveApproverName(app, approver);
			saveSettings(settings)
				.then(() => {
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
}
