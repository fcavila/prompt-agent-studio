export interface DiffLine {
	kind: 'same' | 'added' | 'removed';
	text: string;
}

/** Above this many cells the exact comparison would freeze the interface. */
const MAX_CELLS = 4_000_000;

export function splitLines(text: string): string[] {
	return text === '' ? [] : text.replace(/\r\n/g, '\n').split('\n');
}

/** Line diff by longest common subsequence. Line endings are ignored. */
export function lineDiff(before: string, after: string): DiffLine[] {
	const a = splitLines(before);
	const b = splitLines(after);
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	const same = (lines: string[]): DiffLine[] => lines.map((text) => ({ kind: 'same', text }));
	return [
		...same(a.slice(0, start)),
		...middleDiff(a.slice(start, endA), b.slice(start, endB)),
		...same(a.slice(endA)),
	];
}

function middleDiff(a: string[], b: string[]): DiffLine[] {
	const removed = (text = ''): DiffLine => ({ kind: 'removed', text });
	const added = (text = ''): DiffLine => ({ kind: 'added', text });
	if (a.length * b.length > MAX_CELLS) return [...a.map(removed), ...b.map(added)];

	const width = b.length + 1;
	/** `lengths[i * width + j]`: longest common subsequence of `a` from i and `b` from j. */
	const lengths = new Uint32Array((a.length + 1) * width);
	const at = (i: number, j: number) => lengths[i * width + j] ?? 0;
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lengths[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
		}
	}

	const out: DiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			out.push({ kind: 'same', text: a[i] ?? '' });
			i++;
			j++;
		} else if (at(i + 1, j) >= at(i, j + 1)) {
			out.push(removed(a[i++]));
		} else {
			out.push(added(b[j++]));
		}
	}
	return [...out, ...a.slice(i).map(removed), ...b.slice(j).map(added)];
}

export type DiffRow = DiffLine | { kind: 'gap'; count: number };

/** Hides long unchanged stretches, keeping `context` lines around each change. */
export function collapseDiff(lines: DiffLine[], context = 3): DiffRow[] {
	const keep = new Set<number>();
	lines.forEach((line, index) => {
		if (line.kind === 'same') return;
		for (let near = index - context; near <= index + context; near++) keep.add(near);
	});
	const rows: DiffRow[] = [];
	let hidden = 0;
	lines.forEach((line, index) => {
		if (!keep.has(index)) {
			hidden++;
			return;
		}
		if (hidden > 0) rows.push({ kind: 'gap', count: hidden });
		hidden = 0;
		rows.push(line);
	});
	if (hidden > 0) rows.push({ kind: 'gap', count: hidden });
	return rows;
}
