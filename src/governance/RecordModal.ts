/** The governance record of one note. The risk is calculated while the answers change; going against it needs a reason. */

import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { DATA_TYPES, RISKS, TRAITS, riskOf } from './record';
import type { RecordDraft, Risk, Status, Trait } from './record';

/** Approving is not a choice in a list; an approved item can only stay approved. */
const STATUSES = ['draft', 'review', 'retired'] as const satisfies readonly Status[];

export class RecordModal extends Modal {
	private riskEl!: HTMLElement;
	private reasonRow!: Setting;

	constructor(
		app: App,
		private noteName: string,
		private draft: RecordDraft,
		/** Allowed by the note's own settings: shown on, and cannot be turned off here. */
		private detected: readonly Trait[],
		private onSubmit: (draft: RecordDraft) => void
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, draft, detected } = this;
		contentEl.createEl('h2', { text: t('rec.heading', { note: this.noteName }) });
		this.text('owner', t('rec.owner'), t('rec.ownerDesc'));
		this.text('purpose', t('rec.purpose'), t('rec.purposeDesc'));

		new Setting(contentEl).setName(t('rec.data')).setDesc(t('rec.dataDesc')).setHeading();
		for (const id of DATA_TYPES) {
			this.toggle(t(`rec.data.${id}`), t(`rec.data.${id}Desc`), draft.data.includes(id), (on) => {
				draft.data = DATA_TYPES.filter((other) => (other === id ? on : draft.data.includes(other)));
			});
		}

		new Setting(contentEl).setName(t('rec.risk')).setDesc(t('rec.riskDesc')).setHeading();
		for (const id of TRAITS) {
			const isDetected = detected.includes(id);
			const note = isDetected ? t('rec.detected') : t(`rec.trait.${id}Desc`);
			this.toggle(
				t(`rec.trait.${id}`),
				note,
				isDetected || draft.traits.includes(id),
				(on) => {
					draft.traits = TRAITS.filter((other) => (other === id ? on : draft.traits.includes(other)));
				},
				isDetected
			);
		}
		this.riskEl = contentEl.createEl('p', { cls: 'studio-risk' });
		new Setting(contentEl).setName(t('rec.chosen')).addDropdown((dropdown) => {
			dropdown.addOption('', t('rec.chosenNone'));
			for (const id of RISKS) dropdown.addOption(id, t(`rec.risk.${id}`));
			dropdown.setValue(draft.chosenRisk ?? '').onChange((value) => {
				draft.chosenRisk = value ? (value as Risk) : undefined;
				this.update();
			});
		});
		this.reasonRow = this.text('riskReason', t('rec.reason'), t('rec.reasonDesc'));

		new Setting(contentEl)
			.setName(t('rec.status'))
			.setDesc(t('rec.statusDesc'))
			.addDropdown((dropdown) => {
				if (draft.status === 'approved') dropdown.addOption('approved', t('rec.status.approved'));
				for (const id of STATUSES) dropdown.addOption(id, t(`rec.status.${id}`));
				dropdown.setValue(draft.status).onChange((value) => {
					draft.status = value as Status;
				});
			});

		const problem = contentEl.createEl('p', { cls: 'studio-form-problem' });
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('ui.cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('ui.save'))
					.setCta()
					.onClick(() => {
						if (this.goesAgainst() && !draft.riskReason.trim()) {
							problem.setText(t('rec.reasonMissing'));
							return;
						}
						this.close();
						this.onSubmit({
							...draft,
							owner: draft.owner.trim(),
							purpose: draft.purpose.trim(),
							riskReason: draft.riskReason.trim(),
							chosenRisk: this.goesAgainst() ? draft.chosenRisk : undefined,
						});
					})
			);
		this.update();
	}

	private goesAgainst(): boolean {
		const { chosenRisk } = this.draft;
		return chosenRisk !== undefined && chosenRisk !== riskOf(this.draft);
	}

	private update(): void {
		const { data, traits } = this.draft;
		const risk = riskOf(this.draft);
		const reasons = [
			...traits.map((id) => t(`rec.trait.${id}`)),
			...data.filter((id) => id === 'personal' || id === 'confidential').map((id) => t(`rec.data.${id}`)),
		];
		const why = reasons.length > 0 ? reasons.join('; ') : t('rec.noReasons');
		this.riskEl.setText(data.length > 0 ? t('rec.result', { risk: t(`rec.risk.${risk}`), why }) : t('rec.resultPending'));
		this.reasonRow.settingEl.toggle(this.goesAgainst());
	}

	private text(key: 'owner' | 'purpose' | 'riskReason', name: string, hint: string): Setting {
		return new Setting(this.contentEl)
			.setName(name)
			.setDesc(hint)
			.addText((text) =>
				text.setValue(this.draft[key]).onChange((value) => {
					this.draft[key] = value;
				})
			);
	}

	private toggle(name: string, hint: string, isOn: boolean, onChange: (on: boolean) => void, isFixed = false): void {
		new Setting(this.contentEl)
			.setName(name)
			.setDesc(hint)
			.addToggle((toggle) =>
				toggle
					.setValue(isOn)
					.setDisabled(isFixed)
					.onChange((on) => {
						onChange(on);
						this.update();
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
