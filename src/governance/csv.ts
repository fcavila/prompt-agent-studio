/** Text for a spreadsheet. Every field is quoted, and none can start a formula. */

export type Cell = string | number | undefined;

/** Excel and others run a cell that starts with one of these, full-width forms included. */
const FORMULA = /^\s*[=+\-@\t\r＝＋－＠]/;

function field(value: Cell, decimalComma: boolean): string {
	if (typeof value === 'number') return `"${decimalComma ? String(value).replace('.', ',') : value}"`;
	const text = value ?? '';
	return `"${(FORMULA.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}

/** `decimalComma`: as spreadsheets in Portuguese expect, with `;` between the fields. */
export function toCsv(rows: Cell[][], decimalComma: boolean): string {
	const lines = rows.map((row) => row.map((value) => field(value, decimalComma)).join(decimalComma ? ';' : ','));
	// The mark at the start tells Excel that the accents are in UTF-8.
	return `\uFEFF${lines.join('\r\n')}\r\n`;
}
