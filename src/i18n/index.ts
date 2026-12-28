import { getLanguage } from 'obsidian';
import { en } from './en';
import type { MessageKey } from './en';
import { ptBR } from './ptBR';

export type { MessageKey };

/** Translates `key` into Obsidian's own display language (Portuguese or, for anything else, English). */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
	const dictionary = getLanguage().toLowerCase().startsWith('pt') ? ptBR : en;
	return dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) => {
		const value = params[name];
		return value === undefined ? match : String(value);
	});
}

export function errorText(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error);
	// The sentence around it already names the plugin.
	return text.replace(/^Prompt and Agent Studio: /, '');
}
