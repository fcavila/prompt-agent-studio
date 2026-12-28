import { Setting } from 'obsidian';

/** One row of the settings tab. Obsidian 1.13 and later draws it, and finds it by name and description in its search. */
export interface SettingsRow {
	name: string;
	desc?: string;
	searchable?: boolean;
	render: (row: Setting) => void;
}

export interface SettingsSection {
	type: 'group';
	heading?: string;
	items: SettingsRow[];
}

/** The text that opens a section. */
export const introRow = (desc: string): SettingsRow => ({ name: '', desc, searchable: false, render: () => undefined });

/** Each row writes its own name and description too, so that it is complete whoever creates it. */
export function prepared(sections: SettingsSection[]): SettingsSection[] {
	return sections.map((section) => ({
		...section,
		items: section.items.map((item) => ({
			...item,
			render: (row: Setting): void => {
				row.setName(item.name);
				if (item.desc) row.setDesc(item.desc);
				item.render(row);
			},
		})),
	}));
}

/** Draws prepared sections in Obsidian 1.11 and 1.12, which do not do it themselves. */
export function drawSections(containerEl: HTMLElement, sections: SettingsSection[]): void {
	for (const { heading, items } of sections) {
		if (heading) new Setting(containerEl).setName(heading).setHeading();
		for (const item of items) item.render(new Setting(containerEl));
	}
}
