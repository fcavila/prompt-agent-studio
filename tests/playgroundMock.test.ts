import {
	Component,
	ElementStub,
	MarkdownRenderChild,
	MarkdownRenderer,
	makeMarkdownPostProcessorContext,
	Plugin,
	App,
} from './__mocks__/obsidian';

/**
 * 07-01-PLAN.md Task 1 — proves BEHAVIOR of the four new Wave 0 mock pieces
 * (Component, MarkdownRenderChild, registerMarkdownCodeBlockProcessor,
 * MarkdownRenderer), not just their existence. This is [04-07]'s lesson
 * (`tests/styles.test.ts` stayed green while the plugin loaded zero CSS)
 * applied to the mock itself: a test that only asserts a symbol exists
 * proves nothing about runtime behavior.
 */

afterEach(() => {
	MarkdownRenderer.reset();
});

describe('Wave 0 mock — Component/MarkdownRenderChild lifecycle', () => {
	it('a MarkdownRenderChild registered via ctx.addChild() has its onunload() called when the parent Component unloads', () => {
		const containerEl = new ElementStub('div');
		const child = new MarkdownRenderChild(containerEl);
		let unloaded = false;
		child.onunload = () => {
			unloaded = true;
		};

		const parent = new Component();
		parent.addChild(child);
		expect(unloaded).toBe(false);

		parent.unload();
		expect(unloaded).toBe(true);
	});

	it('addChild() immediately calls the child onload()', () => {
		const containerEl = new ElementStub('div');
		const child = new MarkdownRenderChild(containerEl);
		let loaded = false;
		child.onload = () => {
			loaded = true;
		};

		const parent = new Component();
		expect(loaded).toBe(false);
		parent.addChild(child);
		expect(loaded).toBe(true);
	});

	it('MarkdownRenderChild exposes the containerEl passed to its constructor', () => {
		const containerEl = new ElementStub('div', 'pas-playground');
		const child = new MarkdownRenderChild(containerEl);
		expect(child.containerEl).toBe(containerEl);
	});
});

describe('Wave 0 mock — Plugin.registerMarkdownCodeBlockProcessor', () => {
	it('registers a handler under a language, retrievable and invocable via codeBlockProcessors', async () => {
		const app = new App();
		const plugin = new Plugin(app, {});
		let receivedSource: string | undefined;

		plugin.registerMarkdownCodeBlockProcessor('pas-playground', (source) => {
			receivedSource = source;
		});

		const handler = plugin.codeBlockProcessors.get('pas-playground');
		expect(handler).toBeDefined();

		const el = new ElementStub('div');
		const ctx = makeMarkdownPostProcessorContext('Agentes de IA/Studio/test-agent.md');
		await handler?.('hello world', el, ctx);

		expect(receivedSource).toBe('hello world');
	});

	it('a language with no registered handler is undefined', () => {
		const app = new App();
		const plugin = new Plugin(app, {});
		expect(plugin.codeBlockProcessors.get('unregistered-language')).toBeUndefined();
	});
});

describe('Wave 0 mock — makeMarkdownPostProcessorContext', () => {
	it('exposes sourcePath and addChild() that loads the child immediately', () => {
		const ctx = makeMarkdownPostProcessorContext('Agentes de IA/Studio/my-agent.md');
		expect(ctx.sourcePath).toBe('Agentes de IA/Studio/my-agent.md');

		const containerEl = new ElementStub('div');
		const child = new MarkdownRenderChild(containerEl);
		let loaded = false;
		child.onload = () => {
			loaded = true;
		};

		ctx.addChild(child);
		expect(loaded).toBe(true);
		expect(ctx.children).toContain(child);
	});

	it('getSectionInfo() returns null, per 07-RESEARCH.md Pattern 3 (never relied upon)', () => {
		const ctx = makeMarkdownPostProcessorContext('Agentes de IA/Studio/my-agent.md');
		expect(ctx.getSectionInfo()).toBeNull();
	});
});

describe('Wave 0 mock — MarkdownRenderer.render', () => {
	it('records the call with all five arguments', async () => {
		const app = new App();
		const el = new ElementStub('div');
		const component = new Component();

		await MarkdownRenderer.render(app, '**bold**', el, 'Agentes de IA/Studio/my-agent.md', component);

		expect(MarkdownRenderer.render).toHaveBeenCalledWith(
			app,
			'**bold**',
			el,
			'Agentes de IA/Studio/my-agent.md',
			component
		);
	});

	it('resolves to undefined by default', async () => {
		const component = new Component();
		const result = await MarkdownRenderer.render(new App(), 'text', new ElementStub('div'), 'path.md', component);
		expect(result).toBeUndefined();
	});

	it('reset() clears prior call history', async () => {
		const component = new Component();
		await MarkdownRenderer.render(new App(), 'text', new ElementStub('div'), 'path.md', component);
		expect(MarkdownRenderer.render).toHaveBeenCalledTimes(1);

		MarkdownRenderer.reset();
		expect(MarkdownRenderer.render).toHaveBeenCalledTimes(0);
	});
});

describe('Wave 0 mock — ElementStub textarea/button surface', () => {
	it('createEl("textarea", { placeholder, cls }) carries placeholder through, and value/disabled are mutable', () => {
		const container = new ElementStub('div');
		const textarea = container.createEl('textarea', {
			placeholder: 'Enter a test input for this agent…',
			cls: 'pas-playground-input',
		});

		expect(textarea.placeholder).toBe('Enter a test input for this agent…');
		expect(textarea.cls).toBe('pas-playground-input');

		textarea.value = 'some test input';
		expect(textarea.value).toBe('some test input');

		textarea.disabled = true;
		expect(textarea.disabled).toBe(true);
	});

	it('setText()/setAttr()/remove() behave as documented', () => {
		const container = new ElementStub('div');
		const responseEl = container.createDiv({ cls: 'pas-playground-response' });

		responseEl.setText('Running...');
		expect(responseEl.text).toBe('Running...');

		responseEl.setAttr('aria-live', 'polite');
		expect(responseEl.attrs['aria-live']).toBe('polite');

		expect(container.children).toContain(responseEl);
		responseEl.remove();
		expect(container.children).not.toContain(responseEl);
	});

	it('addEventListener/dispatch/removeEventListener follow the record-and-trigger-manually convention', () => {
		const button = new ElementStub('button');
		let clicks = 0;
		const handler = () => {
			clicks += 1;
		};

		button.addEventListener('click', handler);
		button.dispatch('click');
		expect(clicks).toBe(1);

		button.removeEventListener('click', handler);
		button.dispatch('click');
		expect(clicks).toBe(1);
	});
});
