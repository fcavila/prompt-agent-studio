/**
 * Runs every case against every variant (a version with a model), a few calls
 * at a time. No dialog and no vault here: the caller confirms the cost first
 * and saves the result.
 */

import { t } from '../i18n';
import { parseVariables, initialValue, substituteVariables } from '../prompts/variables';
import type { TokenUsage } from '../providers/types';
import type { RunOutcome } from '../runs/executeRun';
import type { ProviderModelChoice } from '../runs/modelChoice';
import { costOf } from '../runs/pricing';
import type { ModelPrice } from '../runs/pricing';
import type { VersionedType } from '../versions/instructionText';
import { JUDGE_SYSTEM_PROMPT, checkLocally, describeCriterion, judgePrompt, readJudgement } from './criteria';
import type { Verdict } from './criteria';
import type { EvalCase } from './parseEval';

const PARALLEL_CALLS = 3;

export interface VersionUnderTest {
	label: string;
	text: string;
}

export interface EvalPlan {
	type: VersionedType;
	cases: EvalCase[];
	versions: VersionUnderTest[];
	models: ProviderModelChoice[];
	repetitions: number;
	judge?: ProviderModelChoice;
}

export type Call = (choice: ProviderModelChoice, prompt: string, systemPrompt?: string) => Promise<RunOutcome>;

export interface Attempt {
	caseName: string;
	repetition: number;
	seconds: number;
	outcome: RunOutcome;
	verdicts: Verdict[];
}

export interface VariantResult {
	version: string;
	choice: ProviderModelChoice;
	attempts: Attempt[];
	judgeCalls: number;
	judgeUsage: TokenUsage[];
}

export function countCalls(plan: EvalPlan): { answers: number; judge: number } {
	const rounds = plan.versions.length * plan.models.length * plan.repetitions;
	const judged = plan.cases.flatMap((test) => test.criteria).filter((criterion) => criterion.kind === 'judge').length;
	return { answers: plan.cases.length * rounds, judge: judged * rounds };
}

/** What would make calls fail or say nothing, found before any money is spent. */
export function findPlanProblems({ type, cases, versions }: Pick<EvalPlan, 'type' | 'cases' | 'versions'>): string[] {
	const problems: string[] = [];
	for (const test of cases) {
		const add = (problem: string) => problems.push(t('eval.inCase', { name: test.name, problem }));
		if (type !== 'prompt') {
			if (!test.input) add(t('eval.needsInput'));
			continue;
		}
		if (test.input) add(t('eval.inputUnused'));
		for (const { label, text } of versions) {
			const missing = parseVariables(text).filter(
				(spec) => !test.variables.get(spec.name) && initialValue(spec) === undefined
			);
			if (missing.length > 0) {
				add(t('eval.missingVariables', { version: label, names: missing.map((spec) => spec.name).join(', ') }));
			}
		}
	}
	return problems;
}

/** A blank value in the test means "not given", so the prompt's own default applies. */
function promptFor(text: string, test: EvalCase): string {
	return substituteVariables(text, new Map([...test.variables].filter(([, value]) => value)));
}

export interface EvalHooks {
	call: Call;
	isStopped: () => boolean;
	onProgress: (done: number, total: number) => void;
}

/** Stopping starts no other call, the judge's included, and keeps what was already answered: it was paid for. */
export async function runEval(plan: EvalPlan, { call, isStopped, onProgress }: EvalHooks): Promise<VariantResult[]> {
	const results: VariantResult[] = [];
	const jobs: Array<() => Promise<void>> = [];
	for (const version of plan.versions) {
		for (const choice of plan.models) {
			const result: VariantResult = { version: version.label, choice, attempts: [], judgeCalls: 0, judgeUsage: [] };
			results.push(result);
			for (const test of plan.cases) {
				for (let repetition = 1; repetition <= plan.repetitions; repetition++) {
					jobs.push(() => attempt(plan, version, test, repetition, result, { call, isStopped }));
				}
			}
		}
	}

	const total = jobs.length;
	let next = 0;
	let done = 0;
	const worker = async (): Promise<void> => {
		while (next < total && !isStopped()) {
			await jobs[next++]?.();
			onProgress(++done, total);
		}
	};
	onProgress(0, total);
	await Promise.all(Array.from({ length: Math.min(PARALLEL_CALLS, total) }, worker));

	const order = plan.cases.map((test) => test.name);
	for (const { attempts } of results) {
		attempts.sort((a, b) => order.indexOf(a.caseName) - order.indexOf(b.caseName) || a.repetition - b.repetition);
	}
	return results.filter((result) => result.attempts.length > 0);
}

async function attempt(
	plan: EvalPlan,
	version: VersionUnderTest,
	test: EvalCase,
	repetition: number,
	result: VariantResult,
	{ call, isStopped }: Pick<EvalHooks, 'call' | 'isStopped'>
): Promise<void> {
	const isPrompt = plan.type === 'prompt';
	const prompt = isPrompt ? promptFor(version.text, test) : test.input;
	const startedAt = Date.now();
	const outcome = await call(result.choice, prompt, isPrompt ? undefined : version.text);
	const seconds = (Date.now() - startedAt) / 1000;

	const verdicts: Verdict[] = [];
	if (outcome.ok) {
		for (const criterion of test.criteria) {
			if (criterion.kind !== 'judge') {
				verdicts.push(await checkLocally(criterion, outcome.text));
			} else if (isStopped()) {
				verdicts.push({ label: describeCriterion(criterion), passed: undefined, detail: t('eval.stopped') });
			} else if (plan.judge) {
				result.judgeCalls++;
				const { question } = criterion;
				const reply = await call(plan.judge, judgePrompt(question, prompt, outcome.text), JUDGE_SYSTEM_PROMPT);
				if (reply.ok) result.judgeUsage.push(reply.usage);
				verdicts.push(
					reply.ok
						? readJudgement(question, reply.text)
						: { label: describeCriterion(criterion), passed: undefined, detail: reply.error }
				);
			}
		}
	}
	result.attempts.push({ caseName: test.name, repetition, seconds, outcome, verdicts });
}

export interface VariantSummary {
	/** Share of decided criteria that passed, 0 to 100. */
	passRate?: number;
	failures: number;
	undecided: number;
	inputTokens?: number;
	outputTokens?: number;
	costUsd?: number;
	seconds: number;
}

/** `undefined` as soon as one part is unknown: a partial sum would look like the total. */
function sum(values: Array<number | undefined>): number | undefined {
	return values.reduce<number | undefined>(
		(total, value) => (total === undefined || value === undefined ? undefined : total + value),
		0
	);
}

export function summarize({ attempts, choice }: VariantResult, prices: Map<string, ModelPrice>): VariantSummary {
	const usages = attempts.flatMap(({ outcome }) => (outcome.ok ? [outcome.usage] : []));
	const verdicts = attempts.flatMap((entry) => entry.verdicts);
	const decided = verdicts.filter((verdict) => verdict.passed !== undefined);
	const passed = decided.filter((verdict) => verdict.passed).length;
	const known = <T>(value: T | undefined) => (usages.length > 0 ? value : undefined);
	return {
		passRate: decided.length > 0 ? (passed / decided.length) * 100 : undefined,
		failures: attempts.filter(({ outcome }) => !outcome.ok).length,
		undecided: verdicts.length - decided.length,
		inputTokens: known(sum(usages.map((usage) => usage.inputTokens))),
		outputTokens: known(sum(usages.map((usage) => usage.outputTokens))),
		costUsd: known(sum(usages.map((usage) => costOf(prices, choice.model, usage)))),
		seconds: attempts.reduce((total, entry) => total + entry.seconds, 0) / Math.max(1, attempts.length),
	};
}

export function judgeCost(
	result: VariantResult,
	judge: ProviderModelChoice | undefined,
	prices: Map<string, ModelPrice>
): number | undefined {
	return judge ? sum(result.judgeUsage.map((usage) => costOf(prices, judge.model, usage))) : 0;
}
