/**
 * Hand-rolled minimal in-memory stand-in for the `obsidian` package's
 * Vault/FileManager/TFile surface — just enough for VaultStorage's tests
 * (RESEARCH.md Validation Architecture: hand-rolled mocks are the decided
 * approach; `jest-environment-obsidian` is deliberately excluded as
 * pre-release/immature). Mapped via jest.config.js moduleNameMapper.
 *
 * `processFrontMatter` mirrors the real object-based, colon-safe behavior:
 * it parses the note's existing frontmatter block into a plain object,
 * hands that object to the caller's mutator fn, then re-serializes it back
 * into the note's raw text — auto-quoting any string value containing a
 * colon, exactly like Obsidian's real `js-yaml`-backed serializer.
 */

import { parse, stringify } from 'yaml';

export function normalizePath(path: string): string {
	return path
		.replace(/\\/g, '/')
		.replace(/\/+/g, '/')
		.replace(/^\//, '')
		.replace(/\/$/, '');
}

/**
 * Phase 4 addition (Wave 0 gap, RESEARCH.md Pattern 3): minimal `FileStats`
 * shape so `TFile.stat.mtime` (D-11 recency ordering) has something real to
 * read. `basename` is derived from `path` via a getter rather than a second
 * constructor arg, since every existing call site only ever passes `path`.
 */
export interface FileStats {
	ctime: number;
	mtime: number;
	size: number;
}

export class TFile {
	constructor(
		public path: string,
		public stat: FileStats = { ctime: 0, mtime: 0, size: 0 }
	) {}

	get basename(): string {
		const name = this.path.split('/').pop() ?? this.path;
		return name.replace(/\.md$/, '');
	}

	/** Phase 6 addition (06-07, gap closure): mirrors real `TFile.extension` — the part of the path after the last dot, no dot, empty string when there isn't one. */
	get extension(): string {
		const name = this.path.split('/').pop() ?? this.path;
		const dotIndex = name.lastIndexOf('.');
		if (dotIndex === -1) return '';
		return name.slice(dotIndex + 1);
	}
}

export class TFolder {
	constructor(public path: string) {}
}

/** Real YAML since 2.0: generated files hold numbers, booleans and hyphenated keys, which the old toy parser lost. */
function serializeFrontmatter(fm: Record<string, unknown>): string {
	return stringify(fm, { lineWidth: 0 });
}

function parseFrontmatterText(text: string): Record<string, unknown> {
	return (parse(text) ?? {}) as Record<string, unknown>;
}

/** Splits raw note text into its frontmatter object + remaining body. */
export function splitFrontmatter(raw: string): { frontmatter: Record<string, unknown>; body: string } {
	if (!raw.startsWith('---\n')) {
		return { frontmatter: {}, body: raw };
	}
	const end = raw.indexOf('\n---\n', 4);
	if (end === -1) {
		return { frontmatter: {}, body: raw };
	}
	const fmText = raw.slice(4, end);
	const body = raw.slice(end + 5);
	return { frontmatter: parseFrontmatterText(fmText), body };
}

/**
 * Phase 6 addition (06-02, Wave 0 gap): mirrors real `obsidian`'s
 * `FrontMatterInfo` shape (`node_modules/obsidian/obsidian.d.ts` ~line 3250)
 * — `frontmatter` is the RAW unparsed text between the `---` delimiters,
 * `contentStart` is the offset where the body begins (past the closing
 * `---\n`). Deliberately reuses the exact same slicing offsets as
 * `splitFrontmatter()` above rather than a second implementation.
 */
export interface FrontMatterInfo {
	exists: boolean;
	frontmatter: string;
	from: number;
	to: number;
	contentStart: number;
}

/**
 * Phase 6 addition (06-02, Wave 0 gap): module-level stand-in for real
 * `obsidian`'s `getFrontMatterInfo()`. `VaultStorage.editBodyAndFrontMatter()`
 * uses this (not a hand-rolled regex) to find where the body starts, so a
 * body containing a literal `---` line is never mistaken for a second
 * frontmatter delimiter (threat T-06-08).
 */
export function getFrontMatterInfo(content: string): FrontMatterInfo {
	if (!content.startsWith('---\n')) {
		return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
	}
	const end = content.indexOf('\n---\n', 4);
	if (end === -1) {
		return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
	}
	return { exists: true, frontmatter: content.slice(4, end), from: 4, to: end, contentStart: end + 5 };
}

/**
 * Phase 6 addition (06-02, Wave 0 gap): module-level stand-ins for real
 * `obsidian`'s `parseYaml`/`stringifyYaml`. Delegate to the existing
 * `parseFrontmatterText`/`serializeFrontmatter` helpers above rather than
 * duplicating the colon-quoting logic that mirrors threat T-01-02.
 */
export function parseYaml(yaml: string): Record<string, unknown> {
	return parseFrontmatterText(yaml);
}

export function stringifyYaml(obj: Record<string, unknown>): string {
	return serializeFrontmatter(obj);
}

/**
 * Phase 6 addition (06-02, Wave 0 gap): stand-in for real `obsidian`'s
 * `debounce()`/`Debouncer<T, V>` (`node_modules/obsidian/obsidian.d.ts`
 * ~line 2232). Uses real `setTimeout`/`clearTimeout` so `jest.useFakeTimers()`
 * can drive it. `resetTimer` semantics: `true` = every call clears and
 * reschedules ("wait N ms of silence"); `false` = a call during an already-
 * pending window updates the args that will fire but does not restart the
 * timer. `.run()` is the flush the D-14 `onunload()` handler needs — if a
 * call is pending, it fires `cb` immediately with the last-seen args.
 */
export interface Debouncer<T extends unknown[], V> {
	(...args: T): Debouncer<T, V>;
	cancel(): Debouncer<T, V>;
	run(): Debouncer<T, V>;
}

export function debounce<T extends unknown[], V>(
	cb: (...args: T) => V,
	timeout = 0,
	resetTimer = false
): Debouncer<T, V> {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pendingArgs: T | null = null;

	const fire = (): void => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
		if (pendingArgs !== null) {
			const args = pendingArgs;
			pendingArgs = null;
			cb(...args);
		}
	};

	const debounced = ((...args: T) => {
		pendingArgs = args;
		if (timer === null || resetTimer) {
			if (timer !== null) {
				clearTimeout(timer);
			}
			timer = setTimeout(fire, timeout);
		}
		return debounced;
	}) as Debouncer<T, V>;

	debounced.cancel = (): Debouncer<T, V> => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
		pendingArgs = null;
		return debounced;
	};

	debounced.run = (): Debouncer<T, V> => {
		fire();
		return debounced;
	};

	return debounced;
}

export class Vault {
	private contents = new Map<string, string>();
	private folders = new Set<string>();
	private hiddenFromIndex = new Set<string>();
	private mtimes = new Map<string, number>();
	private clock = 0;
	private listeners: Record<string, Array<(...args: never[]) => void>> = {};

	/**
	 * Phase 6 addition (06-02, Wave 0 gap): counts every `process()` entry.
	 * This is the literal instrument that proves D-16 ("body + frontmatter
	 * written in the SAME `Vault.process()` call") — a test asserts this
	 * increases by exactly 1 across a single `editBodyAndFrontMatter()` call.
	 */
	processCallCount = 0;

	/**
	 * Plan 04-08 addition (G-04-1 root-cause repro): the filesystem-side
	 * oracle, deliberately independent of the `folders`/`contents`
	 * index above — mirrors the real Obsidian `DataAdapter`, which reads the
	 * actual disk rather than the vault's in-memory file index. `exists()`
	 * reports true whenever the path is known to either `folders` or
	 * `contents`, REGARDLESS of whether `hideFromIndex()` (below) has hidden
	 * it from `getAbstractFileByPath()` — this divergence is the whole
	 * point: it is what lets `VaultStorage.ensureFolder()`'s adapter-based
	 * catch path be exercised at all.
	 */
	adapter = {
		exists: async (normalizedPath: string): Promise<boolean> =>
			this.folders.has(normalizedPath) || this.contents.has(normalizedPath),
	};

	private nextMtime(): number {
		this.clock += 1;
		return this.clock;
	}

	private makeTFile(path: string): TFile {
		const mtime = this.mtimes.get(path) ?? 0;
		return new TFile(path, { ctime: mtime, mtime, size: (this.contents.get(path) ?? '').length });
	}

	getFileByPath(path: string): TFile | null {
		const file = this.getAbstractFileByPath(path);
		return file instanceof TFile ? file : null;
	}

	getAbstractFileByPath(path: string): TFile | TFolder | null {
		// Plan 04-08 addition (G-04-1): a hidden path is reported absent from
		// the index even though `adapter.exists()` still sees it — the exact
		// cold-start divergence (folder is on disk, vault index hasn't caught
		// up yet) that this plan's mock additions exist to model.
		if (this.hiddenFromIndex.has(path)) return null;
		if (this.contents.has(path)) return this.makeTFile(path);
		if (this.folders.has(path)) return new TFolder(path);
		return null;
	}

	/**
	 * Plan 04-08 addition (G-04-1 root-cause repro): models "the folder/file
	 * exists on disk but the vault's in-memory file index hasn't indexed it
	 * yet" — the cold-start condition that produced G-04-1. There is no
	 * real-Obsidian counterpart to this method; it is the mock-only knob
	 * that the mock previously could not express, which is why plan 04-06
	 * recorded being unable to write an automated test for the root cause.
	 */
	hideFromIndex(path: string): void {
		this.hiddenFromIndex.add(path);
	}

	async createFolder(path: string): Promise<TFolder> {
		// Plan 04-08 addition: mirrors what the real Obsidian adapter throws
		// when the folder already exists on disk (G-04-1's exact console
		// error string), so `VaultStorage.ensureFolder()`'s catch-and-verify
		// path has something real to catch. `create()` deliberately does NOT
		// get an equivalent throw — see tests/vaultStorage.test.ts's new
		// `ensureFolder` describe block for why the blast radius isn't worth
		// it here (293 pre-existing tests assume `create()` silently
		// overwrites).
		if (this.folders.has(path)) {
			throw new Error('Folder already exists.');
		}
		this.folders.add(path);
		return new TFolder(path);
	}

	async create(path: string, data: string): Promise<TFile> {
		this.contents.set(path, data);
		this.mtimes.set(path, this.nextMtime());
		return this.makeTFile(path);
	}

	async read(file: TFile): Promise<string> {
		return this.contents.get(file.path) ?? '';
	}

	/** Phase 4 addition (Wave 0 gap, RESEARCH.md Pattern 3): delegates to `read()` — the mock has no on-disk/cache distinction to preserve, unlike real Obsidian's cached-vs-disk read. */
	async cachedRead(file: TFile): Promise<string> {
		return this.read(file);
	}

	async delete(file: TFile): Promise<void> {
		this.contents.delete(file.path);
		this.mtimes.delete(file.path);
	}

	/**
	 * Phase 6 addition (06-09, gap closure): mirrors real Obsidian's
	 * `Vault.rename()` — moves the stored content/mtime from `file.path` to
	 * `newPath` and mutates `TFile.path` IN PLACE, exactly like the real
	 * Vault does (the fact `renamePath()`'s drained `handleSettled()` relies
	 * on — see `changelogListener.ts`). Deliberately does NOT dispatch the
	 * `rename` event itself — same "record the handler, let the test trigger
	 * it manually" convention `on()`/`trigger()` already establish above.
	 */
	async rename(file: TFile, newPath: string): Promise<void> {
		const oldPath = file.path;
		const content = this.contents.get(oldPath);
		if (content !== undefined) {
			this.contents.delete(oldPath);
			this.contents.set(newPath, content);
		}
		this.mtimes.delete(oldPath);
		this.mtimes.set(newPath, this.nextMtime());
		file.path = newPath;
	}

	renameFolder(from: string, to: string): void {
		const moved = (path: string) => (path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);
		this.contents = new Map([...this.contents].map(([path, content]) => [moved(path), content]));
		this.folders = new Set([...this.folders].map(moved));
	}

	async process(file: TFile, fn: (data: string) => string): Promise<string> {
		this.processCallCount += 1;
		const current = this.contents.get(file.path) ?? '';
		const next = fn(current);
		this.contents.set(file.path, next);
		this.mtimes.set(file.path, this.nextMtime());
		return next;
	}

	/** Phase 4 addition (Wave 0 gap, RESEARCH.md Pattern 3): every stored note as a TFile, mirroring real `Vault.getMarkdownFiles()`. */
	getFiles(): TFile[] {
		return this.getMarkdownFiles();
	}

	getMarkdownFiles(): TFile[] {
		return Array.from(this.contents.keys()).map((path) => this.makeTFile(path));
	}

	/**
	 * Phase 4 addition (Wave 0 gap, RESEARCH.md Pattern 3) — same "record
	 * handler, let test invoke it directly" convention as `InputElStub`
	 * above; registers a `'delete'`/`'rename'`/`'modify'` handler for a test
	 * to invoke manually rather than emulating real vault-event dispatch.
	 * `'modify'` is a Phase 6 addition (06-02) for the D-10/D-13 changelog
	 * listener.
	 */
	on(name: 'delete' | 'rename' | 'modify', handler: (...args: never[]) => void): void {
		if (!this.listeners[name]) {
			this.listeners[name] = [];
		}
		this.listeners[name].push(handler);
	}

	/**
	 * Phase 6 addition (06-02, Wave 0 gap): manual test-only trigger — invokes
	 * every handler registered for `name`, in registration order. This is the
	 * gancho that was missing: `listeners` is private with no accessor, so no
	 * test could previously fire a `Vault.on()` handler at all. Not an
	 * emulation of real Obsidian's dispatch machinery, just a deterministic
	 * hook for driving the D-10/D-13 changelog listener in tests.
	 */
	trigger(name: string, ...args: unknown[]): void {
		for (const handler of this.listeners[name] ?? []) {
			(handler as (...a: unknown[]) => void)(...args);
		}
	}

	/** Test hook (Phase 4 addition) — sets an explicit mtime for D-11 recency-ordering assertions, without waiting on the internal write clock. */
	setMtime(path: string, mtime: number): void {
		this.mtimes.set(path, mtime);
	}

	/** Phase 6 addition (06-07, gap closure): exposes the private `listeners` map's length for a given event name — the instrument `tests/mainChangelogWiring.test.ts` uses to prove a listener is (or isn't yet) registered. */
	listenerCount(name: string): number {
		return (this.listeners[name] ?? []).length;
	}
}

export class FileManager {
	constructor(private vault: Vault) {}

	async trashFile(file: TFile): Promise<void> {
		await this.vault.delete(file);
	}

	async renameFile(file: TFile | TFolder, newPath: string): Promise<void> {
		if (file instanceof TFile) return this.vault.rename(file, newPath);
		this.vault.renameFolder(file.path, newPath);
	}

	async processFrontMatter(file: TFile, fn: (frontmatter: Record<string, unknown>) => void): Promise<void> {
		const raw = await this.vault.read(file);
		const { frontmatter, body } = splitFrontmatter(raw);
		fn(frontmatter);
		const serialized = serializeFrontmatter(frontmatter);
		await this.vault.process(file, () => `---\n${serialized}---\n${body}`);
	}
}

/**
 * Phase 4 addition (Wave 0 gap, RESEARCH.md Pattern 3): minimal
 * `MetadataCache` stand-in — `getFileCache()` is test-writable via
 * `setFileCache()` (RESEARCH.md Wave 0 Gaps: "MetadataCache com
 * getFileCache(file) retorna { frontmatter } gravável por teste"), and
 * `on('changed', ...)` follows the same "record handler, let test invoke
 * directly" convention as `Vault.on()` / `InputElStub.addEventListener()`.
 */
export interface CachedMetadata {
	frontmatter?: Record<string, unknown>;
}

export class MetadataCache {
	private fileCache = new Map<string, CachedMetadata>();
	private listeners: Record<string, Array<(...args: never[]) => void>> = {};

	/** Test hook — sets what `getFileCache(file)` returns for `path`. */
	setFileCache(path: string, cache: CachedMetadata): void {
		this.fileCache.set(path, cache);
	}

	getFileCache(file: TFile): CachedMetadata | null {
		return this.fileCache.get(file.path) ?? null;
	}

	/** Set by a test that uses links. */
	getFirstLinkpathDest(_linkpath: string, _sourcePath: string): TFile | null {
		return null;
	}

	on(name: 'changed', handler: (...args: never[]) => void): void {
		if (!this.listeners[name]) {
			this.listeners[name] = [];
		}
		this.listeners[name].push(handler);
	}
}

/**
 * Phase 6 addition (06-07, gap closure): minimal `Workspace` stand-in —
 * just enough to drive `PromptAgentStudioPlugin.onload()`'s
 * `workspace.onLayoutReady()` deferral in a test. Mirrors real Obsidian's
 * documented behavior: `onLayoutReady(cb)` runs `cb` immediately if the
 * layout is already ready, otherwise queues it. `triggerLayoutReady()` is a
 * test-only hook (no real-Obsidian counterpart) that flips `layoutReady` and
 * drains the queue in registration order.
 */
export class Workspace {
	layoutReady = false;
	private queue: Array<() => void> = [];
	private listeners: Record<string, Array<(...args: unknown[]) => void>> = {};
	/** v1.2 addition — the note `getActiveFile()` reports; set directly by a test. */
	activeFile: TFile | null = null;

	getActiveFile(): TFile | null {
		return this.activeFile;
	}

	/** Paths; set by a test. */
	lastOpen: string[] = [];

	getLastOpenFiles(): string[] {
		return this.lastOpen;
	}

	/** v2.0 addition — no leaf is ever open unless a test says so. */
	getLeavesOfType(_type: string): Array<{ view: unknown }> {
		return [];
	}

	/** v1.2 addition — records `file-open` handlers; same convention as `Vault.on()`. */
	on(name: string, handler: (...args: unknown[]) => void): void {
		(this.listeners[name] ??= []).push(handler);
	}

	trigger(name: string, ...args: unknown[]): void {
		for (const handler of this.listeners[name] ?? []) handler(...args);
	}

	onLayoutReady(cb: () => void): void {
		if (this.layoutReady) {
			cb();
			return;
		}
		this.queue.push(cb);
	}

	/** Test hook — marks the layout ready and runs every queued callback, in order. */
	triggerLayoutReady(): void {
		this.layoutReady = true;
		const pending = this.queue;
		this.queue = [];
		for (const cb of pending) {
			cb();
		}
	}
}

/** v1.2 addition — in-memory stand-in for `App.secretStorage` (Obsidian 1.11.4). Rejects IDs the real API rejects. */
export class SecretStorage {
	private secrets = new Map<string, string>();

	setSecret(id: string, secret: string): void {
		if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid secret ID');
		this.secrets.set(id, secret);
	}

	getSecret(id: string): string | null {
		return this.secrets.get(id) ?? null;
	}

	listSecrets(): string[] {
		return Array.from(this.secrets.keys());
	}
}

/** v1.2 addition — drives `getLanguage()`; reset it in the test's own afterEach. */
export const language = { current: 'en' };

export function getLanguage(): string {
	return language.current;
}

export class App {
	vault = new Vault();
	fileManager = new FileManager(this.vault);
	metadataCache = new MetadataCache();
	workspace = new Workspace();
	secretStorage = new SecretStorage();
	private localStorage = new Map<string, string>();

	loadLocalStorage(key: string): unknown {
		const raw = this.localStorage.get(key);
		return raw === undefined ? null : JSON.parse(raw);
	}

	saveLocalStorage(key: string, data: unknown): void {
		this.localStorage.set(key, JSON.stringify(data));
	}
}

/**
 * Phase 6 addition (06-07, gap closure): minimal `Plugin` base-class
 * stand-in — just the surface `PromptAgentStudioPlugin.onload()` actually
 * touches (registerEvent/addCommand/addRibbonIcon/addSettingTab/loadData/
 * saveData), so the real subclass can be constructed and its `onload()` run
 * against this mock. `registerEvent`/`addCommand`/`addRibbonIcon`/
 * `addSettingTab` are no-ops — this mock's job is exercising the vault/
 * workspace side effects those calls have (via `App`), not the Obsidian
 * plugin-registration side effects themselves.
 */
/**
 * Playground Wave 0 addition (07-01, RESEARCH.md "Wave 0 Gaps"): minimal
 * `Component` base class — real `obsidian`'s `MarkdownRenderChild extends
 * Component`. `addChild()` pushes the child and immediately calls
 * `child.load()` (which runs the child's own `onload()`); `unload()` runs
 * `onunload()` then recursively unloads and clears every child — mirroring
 * the documented "if the containerEl of the child is ever removed, the
 * component's unload will be called" behavior D-12's cleanup depends on.
 */
export class Component {
	children: Component[] = [];

	addChild(child: Component): void {
		this.children.push(child);
		child.load();
	}

	load(): void {
		this.onload();
	}

	unload(): void {
		this.onunload();
		const pending = this.children;
		this.children = [];
		for (const child of pending) {
			child.unload();
		}
	}

	registerEvent(_ref: unknown): void {
		/* no-op — parity with the real Component surface */
	}

	onload(): void {
		/* no-op base — subclasses override */
	}

	onunload(): void {
		/* no-op base — subclasses override */
	}
}

/**
 * Playground Wave 0 addition (07-01): `MarkdownRenderChild` — the widget's
 * base class. Real Obsidian's constructor takes and exposes `containerEl`.
 */
export class MarkdownRenderChild extends Component {
	constructor(public containerEl: ElementStub) {
		super();
	}
}

/**
 * Playground Wave 0 addition (07-01): `MarkdownRenderer.render` stand-in —
 * a bare `jest.fn()` resolving `undefined`, same "drivable per-test"
 * convention as `requestUrl` below. `reset()` clears call history AND
 * restores the resolved-undefined default.
 */
export class MarkdownRenderer {
	static render = jest.fn(async () => undefined);

	static reset(): void {
		MarkdownRenderer.render.mockReset();
		MarkdownRenderer.render.mockImplementation(async () => undefined);
	}
}

/**
 * Playground Wave 0 addition (07-01): minimal
 * `MarkdownPostProcessorContext` stand-in — just `sourcePath` (resolves the
 * `TFile`) and `addChild()` (binds a `MarkdownRenderChild`'s lifecycle to
 * the block). `getSectionInfo()` always returns `null`, matching the real
 * API's documented "can return null in many circumstances" and this
 * codebase's deliberate choice (07-RESEARCH.md Pattern 3) never to depend
 * on it.
 */
export interface MarkdownPostProcessorContextStub {
	docId: string;
	sourcePath: string;
	frontmatter: null;
	children: Component[];
	addChild(child: Component): void;
	getSectionInfo(): null;
}

export function makeMarkdownPostProcessorContext(sourcePath: string): MarkdownPostProcessorContextStub {
	return {
		docId: `mock-doc-${sourcePath}`,
		sourcePath,
		frontmatter: null,
		children: [],
		addChild(child: Component) {
			this.children.push(child);
			child.load();
		},
		getSectionInfo() {
			return null;
		},
	};
}

export class Plugin {
	private data: unknown = null;

	/**
	 * Playground Wave 0 addition (07-01, RESEARCH.md "Wave 0 Gaps"): records
	 * each `language -> handler` registration, so a test can retrieve the
	 * handler by language and invoke it with hand-built `(source, el, ctx)`
	 * arguments — same "record the handler, let the test trigger it
	 * manually" convention as `Vault.on()`/`InputElStub.addEventListener()`.
	 */
	codeBlockProcessors = new Map<
		string,
		(source: string, el: ElementStub, ctx: MarkdownPostProcessorContextStub) => Promise<unknown> | void
	>();

	constructor(
		public app: App,
		public manifest: unknown
	) {}

	registerMarkdownCodeBlockProcessor(
		language: string,
		handler: (source: string, el: ElementStub, ctx: MarkdownPostProcessorContextStub) => Promise<unknown> | void
	): Record<string, never> {
		this.codeBlockProcessors.set(language, handler);
		return {};
	}

	/** Not left running: it would keep the tests from ending. */
	registerInterval(id: unknown): unknown {
		clearInterval(id as NodeJS.Timeout);
		return id;
	}
	registerEvent(_ref: unknown): void {
		/* no-op */
	}

	/** What the command palette would show, by id. */
	palette = new Map<string, { id: string; name: string }>();
	ribbon: ElementStub[] = [];

	addCommand(command: { id: string; name: string }): void {
		this.palette.set(command.id, command);
	}

	removeCommand(id: string): void {
		this.palette.delete(id);
	}

	addRibbonIcon(_icon: string, title: string, _cb: () => void): ElementStub {
		const icon = new ElementStub('div');
		icon.setAttribute('aria-label', title);
		this.ribbon.push(icon);
		return icon;
	}

	/** v2.0 addition — records each view factory by type. */
	views = new Map<string, (leaf: unknown) => unknown>();

	registerView(type: string, factory: (leaf: unknown) => unknown): void {
		this.views.set(type, factory);
	}

	addSettingTab(_tab: unknown): void {
		/* no-op */
	}

	async loadData(): Promise<unknown> {
		return this.data;
	}

	async saveData(data: unknown): Promise<void> {
		this.data = data;
	}

	async onload(): Promise<void> {
		/* no-op base — subclasses override */
	}

	onunload(): void {
		/* no-op base — subclasses override */
	}
}

/**
 * Phase 2 addition (Wave 0 harness, RESEARCH.md Pitfall 3): minimal
 * Setting/PluginSettingTab/Notice/Platform stand-ins for the real `obsidian`
 * settings-tab surface, added alongside the Vault/FileManager/App mock
 * above. Same hand-rolled, no-jest.fn-heavy-framework philosophy — just
 * enough for StudioSettingTab's tests to construct a settings tab and
 * introspect/trigger its rendered rows without a real Obsidian renderer.
 */

/** Records every `new Notice(...)` call for test assertions (D-03 error path). */
export class Notice {
	static instances: Array<{ message: string; timeout?: number }> = [];

	constructor(message: string, timeout?: number) {
		Notice.instances.push({ message, timeout });
	}

	setMessage(_message: string): void {
		/* no-op */
	}

	hide(): void {
		/* no-op */
	}
}

/** Mutable — flip `Platform.isDesktopApp = false` in a test to exercise the mobile path, reset in the test's own afterEach. */
export const Platform = {
	isDesktopApp: true,
	isMobileApp: false,
	isDesktop: true,
	isMobile: false,
};

/**
 * Minimal `<input>` element stand-in supporting `addEventListener`/
 * `removeEventListener` (StudioSettingTab's clear-on-focus guard, CR-02) —
 * mirrors the mock's existing "record the handler, let a test invoke it
 * directly" convention: call `.dispatch('focus')` from a test rather than
 * emulating real DOM event dispatch.
 */
export class InputElStub {
	type = 'text';
	autocomplete = '';
	private listeners: Record<string, Array<() => void>> = {};

	addEventListener(type: string, handler: () => void): void {
		if (!this.listeners[type]) {
			this.listeners[type] = [];
		}
		this.listeners[type].push(handler);
	}

	removeEventListener(type: string, handler: () => void): void {
		this.listeners[type] = (this.listeners[type] ?? []).filter((h) => h !== handler);
	}

	dispatch(type: string): void {
		for (const handler of this.listeners[type] ?? []) {
			handler();
		}
	}
}

/**
 * Generic chainable form-control stand-in for TextComponent/ToggleComponent/
 * ButtonComponent/ExtraButtonComponent/DropdownComponent — the real
 * `obsidian` typings differ per class, but this mock deliberately keeps one
 * shape covering the union of methods `Setting`'s addX() callbacks need, and
 * records the registered onChange/onClick handler so a test can invoke it
 * directly (mirrors how the existing mock's `FileManager.processFrontMatter`
 * directly invokes the caller's fn).
 */
export class ComponentStub {
	toggleEl = new ElementStub('div');
	inputEl: InputElStub = new InputElStub();
	value = '';
	placeholder = '';
	disabled = false;
	options: Array<{ value: string; display: string }> = [];
	onChangeHandler?: (value: string) => unknown;
	onClickHandler?: () => unknown;

	setValue(value: string): this {
		this.value = value;
		return this;
	}

	getValue(): string {
		return this.value;
	}

	setPlaceholder(placeholder: string): this {
		this.placeholder = placeholder;
		return this;
	}

	setIcon(_icon: string): this {
		return this;
	}

	setTooltip(_tooltip: string): this {
		return this;
	}

	setDisabled(disabled: boolean): this {
		this.disabled = disabled;
		return this;
	}

	buttonText = '';

	setButtonText(text: string): this {
		this.buttonText = text;
		return this;
	}

	setCta(): this {
		return this;
	}

	/** v1.2 addition — `ProviderModelModal` repopulates its dropdown through `selectEl.empty()`. */
	selectEl = {
		empty: (): void => {
			this.options = [];
		},
	};

	/** Phase 8 addition (08-04): the destructive counterpart to `setCta()` above — same chainable no-op shape, but records `warningApplied` so `SyncConfirmModal`'s Overwrite button semantics can be asserted. */
	warningApplied = false;

	/** The class Obsidian used for it before 1.13. */
	setClass(cls: string): this {
		if (cls === 'mod-warning') this.warningApplied = true;
		return this;
	}

	setDestructive(): this {
		this.warningApplied = true;
		return this;
	}

	addOption(value: string, display: string): this {
		this.options.push({ value, display });
		return this;
	}

	onChange(fn: (value: string) => unknown): this {
		this.onChangeHandler = fn;
		return this;
	}

	onClick(fn: () => unknown): this {
		this.onClickHandler = fn;
		return this;
	}
}

/**
 * Minimal DOM-like element stub used as `containerEl` (and any element
 * created via `createDiv`/`createEl`). Records its ordered children — which
 * mix plain `ElementStub`s (banner divs/text nodes) and `Setting` instances
 * (provider rows) — so a test can assert the banner is child index 0,
 * rendered before any Setting row (D-01).
 */
export class ElementStub {
	children: Array<ElementStub | Setting> = [];
	text?: string;

	setAttribute(name: string, value: string): void {
		this.attrs[name] = value;
	}

	/** Playground Wave 0 addition (07-01, RESEARCH.md "Wave 0 Gaps"): mutable fields a `textarea`/`button` createEl() needs — mirrors the mock's "plain mutable field, no DOM emulation" convention already used by ComponentStub's `value`/`disabled`/`placeholder`. */
	value = '';
	disabled = false;
	placeholder = '';
	type = 'text';
	/** Playground Wave 0 addition (07-01): inspectable record of every `setAttr()` call. */
	attrs: Record<string, string> = {};

	private listeners: Record<string, Array<() => void>> = {};
	private parent: ElementStub | null = null;
	/** Phase 8 addition (08-03): tracks classes applied via addClass/removeClass/toggleClass AFTER construction, so a test can prove a runtime class change (e.g. the D-04 error state) — distinct from the constructor-time `cls` field, which never mutates. Additive: every prior caller of these three methods ignored their return value, so making them stateful cannot break any existing assertion. */
	private appliedClasses = new Set<string>();

	constructor(
		public tag: string = 'div',
		public cls?: string | string[]
	) {}

	empty(): void {
		this.children = [];
	}

	/** WR-03 (05-REVIEW.md) addition — stand-in for the real `HTMLElement.addClass()`, needed so `Modal`'s `modalEl.addClass(...)` calls (e.g. `VariableFillModal`'s constructor) don't throw. Phase 8 (08-03): now tracks state in `appliedClasses`, queryable via `hasClass()`. */
	addClass(cls: string): void {
		this.appliedClasses.add(cls);
	}

	/** Playground Wave 0 addition (07-01): stand-in for real `HTMLElement.removeClass()`, same treatment as `addClass()` above. */
	removeClass(cls: string): void {
		this.appliedClasses.delete(cls);
	}

	/** Playground Wave 0 addition (07-01): stand-in for real `HTMLElement.toggleClass()`. Phase 8 (08-03): now tracks state (was a no-op). */
	toggleClass(cls: string | string[], on: boolean): void {
		const classes = Array.isArray(cls) ? cls : [cls];
		for (const c of classes) {
			if (on) {
				this.appliedClasses.add(c);
			} else {
				this.appliedClasses.delete(c);
			}
		}
	}

	shown = true;

	toggle(show: boolean): void {
		this.shown = show;
	}

	/** Phase 8 addition (08-03): queries the class state tracked by addClass/removeClass/toggleClass above. */
	hasClass(cls: string): boolean {
		return this.appliedClasses.has(cls);
	}

	/** Playground Wave 0 addition (07-01): records the attribute in the inspectable `attrs` map rather than emulating real DOM attribute storage. */
	setAttr(name: string, value: string): void {
		this.attrs[name] = value;
	}

	/** Playground Wave 0 addition (07-01): sets `.text` the same way `createEl({ text })` does below — the widget's status/error paths use this instead of `innerHTML` (V5). */
	setText(text: string): void {
		this.text = text;
	}

	/** Playground Wave 0 addition (07-01): detaches this element from its parent's children list, mirroring real `HTMLElement.remove()`. No-op if never attached (e.g. a root `containerEl`). */
	remove(): void {
		if (this.parent) {
			this.parent.children = this.parent.children.filter((child) => child !== this);
			this.parent = null;
		}
	}

	/** Playground Wave 0 addition (07-01): same "record the handler, let the test invoke it directly" convention as `InputElStub` above — call `.dispatch('click')` from a test rather than emulating real DOM event dispatch. */
	addEventListener(type: string, handler: () => void): void {
		if (!this.listeners[type]) {
			this.listeners[type] = [];
		}
		this.listeners[type].push(handler);
	}

	removeEventListener(type: string, handler: () => void): void {
		this.listeners[type] = (this.listeners[type] ?? []).filter((h) => h !== handler);
	}

	dispatch(type: string): void {
		for (const handler of this.listeners[type] ?? []) {
			handler();
		}
	}

	ownerDocument = {};

	getBoundingClientRect(): { left: number; bottom: number } {
		return { left: 0, bottom: 0 };
	}

	createDiv(options?: { cls?: string | string[]; text?: string; attr?: Record<string, string> }): ElementStub {
		return this.createEl('div', options);
	}

	createSpan(options?: { cls?: string | string[]; text?: string; attr?: Record<string, string> }): ElementStub {
		return this.createEl('span', options);
	}

	createEl(
		tag: string,
		options?: {
			text?: string;
			cls?: string | string[];
			type?: string;
			placeholder?: string;
			attr?: Record<string, string>;
		}
	): ElementStub {
		const el = new ElementStub(tag, options?.cls);
		el.parent = this;
		if (options?.text !== undefined) {
			el.text = options.text;
		}
		if (options?.type !== undefined) {
			el.type = options.type;
		}
		if (options?.placeholder !== undefined) {
			el.placeholder = options.placeholder;
		}
		if (options?.attr) {
			Object.assign(el.attrs, options.attr);
		}
		this.children.push(el);
		return el;
	}
}

/**
 * Fluent builder matching the real chainable `Setting` API. Constructor
 * appends the instance itself into the container's ordered children list
 * (not a wrapping div) — this is what lets a test walk
 * `containerEl.children` and find both the banner and each provider row in
 * render order.
 */
/** The picker of Obsidian's keychain: `value` is a secret's name, never the secret. */
export class SecretComponent extends ComponentStub {
	constructor(_app: App, _containerEl: ElementStub) {
		super();
	}
}

export class Setting {
	settingEl = new ElementStub('div');
	descEl = new ElementStub('div');
	nameText = '';
	descText = '';
	components: ComponentStub[] = [];

	constructor(containerEl: ElementStub) {
		containerEl.children.push(this);
	}

	setName(name: string): this {
		this.nameText = name;
		return this;
	}

	setDesc(desc: string): this {
		this.descText = desc;
		return this;
	}

	setHeading(): this {
		return this;
	}

	setClass(_cls: string): this {
		return this;
	}

	private add(cb: (component: ComponentStub) => void): this {
		const component = new ComponentStub();
		cb(component);
		this.components.push(component);
		return this;
	}

	addComponent(cb: (el: ElementStub) => ComponentStub): this {
		this.components.push(cb(this.settingEl));
		return this;
	}

	addText(cb: (component: ComponentStub) => void): this {
		return this.add(cb);
	}

	/** WR-03 (05-REVIEW.md) addition — same shape as `addText()`; `VariableFillModal`'s field rows call this. */
	addTextArea(cb: (component: ComponentStub) => void): this {
		return this.add(cb);
	}

	addToggle(cb: (component: ComponentStub) => void): this {
		return this.add(cb);
	}

	addButton(cb: (component: ComponentStub) => void): this {
		return this.add(cb);
	}

	addExtraButton(cb: (component: ComponentStub) => void): this {
		return this.add(cb);
	}

	addDropdown(cb: (component: ComponentStub) => void): this {
		return this.add(cb);
	}
}

/**
 * WR-03 (05-REVIEW.md) addition — minimal base-class stand-in for the real
 * `Modal`, added so `VariableFillModal.test.ts` can instantiate and exercise
 * the real class (Esc/X-icon/click-outside all map to a bare `.close()` call
 * with no prior `submitted` flip — this stub doesn't model those three
 * dismissal surfaces separately, since `VariableFillModal`'s own design
 * funnels all of them through the single `onClose()` hook this stub does
 * call). `open()`/`close()` drive the same `onOpen()`/`onClose()` lifecycle
 * hooks the real Obsidian `Modal` calls; `close()` is idempotent (guards
 * against double-firing `onClose()` if called twice), matching real Modal
 * behavior where the DOM can only be torn down once.
 */
export class Modal {
	contentEl: ElementStub;
	modalEl: ElementStub;
	private closed = false;

	constructor(public app: App) {
		this.contentEl = new ElementStub('div');
		this.modalEl = new ElementStub('div');
	}

	open(): void {
		this.onOpen();
	}

	close(): void {
		if (this.closed) return;
		this.closed = true;
		this.onClose();
	}

	onOpen(): void {
		/* no-op base — subclasses override */
	}

	onClose(): void {
		/* no-op base — subclasses override */
	}
}

/** Base class stand-in for the real `PluginSettingTab` — `containerEl` is an `ElementStub`, `display()` is a no-op hook subclasses override. */
export class PluginSettingTab {
	update(): void {
		/* Obsidian 1.13 and later: spied on where it matters */
	}

	containerEl: ElementStub;

	constructor(
		public app: App,
		public plugin: unknown
	) {
		this.containerEl = new ElementStub('div');
	}

	display(): void {
		/* no-op base — subclasses override */
	}

	hide(): void {
		/* no-op */
	}
}

/**
 * Phase 3 addition (Wave 0 gap, RESEARCH.md "Wave 0 Gaps"): bare `jest.fn()`
 * stand-in for `obsidian`'s `requestUrl`. Drivable per-test via
 * `requestUrl.mockResolvedValueOnce({ status, json })` /
 * `requestUrl.mockRejectedValueOnce(error)` — same "small, doc-commented
 * addition" convention as the Phase 2 `Notice`/`Platform` mocks above.
 *
 * od4 addition: typed via `RequestUrlParamStub`/`RequestUrlResponseStub`
 * instead of a bare `jest.fn()`, so `.mock.calls` is a real tuple instead of
 * `any` — that was the source of 7 `no-unsafe-member-access` lint errors at
 * the call sites in `runPrompt.test.ts`/`playgroundRun.test.ts`.
 */
export interface RequestUrlParamStub {
	url: string;
	method?: string;
	headers?: Record<string, string>;
	body?: string;
	contentType?: string;
	throw?: boolean;
}

export interface RequestUrlResponseStub {
	status: number;
	json?: unknown;
	text?: string;
	headers?: Record<string, string>;
}

export const requestUrl = jest.fn<Promise<RequestUrlResponseStub>, [RequestUrlParamStub]>();

/**
 * Phase 4 addition (Wave 0 gap, RESEARCH.md "Wave 0 Gaps" + Validation
 * Architecture): minimal base-class stand-in for the real `SuggestModal<T>`
 * — constructor + the handful of methods `PromptSearchModal` calls
 * (`setPlaceholder`, `setInstructions`) — SOLELY so the modal file type-checks
 * against this mock. Same treatment already given to `ProviderModelModal`
 * (Phase 3): the `Modal`/`SuggestModal` class itself is never unit-tested
 * here — all matching/parsing logic lives in plain functions/classes
 * (`PromptIndex`) that ARE unit-tested without this stub. `inputEl`/
 * `resultContainerEl` are typed loosely (not a real `HTMLInputElement`)
 * since no test drives keyboard/DOM interaction through this stub.
 */
export class SuggestModal<T> {
	inputEl: InputElStub = new InputElStub();
	resultContainerEl: ElementStub = new ElementStub('div');

	constructor(public app: App) {}

	setPlaceholder(_placeholder: string): void {
		/* no-op */
	}

	setInstructions(_instructions: unknown[]): void {
		/* no-op */
	}

	close(): void {
		/* no-op */
	}

	// `getSuggestions`/`renderSuggestion`/`onChooseSuggestion` are intentionally
	// NOT declared here: this mock isn't an abstract class, and no test in this
	// plan instantiates a `PromptSearchModal` through it — those three methods
	// are implemented directly by the real subclass, checked against the real
	// `obsidian` package's `SuggestModal<T>` during `npm run build`, not here.
}

/** v2.0 addition — base for `StudioView`: a content element and event registration, nothing more. */
export class ItemView extends Component {
	contentEl = new ElementStub('div');
	app: App;

	constructor(public leaf: { app: App }) {
		super();
		this.app = leaf.app;
	}
}

/** v2.0 addition — records the icon name on the element. */
export function setIcon(el: ElementStub, icon: string): void {
	el.setAttr('data-icon', icon);
}

export const getLinkpath = (linktext: string): string => linktext.split('#')[0] ?? '';

/** Records its items; the last menu shown is kept for the test to click. */
export class Menu {
	static last?: Menu;
	items: Array<{ title: string; run?: () => void }> = [];

	addItem(build: (item: unknown) => void): this {
		const entry: { title: string; run?: () => void } = { title: '' };
		const item = {
			setTitle: (title: string) => ((entry.title = title), item),
			setIcon: () => item,
			onClick: (run: () => void) => ((entry.run = run), item),
		};
		build(item);
		this.items.push(entry);
		return this;
	}

	addSeparator(): this {
		return this;
	}

	showAtPosition(): this {
		Menu.last = this;
		return this;
	}
}

/** Desktop only: knows where the vault is on disk. */
export class FileSystemAdapter {
	constructor(private basePath = '') {}

	getBasePath(): string {
		return this.basePath;
	}
}

/** The version of Obsidian a test runs in: the oldest the plugin supports, unless the test changes it. */
export const apiVersion = { minor: 11 };
export const requireApiVersion = (version: string): boolean => apiVersion.minor >= Number(version.split('.')[1]);
