/**
 * Plugin settings shape.
 *
 * `providerKeys` is legacy: 1.0 stored API keys here (`StoredKey` on desktop,
 * a plain string on mobile). 1.2 reads it only to migrate; see
 * `providerKeys.ts`. The folders, sync marks and instruction files describe
 * this computer's disk, so `deviceState.ts` keeps them out of the synced
 * `data.json`.
 */

import type { GovernanceSettings } from '../governance';
import type { LanguageChoice } from '../i18n';
import type { ProviderId, ProviderProfile } from '../providers/profiles';
import { LEGACY_ROOT_FOLDER } from '../storage/paths';
import type { NoteLanguage } from '../storage/paths';
import type { TargetId } from '../targets/types';

/** Large enough to leave room for the model's reasoning as well as the answer. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 16000;
export const DEFAULT_TIMEOUT_MINUTES = 10;

export interface StoredKey {
	iv: string;
	tag: string;
	ciphertext: string;
}

/** One provider on this device; see `providerKeys.ts`. */
export interface ProviderBinding {
	/** Name of a secret in Obsidian's keychain. Empty: no key. Absent: the default name. */
	secret?: string;
	/** Origin of the address approved for it, such as `https://openrouter.ai`. */
	server?: string;
}

/**
 * Phase 8 (D-10/D-11) — the last-sync mark for one agent note's Claude Code
 * file sync. `hash`/`mtimeMs` describe the file as written by THIS plugin at
 * `syncedAt`; a later sync compares `mtimeMs` as a cheap fast path and falls
 * back to `hash` (the sole authority) if it disagrees — mtime alone is not
 * trusted (RESEARCH.md Pattern 2, PROJECT.md's "guarda de índice é fast
 * path, nunca autoridade" precedent from Phase 4).
 */
export interface ClaudeCodeSyncMark {
	hash: string;
	mtimeMs: number;
	targetPath: string;
	syncedAt: string;
}

/**
 * Where the changelog recorder writes each stamp line.
 * - `'note'` (default, original behavior): inside the agent note's own
 *   `<!-- pas:changelog -->` region, plus the `updated` Property.
 * - `'external'`: in a separate note, `<changelogFolder>/<basename>-changelog.md`,
 *   inside its `<!-- pas:carimbos -->` block. The agent note itself receives
 *   no write at all (not even `updated`), so it holds only its current
 *   definition and the history lives elsewhere.
 */
export type ChangelogTarget = 'note' | 'external';

export const CHANGELOG_TARGETS: ChangelogTarget[] = ['note', 'external'];

export const SENSITIVE_DATA_MODES = ['ask', 'codes', 'off'] as const;
export type SensitiveDataMode = (typeof SENSITIVE_DATA_MODES)[number];

export interface PluginSettings {
	providerKeys: Partial<Record<ProviderId, StoredKey | string>>;
	/** D-06 migration completion flag — set true only after backfillCategory()'s full loop finishes (never mid-loop, Pitfall 4), so an interrupted migration resumes on the next load instead of being skipped. */
	categoryMigrationComplete: boolean;
	/** D-01 — single global destination folder (e.g. `.claude/agents`) for every `claude-code` agent note's file sync. Empty string means "not configured" — `checkSyncFolder()` (D-02) refuses rather than treating this as a default path. */
	claudeCodeSyncFolder: string;
	/**
	 * D-11 — last-sync marks, keyed by the NOTE's vault path (`file.path`),
	 * NOT by slug and NOT stored as a Property on the note itself. Two
	 * deliberate reasons: (a) writing this to frontmatter would trigger the
	 * Phase 6 changelog listener, whose D-12 comparison scope includes
	 * frontmatter; (b) this mark is local-machine state describing a file
	 * that only exists on THIS machine's disk — syncing it to another
	 * machine via OneDrive would assert something false there. Keying by
	 * note path (not slug) also means two notes that happen to slugify to
	 * the same filename (RESEARCH.md Pitfall 1) never share a mark, even
	 * though they'd target the same file on disk.
	 */
	claudeCodeSyncMarks: Record<string, ClaudeCodeSyncMark>;
	/** Same two things for every other target. `targets/targetState.ts` hides the difference. */
	targetFolders?: Partial<Record<TargetId, string>>;
	targetMarks?: Partial<Record<TargetId, Record<string, ClaudeCodeSyncMark>>>;
	/** Files each instructions note writes its block into: note path → file path → hash of the block last written. */
	instructionFiles?: Record<string, Record<string, string>>;
	/** Display language of the plugin. */
	language?: LanguageChoice;
	/** Folder that holds everything the plugin creates in the vault, and the language those files are written in. See `storage/paths.ts`. */
	rootFolder: string;
	noteLanguage: NoteLanguage;
	/** Servers the user added. The built-in providers are not in it. */
	providers?: ProviderProfile[];
	providerBindings?: Record<ProviderId, ProviderBinding>;
	requestTimeoutMinutes?: number;
	maxOutputTokens?: number;
	/** What to do with personal and secret data found in a text about to be sent. Absent: ask. */
	sensitiveData?: SensitiveDataMode;
	/** One per line. Notes in these folders, or with these tags, are only sent to this same computer. */
	privateFolders?: string;
	privateTags?: string;
	/** In US$, for this device. */
	dailyLimitUsd?: number;
	monthlyLimitUsd?: number;
	/** Run notes keep the numbers and leave out every text. */
	metricsOnly?: boolean;
	/** Prices typed by the user, one per line: see `runs/pricing.ts`. */
	modelPrices?: string;
	/** Also keeps a `type: run` note for each "Run prompt". Tests always keep theirs. */
	recordRuns?: boolean;
	/** False until the setup guide was finished or closed in this vault. An install older than 2.2 never sees it by itself. */
	setupDone?: boolean;
	/** Set once the runs Base was offered, so deleting it is final. */
	runsBaseShipped?: boolean;
	/** Set once the example Base was offered, so deleting it is final. */
	exampleBaseShipped?: boolean;
	/** The paid module's own choices. The license is never here. */
	governance?: GovernanceSettings;
	/** See `ChangelogTarget`. Defaults to `'note'` so an existing install keeps its behavior until the user opts in. */
	changelogTarget: ChangelogTarget;
	/** Vault-relative folder for `'external'` changelogs. Unlike `claudeCodeSyncFolder`, an empty value is never stored — it falls back to `changelogsFolder()`, since this folder lives inside the vault and the plugin may create it. */
	changelogFolder: string;
}

/** The settings of an install older than 2.2. A new one starts from `newInstallFormat()` in `main.ts`. */
export const DEFAULT_SETTINGS: PluginSettings = {
	providerKeys: {},
	categoryMigrationComplete: false,
	claudeCodeSyncFolder: '',
	claudeCodeSyncMarks: {},
	changelogTarget: 'note',
	rootFolder: LEGACY_ROOT_FOLDER,
	noteLanguage: 'pt',
	changelogFolder: `${LEGACY_ROOT_FOLDER}/Versionamento`,
};
