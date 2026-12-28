/** A vault with governance on, a simulated license and the dialogs open without a screen. */

import type { TFile as ObsidianTFile } from 'obsidian';
import { Governance, readGovernanceSettings } from '../../src/governance';
import type { GovernanceSettings } from '../../src/governance';
import { ApprovalModal } from '../../src/governance/ApprovalModal';
import { DecisionLog } from '../../src/governance/decisions';
import { GovernanceModal } from '../../src/governance/GovernanceModal';
import { HistoryCheckModal } from '../../src/governance/HistoryCheckModal';
import { RecordModal } from '../../src/governance/RecordModal';
import { simulatedSeller } from '../../src/governance/simulatedSeller';
import { loadLibrary } from '../../src/library/library';
import { VaultStorage } from '../../src/storage/vaultStorage';
import { App, ElementStub, Setting } from '../__mocks__/obsidian';
import { asApp, makeSettings } from './vault';

export const RECORD = { gov_responsavel: 'Ana', gov_finalidade: 'Resumir', gov_dados: ['interno'], gov_risco: 'baixo', gov_risco_respostas: [], gov_situacao: 'rascunho' };
export const PROMPT = { type: 'prompt', llm_provider: 'openai', llm_model: 'm', ...RECORD };
export const HIGH = { ...PROMPT, gov_risco: 'alto', gov_risco_respostas: ['executa comandos'] };

export const rows = (el: unknown) => (el as ElementStub).children.filter((child): child is Setting => child instanceof Setting);
export const named = (el: unknown, name: string) => rows(el).find(({ nameText }) => nameText === name)?.components[0];
export const textOf = (el: unknown): string => {
	const node = el as ElementStub;
	return [node.text ?? '', ...(node.children ?? []).map(textOf)].join('\n');
};
export const flush = async () => {
	for (let n = 0; n < 20; n++) await new Promise((resolve) => setImmediate(resolve));
};

export async function startGovernance(pluginSettings = makeSettings()) {
	const app = new App();
	const vaultStorage = new VaultStorage(asApp(app));
	let current: GovernanceSettings = { ...readGovernanceSettings({}), enabled: true };
	const pickModel = jest.fn(() => Promise.resolve<{ provider: string; model: string } | undefined>(undefined));
	const governance = new Governance(
		{
			app: asApp(app),
			getVaultStorage: () => vaultStorage,
			syncNote: () => Promise.resolve(),
			refreshPanel: () => undefined,
			getPluginSettings: () => pluginSettings,
			pickModel,
			getSettings: () => current,
			saveSettings: (next) => ((current = next), Promise.resolve()),
		},
		simulatedSeller
	);
	await (governance as unknown as { license: { activate(key: string): Promise<unknown> } }).license.activate('TEST-FOREVER');
	app.saveLocalStorage('prompt-agent-studio-approver', 'Ana');
	const opened: Array<{ contentEl: unknown }> = [];
	for (const Form of [ApprovalModal, RecordModal, HistoryCheckModal, GovernanceModal]) {
		jest.spyOn(Form.prototype as ApprovalModal, 'open').mockImplementation(function (this: ApprovalModal) {
			opened.push(this);
			this.onOpen();
		});
	}
	const press = async (text: string) => {
		await rows(opened.at(-1)!.contentEl).flatMap(({ components }) => components).find(({ buttonText }) => buttonText === text)?.onClickHandler?.();
		await flush();
	};
	const approve = async (file: ObsidianTFile, button = 'Approve') => {
		await governance.openApproval(file);
		named(opened.at(-1)!.contentEl, 'Reason')?.onChangeHandler?.('serve ao time');
		await press(button);
	};
	const labelOf = async (file: ObsidianTFile) => {
		const items = await governance.describeItems(await loadLibrary(asApp(app), makeSettings()));
		return items.find((item) => item.file.path === file.path)?.record;
	};
	const edit = (file: ObsidianTFile, change: (raw: string) => string) => app.vault.process(file, change);
	const decisions = () => app.vault.getMarkdownFiles().filter(({ path }) => path.startsWith('Agentes de IA/Decisoes/'));
	const log = new DecisionLog(asApp(app), () => vaultStorage);
	return { app, vaultStorage, governance, opened, press, approve, labelOf, edit, decisions, log, pickModel, settings: () => current };
}
