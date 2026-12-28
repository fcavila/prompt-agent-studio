/**
 * "Adopt Agent Note Structure" orchestrator (D-09) — the explicit, single-note,
 * additive counterpart to `createAgentNote()`: wraps a PRE-EXISTING `type:
 * agent` note's body in the D-06/D-07 anchored skeleton without discarding a
 * single character of what the note already has.
 *
 * Deliberate contrast with `src/migrations/backfillCategory.ts`: that
 * migration is automatic, runs in a batch over every matching note, and
 * touches ONLY frontmatter. This command is the opposite on every axis — it
 * is explicit (the user triggers it on the active note, one note at a time,
 * never automatically or in a batch, per D-09/AGENT-01) and it writes to the
 * note BODY, which is materially more invasive than a frontmatter edit and
 * therefore never runs unattended.
 *
 * Phase 7 (D-03, 07-02-PLAN.md Task 2): a second success mode was added.
 * `AdoptAgentNoteResult`'s success branch now carries `mode: 'full' |
 * 'playground-only'` — a note that already has the three required sections
 * but no `playground` section gets ONLY the 4th section appended
 * (`appendPlaygroundSection()`, reused from `agentAnchors.ts`), leaving
 * every existing character untouched, instead of being wrapped a second
 * time. A note that already has all four sections is still refused
 * idempotently (`already-adopted`) exactly as before.
 *
 * Phase 8 (D-17, 08-02-PLAN.md Task 2): `mode: 'playground-only'` is
 * generalized to `mode: 'optional-sections'` (with a new `appended:
 * AgentSectionId[]` field naming exactly which of the two optional sections
 * were added). Adoption now completes whichever OPTIONAL sections are
 * missing given the note's real `platform` — `playground` unconditionally,
 * `reference-notice` only when the platform isn't `claude-code`. A
 * `claude-code` note therefore behaves exactly like before Phase 8 (only
 * `playground` can ever be appended); a note of any other platform can gain
 * both sections in one call. `already-adopted` now means "no applicable
 * optional section is missing for this platform", not "has all four
 * sections" — a claude-code note is still fully adopted with 4 sections.
 *

 * Three refusal guards cover the three ways this write could corrupt a note
 * — see each check below for the corruption mode it prevents:
 *   - not-agent (06-09 gap closure/WR-01, revised): cache when it knows,
 *     file when it doesn't. `metadataCache.getFileCache()` is trusted as
 *     authoritative only when it isn't `null` — a genuine cache-miss (the
 *     file hasn't been processed yet) is resolved by reading the note's real
 *     frontmatter instead of being treated as "not an agent", mirroring the
 *     DL-03 two-level gate `changelogListener.ts` already has for the same
 *     staleness problem (06-07 gap closure). Refusing a note whose type the
 *     plugin never actually checked would be the plugin asserting something
 *     false about the user's own note.
 *   - already-adopted: re-running on a note that already has all four
 *     sections is a no-op (idempotent), not a second wrap.
 *   - partial-anchors: a note with a loose/foreign anchor-looking line but
 *     no complete, parseable set is REFUSED rather than wrapped — wrapping
 *     it would duplicate that marker and make the note permanently
 *     unrepairable by this plugin (D-08 would refuse it forever after).
 *
 * The frontmatter block is never touched: `VaultStorage.editContent()`'s
 * write below slices the frontmatter prefix off the CURRENT content inside
 * `Vault.process()`'s own atomic read-modify-write callback (never from a
 * `raw` string read earlier in this function, which could be stale by the
 * time the write actually runs) and re-attaches it byte-for-byte — no YAML
 * reserialization happens, so a hand-authored note's comments/quote-style
 * survive untouched. Legacy notes therefore keep going without `descricao`
 * until the user fills it in via the Properties panel; this command
 * deliberately never sets it.
 */

import { Notice, getFrontMatterInfo, parseYaml } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { isReferenceOnly } from '../storage/frontmatterSchema';
import type { VaultStorage } from '../storage/vaultStorage';
import {
	sectionHeading,
	appendPlaygroundSection,
	appendReferenceNoticeSection,
	bodyHasAnyAgentAnchor,
	generateAgentBody,
	parseAgentSections,
	replaceSectionContent,
} from '../agents/agentAnchors';
import type { AgentSectionId } from '../agents/agentAnchors';

export interface AdoptAgentNoteDeps {
	app: App;
	vaultStorage: VaultStorage;
	file: TFile;
}

export type AdoptAgentNoteResult =
	| { ok: true; mode: 'full' | 'optional-sections'; appended: AgentSectionId[] }
	| { ok: false; reason: 'not-agent' | 'already-adopted' | 'partial-anchors' | 'write-failed' };

export async function adoptAgentNote(deps: AdoptAgentNoteDeps): Promise<AdoptAgentNoteResult> {
	const { app, vaultStorage, file } = deps;

	// Two-level gate (06-09 gap closure/WR-01, mirrors DL-03 in
	// changelogListener.ts): three states, not two. `platform` is resolved at
	// the SAME point as `type` (08-02-PLAN.md Task 2) — no second file read.
	const cache = app.metadataCache.getFileCache(file);
	if (cache !== null && cache.frontmatter?.type !== 'agent') {
		// The cache DID process this file and found no frontmatter or a
		// different `type` — an authoritative "not an agent". No read.
		new Notice(t('adopt.notAgent'));
		return { ok: false, reason: 'not-agent' };
	}

	// Either the cache authoritatively says `type: agent` (read below for the
	// body anyway), or the cache hasn't processed this file at all yet
	// (`cache === null`) — a genuine cache-miss, not an authoritative "not an
	// agent". Pure read via getFrontMatterInfo/parseYaml — never
	// processFrontMatter for this, which would reserialize the YAML block
	// even on an early-return read (the lesson from quick task 260725-r3s).
	// The single file read for the whole function — this same `raw` is
	// reused below for `existingBody`, never read a second time.
	const raw = await app.vault.read(file);
	const info = getFrontMatterInfo(raw);
	const parsedFrontmatter = info.exists ? (parseYaml(info.frontmatter) as Record<string, unknown> | null) : undefined;

	if (cache === null) {
		const noteType = parsedFrontmatter?.type as string | undefined;
		if (noteType !== 'agent') {
			new Notice(t('adopt.notAgent'));
			return { ok: false, reason: 'not-agent' };
		}
	}

	// WR-01 (08-REVIEW.md): `platform` is always recalculated from the `raw`
	// frontmatter just parsed above, never trusted from `cache` alone — the
	// same "cache is fast path, never authority" discipline
	// `syncClaudeCodeAgent.ts` (lines 107-121) already applies. This closes a
	// window where an in-debounce Property edit made the cache's `platform`
	// stale while `type` was still (correctly) trusted from it.
	const platform = parsedFrontmatter?.platform as string | undefined;

	const existingBody = raw.slice(info.contentStart);
	const existingParsed = parseAgentSections(existingBody);

	if (existingParsed.ok) {
		const missingPlayground = !existingParsed.sections.some((section) => section.id === 'playground');
		// D-17: reference-notice only applies to a platform whose agents are not files.
		const missingReferenceNotice =
			isReferenceOnly(platform) && !existingParsed.sections.some((section) => section.id === 'reference-notice');

		if (!missingPlayground && !missingReferenceNotice) {
			new Notice(t('adopt.nothing'));
			return { ok: false, reason: 'already-adopted' };
		}

		const appended: AgentSectionId[] = [];
		if (missingPlayground) appended.push('playground');
		if (missingReferenceNotice) appended.push('reference-notice');

		// D-03/D-17 (07-02-PLAN.md Task 2, generalized 08-02-PLAN.md Task 2):
		// whichever optional sections are missing get appended in one atomic
		// write, everything else byte-identical. Re-derives the body from
		// inside the atomic callback, same discipline as the full-wrap write
		// below. Playground is applied first when both are needed, so the
		// reference-notice insertion anchors on the just-created playground
		// close, landing in canonical order.
		try {
			await vaultStorage.editContent(file, (current) => {
				const currentInfo = getFrontMatterInfo(current);
				let currentBody = current.slice(currentInfo.contentStart);
				if (missingPlayground) {
					currentBody = appendPlaygroundSection(currentBody);
				}
				if (missingReferenceNotice) {
					currentBody = appendReferenceNoticeSection(currentBody);
				}
				return current.slice(0, currentInfo.contentStart) + currentBody;
			});
		} catch (error) {
			new Notice(t('adopt.writeFailed', { error: errorText(error) }));
			return { ok: false, reason: 'write-failed' };
		}

		const appendedNames = appended.map((id) => sectionHeading(id).replace(/^##\s*/, ''));
		new Notice(t('adopt.appended', { sections: appendedNames.join(t('adopt.and')) }));
		return { ok: true, mode: 'optional-sections', appended };
	}

	if (bodyHasAnyAgentAnchor(existingBody)) {
		new Notice(t('adopt.partial'));
		return { ok: false, reason: 'partial-anchors' };
	}

	const heading = sectionHeading('system-prompt');
	const trimmedExisting = existingBody.trim();
	const systemPromptContent =
		trimmedExisting === '' ? `${heading}\n` : `${heading}\n\n${trimmedExisting}\n`;
	const newBody = replaceSectionContent(generateAgentBody(), 'system-prompt', systemPromptContent);

	try {
		await vaultStorage.editContent(
			file,
			(current) => current.slice(0, getFrontMatterInfo(current).contentStart) + newBody
		);
	} catch (error) {
		new Notice(t('adopt.writeFailed', { error: errorText(error) }));
		return { ok: false, reason: 'write-failed' };
	}

	const sections = (['system-prompt', 'exemplos', 'changelog', 'playground'] as const).map((id) => sectionHeading(id).slice(3));
	new Notice(t('adopt.full', { sections: sections.join(', ') }));
	return { ok: true, mode: 'full', appended: [] };
}
