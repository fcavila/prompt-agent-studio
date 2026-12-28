/** The Base that lists everything with its record. Created once, never rewritten: the user may change it. */

import { noteLanguage, rootFolder } from '../storage/paths';
import { propertyName } from '../storage/properties';
import type { PropertyKey } from '../storage/properties';

export const inventoryFileName = () => (noteLanguage() === 'pt' ? 'inventario-de-ia.base' : 'ai-inventory.base');
export const inventoryPath = () => `${rootFolder()}/${inventoryFileName()}`;

const COLUMNS: ReadonlyArray<[PropertyKey, { en: string; pt: string }]> = [
	['govOwner', { en: 'Owner', pt: 'Responsável' }],
	['govPurpose', { en: 'Purpose', pt: 'Finalidade' }],
	['govData', { en: 'Data', pt: 'Dados' }],
	['govRisk', { en: 'Risk', pt: 'Risco' }],
	['govStatus', { en: 'Status', pt: 'Situação' }],
	['govValidUntil', { en: 'Approved until', pt: 'Aprovado até' }],
];

export function generateInventoryBase(): string {
	const language = noteLanguage();
	const say = (en: string, pt: string) => (language === 'pt' ? pt : en);
	const headings = COLUMNS.map(([key, name]) => `  note.${propertyName(key)}:\n    displayName: "${name[language]}"`);
	const order = ['file.name', 'type', ...COLUMNS.map(([key]) => propertyName(key))].map((name) => `      - ${name}`).join('\n');
	const missing = (['govOwner', 'govPurpose', 'govData', 'govRisk'] as const).map((key) => `        - '!${propertyName(key)}'`);
	return `filters:
  or:
    - 'type == "prompt"'
    - 'type == "agent"'
    - 'type == "skill"'
    - 'type == "instructions"'
properties:
  note.type:
    displayName: "${say('Type', 'Tipo')}"
${headings.join('\n')}
views:
  - type: table
    name: "${say('Everything', 'Tudo')}"
    order:
${order}
  - type: table
    name: "${say('By risk', 'Por risco')}"
    groupBy:
      property: ${propertyName('govRisk')}
      direction: ASC
    order:
${order}
  - type: table
    name: "${say('Incomplete record', 'Ficha incompleta')}"
    filters:
      or:
${missing.join('\n')}
    order:
${order}
`;
}
