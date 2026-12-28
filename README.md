# Prompt and Agent Studio

[Português](README.pt-BR.md)

Create, organize, test and reuse AI prompts, agents and skills in Obsidian. Everything is stored as Markdown notes in your vault, and the plugin writes the files each AI tool reads.

Desktop only. Requires Obsidian 1.11.4 or later. The interface follows Obsidian's language (English or Portuguese).

## Network use, accounts and external files

- **Network:** the plugin only connects to the provider you choose, to run prompts and tests and to list models: OpenAI (`api.openai.com`), Anthropic (`api.anthropic.com`), Google (`generativelanguage.googleapis.com`) or the server whose address you enter. The text of the prompt is sent to that provider. There is no telemetry.
- **Accounts:** the three providers require your own account and API key, and charge for use under their own terms. Organizing notes, versions and destinations needs no account.
- **Files outside the vault:** when it syncs, imports or shows the state of a destination, the plugin reads and writes files in the folders and instruction files you configure, because that is where each tool looks for agents and skills. It does not create those folders.
- **API keys** are kept in Obsidian's secret storage, on each device, outside the files of the vault.

## Installation

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/fcavila/prompt-agent-studio/releases/latest).
2. Put the three files in `<your vault>/.obsidian/plugins/prompt-agent-studio/`.
3. In Obsidian, turn the plugin on in **Settings → Community plugins**.
4. In **Settings → Prompt and Agent Studio**, enter the key of each provider you want to use.

## Commands

Notes are created in the folder `Agentes de IA/Studio`. All commands are in the command palette (Ctrl/Cmd+P).

| Command | What it does |
|---|---|
| Create Prompt Note | Creates a `type: prompt` note. Write the prompt in the body; `{{name}}` becomes a field to fill in |
| Run Prompt | Fills in the variables, sends the prompt to the model and writes the answer at the end of the note |
| Copy Prompt | Fills in the variables and copies the text |
| Search Prompts | Searches by text, `#tag` or `cat:Category` |
| Change Model | Changes the provider and model saved in the open note |
| Create Agent Note | Creates a `type: agent` note with system prompt, examples, changelog and playground |
| Adopt Agent Note Structure | Gives an older agent note that structure |
| Create Skill Note | Creates a `type: skill` note. The whole body is the instructions |
| Create Instructions Note | Creates a `type: instructions` note, for `AGENTS.md` and `CLAUDE.md` |
| Choose destinations | Sets which tools the note is written to |
| Sync note with its destinations | Writes the files |
| Import agents and skills from disk | Turns files that already exist in the configured folders into notes |
| Check note quality | Points out a vague description, an invalid name, text that is too long and a possible access key |
| Export prompt as file | Copies only the prompt text to `Agentes de IA/Exportados` |
| Export prompt as skill | Creates a skill note from the prompt |
| Open Studio panel | Lists everything beside the editor, with the state of each destination |
| Save version | Keeps a copy of the text and model of the open note |
| View versions | Compares two versions and restores an old one |
| Create test for this note | Creates a `type: eval` note with a first case to fill in |
| Run test | Compares versions and models with the cases of the open test note |

Answers go below the line `<!-- pas:response -->`. Nothing below it is sent to the model.

## Variables

| Write | What happens |
|---|---|
| `{{name}}` | Empty field, or the value last used on this device |
| `{{tone=formal}}` | Field already filled in with `formal` |
| `{{language\|English\|French}}` | List of options. With a default: `{{language=French\|English\|French}}` |
| `{{note}}` | Text of the open note, or of the last one you opened before the prompt |
| `{{selection}}` | Text selected in that note, which must be open in a tab |

## Tests

```markdown
## Case new customer

### Variables

- name: Ana

### Criteria

- contains: Ana
- not contains: discount
- regex: /^hello/i
- json
- judge: Is the tone friendly?
```

- In agent, skill and instructions notes, use `### Input` for the user's message.
- `judge` makes one more call per answer and receives the prompt and the answer.
- Before a test runs, a window shows how many calls it will make. Nothing is sent until you confirm.
- Each combination of version and model becomes a note in `Agentes de IA/Runs`. Costs only appear if you enter prices in **Model prices**, in the settings.

## Local models and OpenRouter

In **Address of the OpenAI-compatible server**, enter for example `http://localhost:11434/v1` (Ollama) or `https://openrouter.ai/api/v1`. The key is optional and is only sent over `https://` or to this same computer.

## Destinations

Enter the folder of each tool in the settings.

| Destination | File written | Own properties |
|---|---|---|
| Claude Code | `<name>.md` | `cc_tools`, `cc_model`, `cc_color`, `cc_disallowed_tools`, `cc_permission_mode`, `cc_max_turns`, `cc_skills`, `cc_memory`, `cc_effort`, `cc_isolation`, `cc_background` |
| Codex | `<name>.toml` | `codex_model`, `codex_reasoning_effort`, `codex_reasoning_summary`, `codex_verbosity` |
| GitHub Copilot | `<name>.agent.md` | `copilot_tools`, `copilot_model`, `copilot_target`, `copilot_disable_model_invocation`, `copilot_user_invocable` |
| Gemini CLI | `<name>.md` | `gemini_tools`, `gemini_model`, `gemini_temperature`, `gemini_max_turns`, `gemini_timeout_mins` |
| Cursor | `<name>.md` | `cursor_model`, `cursor_readonly`, `cursor_background` |
| Skills (Claude Code and `.agents`) | `<name>/SKILL.md` | `skill_license`, `skill_compatibility`, `skill_allowed_tools`; Claude Code only: `cc_when_to_use`, `cc_argument_hint`, `cc_disable_model_invocation`, `cc_user_invocable`, `cc_disallowed_tools`, `cc_model`, `cc_effort`, `cc_context`, `cc_agent`, `cc_paths` |

- The property `descricao` is the description in every destination, and `destinos` holds the chosen destinations. An empty property is left out of the file. Models and tools are never converted between platforms.
- If a file changed outside the plugin, you see the difference before it is overwritten.
- Two notes with the same name cannot write to the same file: the second is blocked.
- After you rename a note, the plugin asks before deleting the old file, and only if that file was not changed.
- Instructions take up a marked section of the file. The rest of the file is not touched.
- When importing, items that run commands or skip permissions start unchecked.

## Development

`npm ci`, then `npm test`, `npm run lint` and `npm run build`. `npm run dev` rebuilds on every change. Use a test vault.

## License

[MIT](LICENSE). Includes [Fuse.js](https://github.com/krisk/Fuse), under the Apache 2.0 license.
