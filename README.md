<img src="docs/icon.svg" alt="" width="96">

# Prompt and Agent Studio

[Português](README.pt-BR.md)

**Know which prompt works, on which model, before you rely on it.** Write prompts, agents and skills as notes, save versions, test them on several AI models side by side, and send them to the tools you already use.

- **Compare:** run the same cases on two versions or on several models, and see answers, checks, cost and time in one table.
- **Improve without losing anything:** the versions you save are kept, and AI suggestions are shown as changes you accept or refuse.
- **Use them where you work:** on the text selected in any note, or in Claude Code, Codex, GitHub Copilot, Gemini CLI, Cursor, OpenCode, Goose and Cline.
- **Use any AI:** OpenAI, Anthropic, Google, OpenRouter, Mistral, DeepSeek, Groq, xAI, or models on your own computer with Ollama and LM Studio.
- **Stay in control:** keys stay in Obsidian's keychain, sensitive data can be replaced before it is sent, private notes are only sent to models on your own computer, and you can limit spending.

Desktop only. Requires Obsidian 1.11.4 or later. The interface is in English or Portuguese.

## First steps

1. The setup guide opens the first time: choose the language, the folder, an AI provider, the tools found on this computer, and whether you want example notes.
2. Click the books icon on the left to open the **Studio panel**.
3. Open an example prompt and click **Run**. Then click **Test** and choose two models to compare them.

You can skip the guide and open it later with the command **Open setup guide**.

## Network use, accounts and external files

- **Network:** the plugin only connects to the provider you choose, to run prompts and tests and to list models: OpenAI (`api.openai.com`), Anthropic (`api.anthropic.com`), Google (`generativelanguage.googleapis.com`) or a provider you add, at the address shown in the settings. The text of the prompt is sent to that provider. When you click **Update prices**, it also downloads the public price list of the LiteLLM project (`raw.githubusercontent.com`); nothing about you or your vault is sent. Only if you activate the paid governance module, it also connects to the author's license server, on Supabase (`supabase.co`), to check the license. The **Buy** button opens a Hotmart page in the browser. There is no telemetry.
- **Accounts:** AI providers require your own account and API key, and may charge for use under their own terms. Models that run on your computer need neither. Organizing notes, versions and destinations needs no account.
- **Payment:** payment is required for full access. The AI governance module needs a yearly license, sold through Hotmart. Everything else is free. See [AI governance](#ai-governance-paid-module).
- **Files outside the vault:** when it syncs, imports or shows the state of a destination, the plugin reads and writes files in the folders and instruction files you configure, because that is where each tool looks for agents and skills. It does not create those folders. The settings and the setup guide also check whether each tool's usual folder exists in your home folder, and importing a skill reads the other files in its folder to warn about programs and hidden text.
  All access to these files is in [`claudeCodeSync.ts`](src/sync/claudeCodeSync.ts), through the short list of functions in [`node.ts`](src/platform/node.ts). Without a configured destination, nothing is written outside the vault.
- **List of notes and clipboard:** the plugin goes through the list of notes to find prompts, agents, tests and versions. It writes to the clipboard when you ask it to copy something, and never reads it.
- **API keys** stay in Obsidian's keychain, on each device, outside the files of the vault. The plugin saves only the name of the key you choose. If the address of a provider changes, or arrives from another device, nothing is sent to it until you approve it.

## Installation

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/fcavila/prompt-agent-studio/releases/latest).
2. Put the three files in `<your vault>/.obsidian/plugins/prompt-agent-studio/`.
3. In Obsidian, turn the plugin on in **Settings → Community plugins**.
4. Follow the setup guide, or choose your keys in **Settings → Prompt and Agent Studio**.

## Commands

Notes are created in `AI Studio/Studio`; you can choose another main folder in the settings. All commands are in the command palette (Ctrl/Cmd+P).

| Command | What it does |
|---|---|
| Create prompt note | Creates a `type: prompt` note. Write the prompt in the body; `{{name}}` becomes a field to fill in |
| Run prompt | Fills in the variables, sends the prompt to the model and writes the answer at the end of the note |
| Copy prompt | Fills in the variables and copies the text |
| Search prompts | Searches by text, `#tag` or `cat:Category` |
| Change model | Changes the provider and model saved in the open note |
| Create agent note | Creates a `type: agent` note with system prompt, examples, changelog and playground |
| Adopt agent note structure | Gives an older agent note that structure |
| Create skill note | Creates a `type: skill` note. The whole body is the instructions |
| Create instructions note | Creates a `type: instructions` note, for `AGENTS.md` and `CLAUDE.md` |
| Choose destinations | Sets which tools the note is written to |
| Sync note with its destinations | Writes the files |
| Import agents and skills from disk | Turns files that already exist in the configured folders into notes |
| Check note quality | Points out a vague description, an invalid name, text that is too long and a possible access key |
| Export prompt as file | Copies only the prompt text to `AI Studio/Exports` |
| Export prompt as skill | Creates a skill note from the prompt |
| Open Studio panel | Create, run, test and sync from one place, with filters, recent notes, and the state of each test and destination |
| Open setup guide | Language, folder, AI provider, tools and example notes, step by step |
| Save version | Keeps a copy of the text and model of the open note |
| View versions | Compares two versions and restores an old one |
| Create test for this note | Creates a `type: eval` note with a first case to fill in |
| Run test | Compares versions and models, starting from a test note or from the note it tests |
| Suggest test cases with AI | Asks the note's model for 3 to 5 cases, which you review before saving |
| Compare test results | Puts recorded answers side by side: one column per version and model, one row per case |
| Improve with AI | Asks the note's model for a better text and shows the changes before replacing anything |
| Run prompt on selection | Runs a prompt on the text selected in any note. Also in the right-click menu |

Answers go below the line `<!-- pas:response -->`. Nothing below it is sent to the model.

## Variables

| Write | What happens |
|---|---|
| `{{name}}` | Empty field, or the value last used on this device |
| `{{tone=formal}}` | Field already filled in with `formal` |
| `{{language\|English\|French}}` | List of options. With a default: `{{language=French\|English\|French}}` |
| `{{note}}` | Text of the open note, or of the last one you opened before the prompt |
| `{{selection}}` | Text selected in that note, which must be open in a tab |
| `{{[[Note]]}}` | Text of that note, without its Properties. Links inside it are not followed. If the note does not exist, the prompt does not run |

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
- The answers appear side by side when the test ends, and later with **Compare test results**. With repetitions, each criterion shows how many times it passed.
- The panel and the sync preview show whether the current text passed its tests, failed them or was not tested. The result stops counting when the text, the cases or a linked note change. It never prevents a sync.
- Each combination of version and model becomes a note in `AI Studio/Runs`. Costs appear after you click **Update prices**, or enter your own, in the settings.

## AI providers

OpenAI, Anthropic and Google are always listed. **Add provider** fills in the address of OpenRouter, Mistral, DeepSeek, Groq, xAI, Ollama and LM Studio, and accepts any other server compatible with the OpenAI Chat Completions format. For those, the key is optional and is only sent over `https://` or to this same computer.

## Privacy and spending

- **Sensitive data:** before sending, the plugin looks for access keys, passwords, emails, CPF and CNPJ. You can replace them with codes such as `[EMAIL_1]`; the real values come back in the answer and the code table is never saved. This helps, but it does not find everything.
- **Private notes:** notes with the property `private: true`, or in the folders and with the tags you choose, are only sent to models on this same computer. Their versions, tests and results follow the same rule. Text you copy and paste yourself is not recognized.
- **Limits:** a daily and a monthly limit stop new calls. The amount is an estimate for this vault on this device, and the last call may go slightly over. Your provider's bill is what counts.
- **Record only numbers** keeps prompts, answers, variables and criteria out of the run and test notes.

## Folder and language of the notes

A new installation uses the folder `AI Studio` and names Properties, headings and folders in your language. A vault that already used an older version keeps `Agentes de IA` and the Portuguese names. Notes in both languages work side by side.

## Destinations

Enter the folder of each tool in the settings. When the tool's usual folder already exists on this computer, a button fills it in. The `.agents/skills` folder is shared by several tools, including Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode and Goose.

| Destination | File written | Own properties |
|---|---|---|
| Claude Code | `<name>.md` | `cc_tools`, `cc_model`, `cc_color`, `cc_disallowed_tools`, `cc_permission_mode`, `cc_max_turns`, `cc_skills`, `cc_memory`, `cc_effort`, `cc_isolation`, `cc_background` |
| Codex | `<name>.toml` | `codex_model`, `codex_reasoning_effort`, `codex_reasoning_summary`, `codex_verbosity` |
| GitHub Copilot | `<name>.agent.md` | `copilot_tools`, `copilot_model`, `copilot_target`, `copilot_disable_model_invocation`, `copilot_user_invocable` |
| Gemini CLI | `<name>.md` | `gemini_tools`, `gemini_model`, `gemini_temperature`, `gemini_max_turns`, `gemini_timeout_mins` |
| Cursor | `<name>.md` | `cursor_model`, `cursor_readonly`, `cursor_background` |
| OpenCode | `<name>.md` | `opencode_mode`, `opencode_model`, `opencode_steps`, `opencode_hidden`, `opencode_color` |
| Goose | `<name>.md` | `goose_model` |
| Skills (Claude Code, `.agents` and Cline) | `<name>/SKILL.md` | `skill_license`, `skill_compatibility`, `skill_allowed_tools`; Claude Code only: `cc_when_to_use`, `cc_argument_hint`, `cc_disable_model_invocation`, `cc_user_invocable`, `cc_disallowed_tools`, `cc_model`, `cc_effort`, `cc_context`, `cc_agent`, `cc_paths` |

- The property `description` (or `descricao`) is the description in every destination, and `destinations` (or `destinos`) holds the chosen destinations. An empty property is left out of the file. Models and tools are never converted between platforms.
- **Before writing**, a list shows every new, changed or blocked file, with the differences. Only what you leave on is written. Files changed outside the plugin, and texts that seem to contain a key, start off.
- **Sync all notes** does the same for every agent, skill and instructions note.
- **Undo sync** brings back earlier content. The last 10 changes of each file are kept in Obsidian's local storage on this device, outside the vault.
- Two notes with the same name cannot write to the same file: the second is blocked.
- After you rename a note, the list offers to delete the old file, but only if that file was not changed.
- Instructions take up a marked section of the file. The rest of the file is not touched.
- When importing, items that run commands, skip permissions, come with programs or have invisible characters start unchecked. This is a help, not a guarantee: read what comes from others.

## AI governance (paid module)

**This module requires payment.** Everything above is free and stays free.

With its own license, separate from the plugin, it answers who is responsible for each prompt, agent, skill and instructions note, how risky it is, who approved that exact text, and which AI providers may get its data. It starts off, and is turned on with **Configure governance** in the settings.

| Part | What it does |
|---|---|
| Record | Owner, purpose, types of data, risk and status, in Properties that start with `gov_`. **Open AI inventory** lists everything in a table |
| Risk | Calculated from four questions, the types of data and the tools the item may use. Recording another risk needs a reason |
| Approval | Covers the exact text, settings, linked notes, purpose, data and risk. It ends when any of them changes, or on its date: 365, 180 or 90 days by risk, which you can change |
| Lock | High risk without a valid approval does not run or sync. Medium and low only warn. Each level can be changed. Testing is always allowed; copying and exporting only warn |
| Rules by type of data | Which providers and models may get each type. Confidential and personal data start as "only this computer" |
| History | One note for each decision and block. **Check decision history** finds changed or missing ones |
| Report | A note and a CSV with the inventory, approvals, exceptions, blocks and costs of a period, without the text of prompts or answers |

The license is a yearly subscription sold through Hotmart. To check it when you activate, and then at most once a day, the plugin connects to a license server kept by the author on Supabase. It sends the purchase code, a fingerprint of the purchase email (not the email itself) and a random id of the computer. None of your notes are sent. Without internet, the last check is worth 14 days. Without a license, there is no connection.

The server keeps the purchase code, the fingerprint of the email mixed with a secret, the random id of each computer, and the dates of the purchase and of the last check. It keeps no name, readable email or content of your vault.

If the license ends, your notes stay readable, the lock only warns, and the data rules go on protecting until you turn them off.

**Limits**

- There is no login: the names of owners and approvers are declared, not proven.
- Records are declared too. Whoever edits the risk or the types of data by hand changes what the lock sees, and an item with no risk set only gets a warning.
- The history reveals common changes, but does not prevent them. It may not notice when the latest decisions are deleted or when everything is rewritten.
- It covers what goes through the plugin, not what Claude Code, Codex or other tools do on their own.
- The code is visible, so the license check can be removed by someone technical. The license forbids it.
- It helps to organize evidence, but does not guarantee compliance with any law or standard.

## Development

`npm ci`, then `npm test`, `npm run lint` and `npm run build`. `npm run dev` rebuilds on every change. Use a test vault.

To publish: `npm version x.y.z --no-git-tag-version`, write `docs/releases/x.y.z.md`, merge into `main`, and run **Actions → Release**. It tests, builds, attests where the files came from, and publishes them.

## License

[MIT](LICENSE), except for the folders `src/governance` and `supabase`, which have their own [commercial license](src/governance/LICENSE). Includes [Fuse.js](https://github.com/krisk/Fuse), under the Apache 2.0 license.
