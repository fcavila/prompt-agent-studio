import { requireApiVersion } from 'obsidian';
import type { ButtonComponent } from 'obsidian';

/** Obsidian 1.13 has its own style for buttons that are hard to undo. Before it, there was only this class. */
export function markDestructive(button: ButtonComponent): ButtonComponent {
	if (requireApiVersion('1.13.0')) return button.setDestructive();
	return button.setClass('mod-warning');
}
