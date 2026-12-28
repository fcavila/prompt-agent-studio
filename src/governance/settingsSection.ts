/** The governance section of the settings tab: the license, and the button that opens the form. */

import { Notice } from 'obsidian';
import type { Setting } from 'obsidian';
import { errorText, t } from '../i18n';
import type { MessageKey } from '../i18n';
import { introRow } from '../settings/rows';
import type { SettingsRow, SettingsSection } from '../settings/rows';
import type { Governance } from './index';
import type { ActivationProblem, License } from './licenseKey';

export function governanceSection(governance: Governance, license: License, redraw: () => void): SettingsSection {
	const isActive = license.status() === 'active';
	const items: SettingsRow[] = [
		introRow(t('gov.sectionDesc')),
		{ name: t('gov.license'), desc: describe(license), render: (row) => renderLicense(row, governance, license, redraw) },
		{
			name: t('gov.configure'),
			desc: t(isActive ? (governance.isEnabled ? 'gov.configureOn' : 'gov.configureOff') : 'gov.configureLocked'),
			render: (row) => {
				row.addButton((btn) =>
					btn
						.setButtonText(t('gov.configure'))
						.setDisabled(!isActive)
						.onClick(() => governance.openForm(redraw))
				);
			},
		},
	];
	// With a license, they are in the form.
	if (!isActive && governance.hasDataRules) items.push(rulesRow(governance, redraw));
	return { type: 'group', heading: t('gov.heading'), items };
}

function renderLicense(row: Setting, governance: Governance, license: License, redraw: () => void): void {
	const { seller } = governance;
	const status = license.status();
	const isActive = status === 'active';
	if (seller?.testKeys) {
		row.descEl.createEl('p', { cls: 'studio-warning', text: t('gov.simulated', { keys: seller.testKeys.join(', ') }) });
	}
	const run = async (work: () => Promise<void>): Promise<void> => {
		await work();
		redraw();
	};
	if (!isActive) {
		let typed = '';
		let email = '';
		row.addText((text) => {
			text.inputEl.type = 'password';
			text.setPlaceholder(t(seller?.asksEmail ? 'gov.codePlaceholder' : 'gov.licensePlaceholder')).onChange((value) => {
				typed = value;
			});
		});
		if (seller?.asksEmail) {
			row.addText((text) => {
				text.inputEl.type = 'email';
				text.setPlaceholder(t('gov.emailPlaceholder')).onChange((value) => {
					email = value;
				});
			});
		}
		row.addButton((btn) =>
			btn.setButtonText(t('gov.activate')).onClick(async () => {
				btn.setDisabled(true);
				const problem = await license.activate(typed, email);
				new Notice(t(messageOf(problem, seller?.asksEmail)));
				btn.setDisabled(false);
				// After a problem, what was typed stays there to be corrected.
				if (!problem) redraw();
			})
		);
		const { buyUrl } = seller ?? {};
		if (buyUrl) {
			row.addButton((btn) =>
				btn.setButtonText(t(status === 'none' ? 'gov.buy' : 'gov.renew')).onClick(() => window.open(buyUrl))
			);
		}
	}
	if (!isActive && seller?.asksEmail) row.descEl.createEl('p', { cls: 'studio-hint', text: t('gov.whatIsSent') });
	if (status !== 'none') {
		row.addButton((btn) =>
			btn.setButtonText(t('gov.check')).onClick(async () => {
				btn.setDisabled(true);
				await run(async () => {
					new Notice(t((await license.refresh(true)) ? 'gov.checked' : 'gov.problem.unreachable'));
				});
			})
		);
		row.addButton((btn) =>
			btn.setButtonText(t('gov.remove')).onClick(async () => {
				btn.setDisabled(true);
				await run(async () => {
					new Notice(t((await license.remove()) ? 'gov.removed' : 'gov.removedOffline'));
				});
			})
		);
	}
}

function messageOf(problem: ActivationProblem | undefined, asksEmail = false): MessageKey {
	if (!problem) return 'gov.activated';
	return problem === 'invalid' && asksEmail ? 'gov.problem.code' : `gov.problem.${problem}`;
}

function rulesRow(governance: Governance, redraw: () => void): SettingsRow {
	return {
		name: t('gov.dataRules'),
		desc: t('gov.dataRulesEnded'),
		render: (row) => {
			row.addButton((btn) =>
				btn.setButtonText(t('gov.dataRulesTurnOff')).onClick(async () => {
					btn.setDisabled(true);
					try {
						await governance.turnDataRulesOff();
					} catch (error) {
						new Notice(t('action.failed', { error: errorText(error) }));
					}
					redraw();
				})
			);
		},
	};
}

function describe(license: License): string {
	const status = license.status();
	if (status !== 'active') return t(`gov.status.${status}`);
	const { kind, expiresAt } = license;
	if (expiresAt === undefined) return t('gov.status.forever');
	const date = new Date(expiresAt).toLocaleDateString();
	return t(kind === 'trial' ? 'gov.status.trial' : 'gov.status.active', { date });
}
