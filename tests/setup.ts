/**
 * What every window of Obsidian has, and Node does not. Some tests add to it.
 * Looked up on each call, so that the fake timers of Jest are used too.
 */
(globalThis as { window?: unknown }).window = {
	setTimeout: (run: () => void, ms?: number) => setTimeout(run, ms),
	clearTimeout: (id?: NodeJS.Timeout) => clearTimeout(id),
	setInterval: (run: () => void, ms?: number) => setInterval(run, ms),
	clearInterval: (id?: NodeJS.Timeout) => clearInterval(id),
};
