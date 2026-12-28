import { slugify } from '../storage/slugify';

const MAX_SKILL_NAME = 64;

/** Lowercase letters, numbers and single hyphens: the strictest rule among the targets (Agent Skills). */
export function strictName(baseName: string): string {
	return slugify(baseName)
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, MAX_SKILL_NAME)
		.replace(/^-+|-+$/g, '');
}

/**
 * Keeps the name already in an agent file when it only differs in style
 * (`pr_explorer` for `pr-explorer`): other files may refer to it.
 */
export function keepEquivalentName(name: string, current: unknown): string {
	return typeof current === 'string' && strictName(current) === strictName(name) ? current : name;
}

export function flatFile(name: string, extension: string): string {
	return name ? `${name}${extension}` : '';
}

/** The base name of `<name><extension>` sitting directly in the folder. */
export function flatBaseName(relativePath: string, extension: string): string | null {
	if (relativePath.includes('/') || !relativePath.endsWith(extension)) return null;
	return relativePath.slice(0, -extension.length) || null;
}
