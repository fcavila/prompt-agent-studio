/**
 * The only way out. Everything the plugin sends to a model goes through
 * `openRun` and the `Permit` it returns: `executeRun` accepts nothing but the
 * `ClearedMessage` made here, and the compiler enforces it.
 *
 * `openRun` settles what needs the user, once per run or per test: private
 * notes, governance, sensitive data and a limit that cannot be guaranteed. `Permit.send`
 * then applies those decisions to every single call.
 */

import { Notice } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { gate, retirementOf } from '../gate';
import type { DataRules } from '../gate';
import { t } from '../i18n';
import type { ProviderProfile } from '../providers/profiles';
import { executeRun } from '../runs/executeRun';
import type { RunOutcome } from '../runs/executeRun';
import { costOf, priceLookup, roughTokens } from '../runs/pricing';
import type { PriceOf } from '../runs/pricing';
import { addSpending, hasLimit, limitReached, whilePending } from '../runs/spending';
import type { PluginSettings } from '../settings/settingsSchema';
import { readNote } from '../storage/readNote';
import { askChoice } from '../views/ChoiceModal';
import { isPrivateNote, staysOnThisComputer } from './privateNotes';
import { Codes, findSensitive, preview } from './sensitive';

/** Not exported, and its private field makes any look-alike object a type error. */
class Message {
	private readonly cleared = true;

	constructor(
		readonly prompt: string,
		readonly systemPrompt?: string
	) {}
}
export type ClearedMessage = Message;

/** As returned by `getProviderAccess`, with the model. */
export interface Destination {
	profile: ProviderProfile;
	apiKey: string;
	model: string;
}

export interface RunPlan {
	app: App;
	settings: PluginSettings;
	/** `use`: the note doing its job, which governance may forbid; it is the first of `sources`. `test`: checking or improving it. */
	purpose: 'use' | 'test';
	/** Every note whose text is in the messages. */
	sources: TFile[];
	destinations: Destination[];
	/** Everything known to be sent, to ask about it once. */
	texts: string[];
}

export class BlockedError extends Error {}

/** Assumed for the calls in flight, while the real size of the answer is unknown. */
const PENDING_ANSWER_TOKENS = 1000;

/** Resolves `undefined` when the user cancels. Throws `BlockedError` when the text may not be sent. */
export async function openRun({ app, settings: current, purpose, sources, destinations, texts }: RunPlan): Promise<Permit | undefined> {
	// Frozen: a change in the settings during a long test does not change what was agreed.
	const settings = { ...current };
	const [item] = sources;
	if (purpose === 'use' && item) {
		const retirement = retirementOf(readNote(await app.vault.read(item)).frontmatter);
		if (retirement === 'block') throw new BlockedError(t('gate.retired', { note: item.basename }));
		if (retirement) new Notice(t('gate.retiredWarning', { note: item.basename }));
		const verdict = await gate().checkUse(item);
		if (verdict?.level === 'block') {
			await gate().recordBlock(item, verdict.message);
			throw new BlockedError(verdict.message);
		}
		if (verdict) new Notice(verdict.message);
	}
	const isPrivate = (await Promise.all(sources.map((file) => isPrivateNote(app, settings, file)))).includes(true);
	const outside = destinations.filter(({ profile, model }) => !staysOnThisComputer(profile, model));
	if (isPrivate && outside[0]) throw new BlockedError(privateProblem(outside[0]));

	const rules = await gate().dataRules(sources, texts);
	for (const destination of outside) {
		const problem = rules?.problemWith(destination);
		if (!problem) continue;
		await gate().recordBlock(problem.file, problem.message);
		throw new BlockedError(problem.message);
	}
	if (rules && rules.warnings.length > 0 && outside.length > 0) new Notice(rules.warnings.join('\n'));

	const reached = limitReached(app, settings);
	if (reached && outside.length > 0) throw new BlockedError(reached);

	const priceOf = priceLookup(app, settings);
	const unpriced = outside.filter(({ profile, model }) => !priceOf({ provider: profile.id, model }));
	if (unpriced.length > 0 && hasLimit(settings)) {
		const models = [...new Set(unpriced.map(({ model }) => model))].join(', ');
		const question = { heading: t('limit.noPriceHeading'), body: t('limit.noPriceBody', { models }) };
		if (!(await askChoice(app, question, [{ id: 'go', label: t('privacy.sendAnyway') }]))) return undefined;
	}

	const mode = settings.sensitiveData ?? 'ask';
	const found = mode === 'ask' && outside.length > 0 ? findSensitive(texts.join('\n')) : [];
	let hides = mode !== 'off';
	if (found.length > 0) {
		const details = [...new Set(found.map((item) => `${t(`privacy.kind.${item.kind}`)}: ${preview(item)}`))];
		const names = [...new Set(outside.map(({ profile }) => profile.name))].join(', ');
		const answer = await askChoice(
			app,
			{ heading: t('privacy.foundHeading'), body: t('privacy.foundBody', { providers: names }), details },
			[
				{ id: 'as-is', label: t('privacy.sendAnyway') },
				{ id: 'codes', label: t('privacy.useCodes'), main: true },
			]
		);
		if (!answer) return undefined;
		hides = answer === 'codes';
	}
	return new OpenPermit(app, settings, isPrivate, hides, priceOf, rules);
}

const privateProblem = ({ profile }: Pick<Destination, 'profile'>) => t('privacy.blocked', { provider: profile.name });

class OpenPermit {
	constructor(
		private app: App,
		private settings: PluginSettings,
		/** Some of the text comes from a private note, so whatever keeps the answer is private too. */
		readonly isPrivate: boolean,
		private hides: boolean,
		private priceOf: PriceOf,
		private rules?: DataRules
	) {}

	private hidSomething = false;

	/** Set once a limit stopped a call. Nothing else will be sent. */
	limitMessage?: string;

	/** Never rejects. A call that may not be made comes back as a failure. */
	async send({ profile, apiKey, model }: Destination, prompt: string, systemPrompt?: string): Promise<RunOutcome> {
		const { app, settings } = this;
		const local = staysOnThisComputer(profile, model);
		if (this.isPrivate && !local) return { ok: false, reason: 'blocked', error: privateProblem({ profile }) };
		const forbidden = this.rules?.problemWith({ profile, model });
		if (forbidden) return { ok: false, reason: 'blocked', error: forbidden.message };

		const price = this.priceOf({ provider: profile.id, model });
		const guess = (output: number) =>
			costOf(price, { inputTokens: roughTokens(prompt + (systemPrompt ?? '')), outputTokens: output }) ?? 0;
		if (!local) {
			this.limitMessage ??= limitReached(app, settings);
			if (this.limitMessage) return { ok: false, reason: 'limit', error: this.limitMessage };
		}

		// One table per call: nothing links the codes of one message to another.
		const codes = this.hides && !local ? new Codes() : undefined;
		const hide = (text: string) => codes?.hide(text) ?? text;
		const message = new Message(hide(prompt), systemPrompt === undefined ? undefined : hide(systemPrompt));
		if (codes?.used) this.hidSomething = true;
		const outcome = await whilePending(guess(PENDING_ANSWER_TOKENS), () =>
			executeRun({ profile, model, apiKey, message, settings })
		);
		// After a timeout, or when the answer has no token count, the provider may still charge.
		if (outcome.ok) addSpending(app, costOf(price, outcome.usage) ?? guess(roughTokens(outcome.text)));
		else if (outcome.reason === 'timeout' || outcome.reason === 'parse-failed') addSpending(app, guess(0));
		if (!codes) return outcome;
		return outcome.ok
			? { ...outcome, text: codes.restore(outcome.text) }
			: { ...outcome, error: codes.restore(outcome.error) };
	}

	/** Text for the run log: a value that was sent as a code is not written there either. */
	forRecord(text: string): string {
		return this.hidSomething ? new Codes().hide(text) : text;
	}
}
export type Permit = OpenPermit;
