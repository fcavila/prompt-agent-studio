/**
 * Everything the rest of the plugin may use from the governance module. This
 * folder has its own license (see `LICENSE` here): code outside it only
 * imports from this file.
 */

import { Notice } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { GovernanceModal } from './GovernanceModal';
import { License } from './licenseKey';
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

export interface GovernanceDeps {
	app: App;
	/** Getter, not value: the settings object is replaced when it is loaded. */
	getSettings: () => GovernanceSettings;
	saveSettings: (settings: GovernanceSettings) => Promise<void>;
}

export class Governance {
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
				})
				.catch((error) => {
					console.error('Prompt and Agent Studio: could not save the governance settings', error);
					new Notice(t('gov.saveFailed'));
				});
		}).open();
	}
}
