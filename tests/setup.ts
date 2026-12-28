/** What every window of Obsidian has, and Node does not. Some tests put their own in its place. */
(globalThis as { window?: unknown }).window = {
	setTimeout: globalThis.setTimeout,
	clearTimeout: globalThis.clearTimeout,
	setInterval: globalThis.setInterval,
	clearInterval: globalThis.clearInterval,
};
