# Contributing

Reports of problems and ideas are welcome in the [issues](https://github.com/fcavila/prompt-agent-studio/issues). Please say which version of Obsidian and of the plugin you use, and which steps lead to the problem. Never paste an API key or a license.

## Changing the code

1. Use a test vault, never your own notes.
2. `npm ci`, then `npm run dev` to rebuild on every change.
3. Before sending a pull request, run `npm test` and `npm run build`, which also checks the types and the style.

- Every text on the screen goes in both `src/i18n/en.ts` and `src/i18n/ptBR.ts`.
- Requests to the network use Obsidian's `requestUrl`. Node is only used through `src/platform/node.ts`.
- The plugin supports Obsidian 1.11.4 and later. Newer functions need `requireApiVersion`.

The code is under the MIT license, except for `src/governance` and `supabase`, which have a [commercial license](src/governance/LICENSE). For these two folders, please open an issue before writing code.
