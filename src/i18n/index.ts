import { getLanguage } from 'obsidian';
import { en } from './en';
import type { MessageKey } from './en';
import { ptBR } from './ptBR';

export type { MessageKey };

export const LANGUAGE_CHOICES = ['auto', 'en', 'pt'] as const;
/** `auto` follows Obsidian: Portuguese when it is in Portuguese, English for anything else. */
export type LanguageChoice = (typeof LANGUAGE_CHOICES)[number];

let choice: LanguageChoice = 'auto';

export function setLanguage(next: LanguageChoice): void {
	choice = next;
}

export function currentLanguage(): 'en' | 'pt' {
	if (choice !== 'auto') return choice;
	return getLanguage().toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
	const dictionary = currentLanguage() === 'pt' ? ptBR : en;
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
