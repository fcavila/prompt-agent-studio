/**
 * A "target" is one tool that loads agents or skills from files on disk. Each
 * one is described by data (its folder layout and its fields), so writing,
 * importing, status and quality checks share a single implementation.
 */

export type NoteKind = 'agent' | 'skill';

export type AgentTargetId = 'claude-code' | 'codex' | 'copilot' | 'gemini-cli' | 'cursor' | 'opencode' | 'goose';
export type SkillTargetId = 'claude-skills' | 'agents-skills' | 'cline-skills';
export type TargetId = AgentTargetId | SkillTargetId;

/**
 * How a value is written:
 *  - `csv` / `spaced`: a string; a list in the note is joined.
 *  - `list`: a YAML list; a comma-separated string in the note is split.
 *  - the rest as named. A value of the wrong type is left out, never guessed.
 */
export type FieldType = 'string' | 'csv' | 'spaced' | 'list' | 'number' | 'boolean';

export interface TargetField {
	/** Property in the note. Prefixed per tool: models and tool names are never translated between tools. */
	property: string;
	/** Key in the generated file. */
	key: string;
	type: FieldType;
	/** Known values. Another value is still written, with a warning: tools add options faster than this list. */
	values?: readonly string[];
}

/** What a note contributes to a generated file. */
export interface NoteSource {
	kind: NoteKind;
	/** The note's filename without extension; file names and `name` derive from it. */
	baseName: string;
	description: string;
	instructions: string;
	frontmatter: Record<string, unknown>;
}

/** What a file on disk contributes to an imported note. */
export interface ParsedFile {
	name: string;
	description: string;
	instructions: string;
	/** Note Properties recovered from the file. */
	properties: Record<string, unknown>;
	/** Keys the plugin does not manage. They stay in the file when it is rewritten. */
	unmanaged: string[];
}

export interface Target {
	id: TargetId;
	label: string;
	kind: NoteKind;
	folderExample: string;
	/** Where the tool looks by default, inside the user's home folder. Absent when it only reads from projects. */
	homeFolder?: string;
	/** The tool rejects the file without a description. */
	needsDescription: boolean;
	fields: readonly TargetField[];
	/** Longest accepted instructions, in characters. */
	maxInstructions?: number;
	/** Path relative to the target's folder, with `/`; empty when the title leaves no usable name. */
	fileFor(baseName: string): string;
	/** The note name a relative path corresponds to, or null when the file is not this target's. */
	baseNameOf(relativePath: string): string | null;
	/** `existing` is the current file: keys the plugin does not manage are carried over from it. */
	render(source: NoteSource, existing?: string): string;
	/** The file as the plugin would write it, so formatting alone never counts as a change. Throws like `parse`. */
	normalize(text: string): string;
	/** Throws when the file cannot be read as this format. */
	parse(text: string): ParsedFile;
}
