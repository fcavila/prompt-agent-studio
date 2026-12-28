import * as fs from 'fs';
import * as path from 'path';
import { Governance } from '../src/governance';
import { GovernanceModal } from '../src/governance/GovernanceModal';
import { License, LICENSE_SECRET } from '../src/governance/licenseKey';
import type { LicenseAnswer, LicenseSeller } from '../src/governance/seller';
import { STORE } from '../src/governance/serverSeller';
import { simulatedSeller } from '../src/governance/simulatedSeller';
import { readGovernanceSettings } from '../src/governance/settings';
import { setLanguage } from '../src/i18n';
import PromptAgentStudioPlugin from '../src/main';
import { VaultStorage } from '../src/storage/vaultStorage';
import { App, ElementStub, Notice, Setting, requestUrl } from './__mocks__/obsidian';
import { makeSettings, asApp } from './helpers/vault';
import { drawSections, prepared } from '../src/settings/rows';

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-12-28T12:00:00Z').getTime();

beforeEach(() => {
	jest.useFakeTimers({ now: START, doNotFake: ['nextTick', 'setImmediate'] });
	setLanguage('en');
	Notice.instances = [];
	requestUrl.mockReset();
});
afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

function fakeSeller(first: LicenseAnswer = { ok: true, kind: 'paid', expiresAt: START + 365 * DAY, activation: 'a1' }) {
	const seller = {
		id: 'store',
		activate: jest.fn((_key: string, _device: string) => Promise.resolve(first)),
		check: jest.fn((_key: string, _device: string, _activation?: string) => Promise.resolve(first)),
		release: jest.fn((_key: string, _device: string, _activation?: string) => Promise.resolve(true)),
	};
	return seller satisfies LicenseSeller;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('license', () => {
	it('keeps the key only in the keychain, and sends nothing but the key and a random device id', async () => {
		const app = new App();
		const seller = fakeSeller();
		const local = jest.spyOn(app, 'saveLocalStorage');
		const license = new License(asApp(app), seller);
		expect(license.status()).toBe('none');
		expect(await license.activate('  SECRET-KEY ')).toBeUndefined();
		expect(license.status()).toBe('active');
		expect(app.secretStorage.getSecret(LICENSE_SECRET)).toBe('SECRET-KEY');
		expect(JSON.stringify(local.mock.calls)).not.toContain('SECRET-KEY');
		expect(seller.activate).toHaveBeenCalledWith('SECRET-KEY', expect.stringMatching(/^[0-9a-f-]{36}$/), undefined);
		await license.refresh(true);
		expect(seller.check.mock.calls[0]).toEqual(['SECRET-KEY', seller.activate.mock.calls[0]![1], 'a1']);
	});

	it('a refused key changes nothing, not even a license already in use', async () => {
		const app = new App();
		const seller = fakeSeller();
		const license = new License(asApp(app), seller);
		await license.activate('GOOD');
		for (const reason of ['invalid', 'expired', 'cancelled', 'too-many-devices', 'unreachable'] as const) {
			seller.activate.mockResolvedValueOnce({ ok: false, reason });
			expect(await license.activate('OTHER')).toBe(reason);
		}
		expect(await license.activate('  ')).toBe('empty');
		expect(license.status()).toBe('active');
		expect(app.secretStorage.getSecret(LICENSE_SECRET)).toBe('GOOD');
	});

	it('gives the place back when the keychain does not hold the key', async () => {
		const app = new App();
		const seller = fakeSeller();
		app.secretStorage.setSecret = () => undefined;
		const license = new License(asApp(app), seller);
		expect(await license.activate('KEY')).toBe('keychain');
		expect(license.status()).toBe('none');
		expect(seller.release).toHaveBeenCalledWith('KEY', expect.any(String), 'a1');
	});

	it('asks the store at most once a day', async () => {
		const seller = fakeSeller();
		const license = new License(asApp(new App()), seller);
		await license.refresh();
		await license.activate('KEY');
		await license.refresh();
		jest.setSystemTime(START + DAY - 1);
		await license.refresh();
		expect(seller.check).not.toHaveBeenCalled();
		jest.setSystemTime(START + DAY);
		await license.refresh();
		await license.refresh();
		expect(seller.check).toHaveBeenCalledTimes(1);
	});

	it('works offline for 14 days, then waits for a check, and comes back with one', async () => {
		const seller = fakeSeller();
		const license = new License(asApp(new App()), seller);
		await license.activate('KEY');
		seller.check.mockResolvedValue({ ok: false, reason: 'unreachable' });
		jest.setSystemTime(START + 14 * DAY);
		expect(await license.refresh(true)).toBe(false);
		expect(license.status()).toBe('active');
		jest.setSystemTime(START + 14 * DAY + 1);
		expect(license.status()).toBe('unverified');
		jest.setSystemTime(START - 2 * DAY);
		expect(license.status()).toBe('unverified');
		jest.setSystemTime(START + 15 * DAY);
		seller.check.mockResolvedValue({ ok: true, kind: 'paid' });
		await license.refresh(true);
		expect(license.status()).toBe('active');
	});

	it('ends at its date without asking, and when the store says so', async () => {
		const seller = fakeSeller({ ok: true, kind: 'trial', expiresAt: START + 14 * DAY });
		const license = new License(asApp(new App()), seller);
		await license.activate('KEY');
		expect(license.kind).toBe('trial');
		jest.setSystemTime(START + 13 * DAY);
		expect(license.status()).toBe('active');
		jest.setSystemTime(START + 14 * DAY);
		expect(license.status()).toBe('expired');

		await license.activate('KEY');
		for (const [reason, status] of [['invalid', 'cancelled'], ['cancelled', 'cancelled'], ['expired', 'expired']] as const) {
			seller.check.mockResolvedValueOnce({ ok: false, reason });
			await license.refresh(true);
			expect(license.status()).toBe(status);
		}
	});

	it('an answer that arrives after the key was removed does not bring it back', async () => {
		const seller = fakeSeller();
		const license = new License(asApp(new App()), seller);
		await license.activate('KEY');
		let reply: (answer: LicenseAnswer) => void = () => undefined;
		seller.check.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)));
		const waiting = license.refresh(true);
		expect(await license.remove()).toBe(true);
		reply({ ok: true, kind: 'paid' });
		await waiting;
		expect(license.status()).toBe('none');
		expect(seller.release).toHaveBeenCalledWith('KEY', expect.any(String), 'a1');
	});

	it('is worth nothing with another key in the keychain, or in a build of another store', async () => {
		const app = new App();
		const license = new License(asApp(app), simulatedSeller);
		await license.activate('TEST-FOREVER');
		expect(license.status()).toBe('active');
		expect(new License(asApp(app), fakeSeller()).status()).toBe('none');
		app.secretStorage.setSecret(LICENSE_SECRET, 'x');
		expect(license.status()).toBe('none');
	});

	it.each([
		['test-year', undefined, 'active'],
		['TEST-TRIAL', undefined, 'active'],
		['TEST-MINUTE', undefined, 'active'],
		['TEST-EXPIRED', 'expired', 'none'],
		['TEST-DEVICES', 'too-many-devices', 'none'],
		['TEST-OFFLINE', 'unreachable', 'none'],
		['anything', 'invalid', 'none'],
	])('simulated key %s', async (key, problem, status) => {
		const license = new License(asApp(new App()), simulatedSeller);
		expect(await license.activate(key)).toBe(problem);
		expect(license.status()).toBe(status);
		jest.setSystemTime(START + 60_000);
		await license.refresh(true);
		expect(license.status()).toBe(key === 'TEST-MINUTE' ? 'expired' : status);
	});
});

describe('settings section and form', () => {
	function start(seller?: LicenseSeller) {
		const app = new App();
		let settings = readGovernanceSettings(undefined);
		const refreshPanel = jest.fn();
		const governance = new Governance(
			{
				app: asApp(app), getVaultStorage: () => new VaultStorage(asApp(app)), syncNote: () => Promise.resolve(), refreshPanel,
				getPluginSettings: () => makeSettings(), pickModel: () => Promise.resolve(undefined),
				getSettings: () => settings, saveSettings: (next) => ((settings = next), Promise.resolve()),
			},
			seller
		);
		const forms: GovernanceModal[] = [];
		jest.spyOn(GovernanceModal.prototype, 'open').mockImplementation(function (this: GovernanceModal) {
			forms.push(this);
			this.onOpen();
		});
		const el = new ElementStub();
		const draw = (): void => {
			el.empty();
			drawSections(el as unknown as HTMLElement, prepared(governance.settingsSections(draw)));
		};
		draw();
		const partsOf = (root: ElementStub) => root.children.flatMap((child) => (child instanceof Setting ? child.components : []));
		const button = (root: ElementStub, label: string) => partsOf(root).find(({ buttonText }) => buttonText === label);
		return { app, governance, forms, el, draw, partsOf, button, refreshPanel, settings: () => settings };
	}
	const stub = (el: unknown) => el as ElementStub;

	it('is on sale at the real store, and connects to nothing by being shown', () => {
		const { governance, el, button } = start();
		expect(governance.seller?.id).toBe('server');
		expect(governance.seller?.buyUrl).toMatch(/^https:\/\/go\.hotmart\.com\//);
		expect(STORE.server).toMatch(/^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/license$/);
		expect(button(el, 'Buy')).toBeDefined();
		expect(button(el, 'Configure governance')?.disabled).toBe(true);
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('the button is disabled in the free version and opens nothing, whatever data.json says', async () => {
		const { governance, el, button, forms, settings } = start(fakeSeller());
		expect(button(el, 'Configure governance')?.disabled).toBe(true);
		settings().enabled = true;
		governance.openForm();
		expect(forms).toEqual([]);
		expect(Notice.instances[0]?.message).toContain('license');
		expect(governance.isLicensed).toBe(false);
	});

	it('activating enables the button, and the form asks for a name before turning governance on', async () => {
		const { app, el, button, partsOf, forms, settings } = start(fakeSeller());
		partsOf(el)[0]?.onChangeHandler?.('KEY');
		await button(el, 'Activate')?.onClickHandler?.();
		expect(button(el, 'Activate')).toBeUndefined();
		expect(button(el, 'Configure governance')?.disabled).toBe(false);

		await button(el, 'Configure governance')?.onClickHandler?.();
		const form = stub(forms[0]!.contentEl);
		const [toggle, name] = partsOf(form);
		toggle?.onChangeHandler?.(true as never);
		await button(form, 'Save')?.onClickHandler?.();
		expect(settings().enabled).toBe(false);
		name?.onChangeHandler?.(' Ana ');
		await button(form, 'Save')?.onClickHandler?.();
		await flush();
		expect(settings()).toEqual({ ...readGovernanceSettings({}), enabled: true });
		expect(app.loadLocalStorage('prompt-agent-studio-approver')).toBe('Ana');

		await button(el, 'Configure governance')?.onClickHandler?.();
		const again = stub(forms[1]!.contentEl);
		partsOf(again)[0]?.onChangeHandler?.(false as never);
		await button(again, 'Cancel')?.onClickHandler?.();
		expect(settings().enabled).toBe(true);
	});

	it('a purchase code goes with its email, and the screen says what is sent', async () => {
		const seller = { ...fakeSeller(), asksEmail: true };
		const { el, button, partsOf } = start(seller);
		expect(el.children.flatMap((child) => (child as unknown as Setting).descEl.children.map((part) => (part as ElementStub).text)).join()).toContain('None of your notes are sent');
		const [code, email] = partsOf(el);
		code?.onChangeHandler?.('HP1');
		email?.onChangeHandler?.(' ana@example.com ');
		seller.activate.mockResolvedValueOnce({ ok: false, reason: 'invalid' });
		await button(el, 'Activate')?.onClickHandler?.();
		expect(Notice.instances.at(-1)?.message).toContain('email of the purchase');
		await button(el, 'Activate')?.onClickHandler?.();
		expect(seller.activate.mock.calls.at(-1)).toEqual(['HP1', expect.any(String), 'ana@example.com']);
		expect(button(el, 'Activate')).toBeUndefined();
	});

	it('the panel shows or hides the records as soon as the license is activated or removed', async () => {
		const { governance, el, button, partsOf, refreshPanel } = start(fakeSeller());
		const seen: boolean[] = [];
		refreshPanel.mockImplementation(() => seen.push(governance.isLicensed));
		partsOf(el)[0]?.onChangeHandler?.('KEY');
		await button(el, 'Activate')?.onClickHandler?.();
		await button(el, 'Remove from this device')?.onClickHandler?.();
		expect(seen).toEqual([true, false]);
	});

	it('shows the ways to renew when the license ends, and disables the button', async () => {
		const { el, draw, button, partsOf } = start({ ...fakeSeller(), buyUrl: 'https://example.com' });
		expect(button(el, 'Buy')).toBeDefined();
		partsOf(el)[0]?.onChangeHandler?.('KEY');
		await button(el, 'Activate')?.onClickHandler?.();
		expect(button(el, 'Buy')).toBeUndefined();
		jest.setSystemTime(START + 366 * DAY);
		draw();
		expect(button(el, 'Renew')).toBeDefined();
		expect(button(el, 'Configure governance')?.disabled).toBe(true);
	});
});

describe('in the plugin', () => {
	it('the command is hidden, and nothing about a license is written to data.json', async () => {
		const plugin = new PromptAgentStudioPlugin(asApp(new App()), {} as never);
		await plugin.saveData({ categoryMigrationComplete: true, governance: { enabled: 'yes', license: 'x' } });
		await plugin.onload();
		const { palette } = plugin as unknown as { palette: Map<string, { checkCallback?: (checking: boolean) => boolean }> };
		expect(palette.get('configure-governance')?.checkCallback?.(true)).toBe(false);
		await plugin.saveSettings();
		expect((await plugin.loadData() as { governance: unknown }).governance).toEqual(readGovernanceSettings({}));
		expect(requestUrl).not.toHaveBeenCalled();
	});

	it('only its index is imported from outside the paid folder', () => {
		const files = (dir: string): string[] =>
			fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
				const full = path.join(dir, entry.name);
				return entry.isDirectory() ? (entry.name === 'governance' ? [] : files(full)) : [full];
			});
		const inside = files(path.join(process.cwd(), 'src')).filter((file) => /['"][./]+governance\/./.test(fs.readFileSync(file, 'utf8')));
		expect(inside).toEqual([]);
	});
});
