/** Local dates as text, so they sort, compare and read the same in any note. */

const two = (value: number) => String(value).padStart(2, '0');

export function dateText(date: Date): string {
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function dateTimeText(date: Date): string {
	return `${dateText(date)} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

export function daysFromNow(days: number): string {
	const date = new Date();
	date.setDate(date.getDate() + days);
	return dateText(date);
}
