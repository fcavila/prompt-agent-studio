/**
 * Pure, dependency-free title-to-filename sanitizer.
 *
 * Deliberately has NO `obsidian` import (RESEARCH.md: "no Obsidian API
 * needed, keeps it independently unit-testable"). `normalizePath()` from
 * the `obsidian` package only normalizes path separators — it does NOT
 * strip path-traversal sequences, so that stripping happens here, before
 * any vault path is ever constructed (threat T-01-01, V5 Input Validation).
 */

const INVALID_FILENAME_CHARS = /[\\/:*?"<>|#^[\]]/g;

/**
 * Cap on generated slug length. Most filesystems limit a single filename
 * component to 255 bytes; keeping well under that (plus the appended `.md`
 * and folder path in vaultStorage.ts) avoids a native OS-level
 * `ENAMETOOLONG`-style error surfacing as a raw, unfriendly message to the
 * user (WR-02).
 */
const MAX_SLUG_LENGTH = 100;

export function slugify(title: string): string {
	return (
		title
			.normalize('NFKD')
			.replace(/[̀-ͯ]/g, '') // strip accents (e.g. "reunião" -> "reuniao")
			// WR-02 (08-REVIEW.md): invalid chars are stripped BEFORE the ".."
			// removal below, not after. Removing invalid chars first collapses a
			// title like ".\." (dot, invalid separator, dot) into a real, adjacent
			// ".." BEFORE the traversal-sequence removal runs, instead of leaving
			// it to be reassembled afterwards by the removal of a char sitting
			// between two lone dots (which the old order let survive as "..").
			.replace(INVALID_FILENAME_CHARS, '')
			// Strip path-traversal sequences. Matches "..".
			.replace(/\.\./g, '')
			.trim()
			.toLowerCase()
			.replace(/\s+/g, '-')
			.replace(/-+/g, '-')
			// Strip any leading path separators/hyphens left over from a
			// traversal-style title (e.g. a leading "/" or "\") plus edge hyphens.
			.replace(/^[-/\\]+|-$/g, '')
			.slice(0, MAX_SLUG_LENGTH)
			// Truncation above can leave a dangling trailing hyphen; strip it.
			.replace(/-$/, '')
	);
}
