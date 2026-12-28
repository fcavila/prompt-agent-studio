/**
 * "Create Agent Note" orchestrator — Modal-free (same injected-shape
 * discipline as `runPrompt.ts`/`copyPrompt.ts`) so it's unit-testable
 * without a real Obsidian renderer. `AgentCreationModal` (main.ts) is the
 * only caller; this module never imports `Modal` or touches
 * `app.workspace` — opening the created file is the caller's job.
 */

import { Notice, normalizePath } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { slugify } from '../storage/slugify';
import { buildAgentFrontmatter, isReferenceOnly } from '../storage/frontmatterSchema';
import type { AgentPlatform } from '../storage/frontmatterSchema';
import { appendReferenceNoticeSection, generateAgentBody } from '../agents/agentAnchors';
import { errorText, t } from '../i18n';
import type { VaultStorage } from '../storage/vaultStorage';

export interface CreateAgentNoteDeps {
	app: App;
	vaultStorage: VaultStorage;
	folder: string;
	title: string;
	platform: AgentPlatform;
	description: string;
}

export type CreateAgentNoteResult =
	| { ok: true; file: TFile }
	| { ok: false; reason: 'empty-slug' | 'collision' | 'write-failed' };

export async function createAgentNote(deps: CreateAgentNoteDeps): Promise<CreateAgentNoteResult> {
	const { app, vaultStorage, folder, title, platform, description } = deps;

	const slug = slugify(title);
	if (!slug) {
		new Notice(t('create.agentEmptySlug'));
		return { ok: false, reason: 'empty-slug' };
	}

	// D-05: check collision explicitly, BEFORE writing — never rely solely on
	// createNote()'s error-message text to classify a failure. The try/catch
	// around createNote() below still exists as defense in depth and maps any
	// write-time failure (e.g. a race, or a corrupted-frontmatter throw) to
	// 'write-failed' rather than misreporting it as a collision.
	const path = normalizePath(`${normalizePath(folder)}/${slug}.md`);
	if (app.vault.getAbstractFileByPath(path)) {
		new Notice(t('create.collision', { path }));
		return { ok: false, reason: 'collision' };
	}

	try {
		// D-17: a reference-only platform gets the 5th section appended so the
		// note declares that on its own page.
		const body = isReferenceOnly(platform)
			? appendReferenceNoticeSection(generateAgentBody())
			: generateAgentBody();
		const file = await vaultStorage.createNote(folder, slug, body, () => buildAgentFrontmatter(platform, description));
		return { ok: true, file };
	} catch (error) {
		new Notice(t('create.agentFailed', { error: errorText(error) }));
		return { ok: false, reason: 'write-failed' };
	}
}
