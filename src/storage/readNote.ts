import { getFrontMatterInfo, parseYaml } from 'obsidian';

export interface ParsedNote {
	/** `{}` when the note has no frontmatter. */
	frontmatter: Record<string, unknown>;
	/** Offset where the body starts, for callers that splice text back in. */
	bodyStart: number;
	body: string;
}

/**
 * Pure read of a note's Properties and body. Use this instead of
 * `processFrontMatter()` whenever nothing will be written: that API
 * re-serializes the YAML block even when the callback only reads.
 * Throws on malformed YAML.
 */
export function readNote(raw: string): ParsedNote {
	const info = getFrontMatterInfo(raw);
	const parsed: unknown = info.exists ? parseYaml(info.frontmatter) : null;
	return {
		frontmatter: parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {},
		bodyStart: info.contentStart,
		body: raw.slice(info.contentStart),
	};
}
