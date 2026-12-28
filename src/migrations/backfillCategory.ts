import type { App } from 'obsidian';
import type { VaultStorage } from '../storage/vaultStorage';
import { defaultCategory } from '../storage/frontmatterSchema';

/**
 * D-06 one-time migration: backfills `category: "Geral"` onto every
 * pre-existing `type: prompt` note (created in Phases 1-3, before the
 * `category` field existed) that doesn't have one yet. Idempotent by design
 * (the `fm.category === undefined` guard inside the mutator means re-running
 * this on an already-migrated note is a no-op) and resumable (a per-note
 * try/catch means one corrupted note's failure never aborts the rest of the
 * loop — RESEARCH.md Pitfall 4). Does NOT set the `categoryMigrationComplete`
 * flag itself — that's the caller's (`main.ts`) responsibility, set only
 * after this function's returned promise resolves, never mid-loop.
 */
export async function backfillCategory(app: App, vaultStorage: VaultStorage): Promise<void> {
	// IN-01 (04-REVIEW.md): a Properties field left blank serializes as
	// `category: null` (key present, value null), not as an absent key —
	// treat both as "missing", otherwise those notes would permanently skip
	// the one-shot migration once the completion flag is set.
	const files = app.vault.getMarkdownFiles().filter((f) => {
		const fm = app.metadataCache.getFileCache(f)?.frontmatter;
		return fm?.type === 'prompt' && (fm?.category === undefined || fm?.category === null);
	});

	for (const file of files) {
		try {
			await vaultStorage.updateFrontMatter(file, (fm) => {
				if (fm.category === undefined || fm.category === null) {
					fm.category = defaultCategory();
				}
			});
		} catch {
			// Best-effort — a note with corrupted/unparsable frontmatter must not
			// abort migration of the rest. The undefined-guard above makes a
			// future retry (next onload, since the flag never got set) naturally
			// idempotent and complete the remaining work.
		}
	}
}
