/** Source-of-truth dictionary: every key lives here, and `ptBR.ts` must cover exactly the same keys. */
export const en = {
	// Commands and ribbon
	'cmd.createPrompt': 'Create prompt note',
	'cmd.createAgent': 'Create agent note',
	'cmd.adopt': 'Adopt agent note structure',
	'cmd.run': 'Run prompt',
	'cmd.search': 'Search prompts',
	'cmd.copy': 'Copy prompt',
	'cmd.changeModel': 'Change model',

	// Shared controls
	'ui.title': 'Title',
	'ui.create': 'Create',
	'ui.cancel': 'Cancel',

	// Note creation
	'create.promptEmptySlug': 'Prompt title produced an empty filename — please try a different title.',
	'create.promptFailed': 'Failed to create prompt note: {error}',
	'create.openFailed': 'Note created, but failed to open it: {error}',
	'create.agentEmptySlug': 'Agent title produced an empty filename — please try a different title.',
	'create.collision': 'A note already exists at {path}',
	'create.agentFailed': 'Failed to create agent note: {error}',
	'create.platform': 'Platform',
	'create.description': 'Description',
	'create.agentUnexpected': 'Prompt and Agent Studio: could not create the agent ({error}).',

	// Active-note guards
	'guard.openAgent': 'Open an agent note first.',
	'guard.openPrompt': 'Open a prompt note first.',
	'guard.openPromptOrAgent': 'Open a prompt or agent note first.',
	'guard.noteGone': 'Prompt and Agent Studio: this note no longer exists.',
	'guard.openFailed': 'Prompt and Agent Studio: failed to open note ({error}).',

	// Adopt
	'adopt.failed': 'Prompt and Agent Studio: adopt failed ({error}).',
	'adopt.notAgent': 'Adopt agent note structure only works on a note with type: agent.',
	'adopt.nothing': 'This agent note already has every optional section applicable to its platform — nothing to adopt.',
	'adopt.writeFailed': 'Failed to adopt agent note: {error}',
	'adopt.appended': 'Adopt agent note structure: appended {sections} at the end — everything else was left untouched.',
	'adopt.and': ' and ',
	'adopt.partial':
		'This agent note has loose/partial structure markers that could not be parsed — please remove or fix them by hand before adopting.',
	'adopt.full':
		'Adopt agent note structure: four sections inserted ({sections}) — existing content was preserved inside System Prompt.',

	// Provider + model picker
	'model.heading': 'Choose provider & model',
	'model.provider': 'Provider',
	'model.model': 'Model',
	'model.custom': 'Other model ID',
	'model.customDesc': 'Optional. Overrides the list above — use it for a model that is not listed.',
	'model.confirm': 'Use this model',
	'model.changed': 'Prompt and Agent Studio: this note now uses {provider} / {model}.',

	// Running
	'run.notPrompt': 'Run Prompt only works on a note with type: prompt.',
	'run.busy': 'A run is already in progress for this note — please wait for it to finish.',
	'run.empty': 'Prompt and Agent Studio: nothing to run — add prompt text above the Response section first.',
	'run.headingKept':
		'Prompt and Agent Studio: the "Response" heading in this note has no recorded run below it, so it was treated as part of the prompt.',
	'run.noKey': 'Prompt and Agent Studio: no {provider} key configured. Add one in Settings > Prompt and Agent Studio.',
	'run.noKeyInline': '_No {provider} API key configured — add one in Settings > Prompt and Agent Studio._',
	'run.running': 'Running...',
	'run.failedNotice': 'Prompt and Agent Studio: {provider} run failed ({error}).',
	'run.failedInline': '_Run failed: {error}_',
	'run.unexpected': 'Prompt and Agent Studio: run failed ({error}).',
	'run.truncated': 'This answer was cut short by the token limit.',
	'run.raiseLimit': 'Raise "Maximum answer size" in the plugin settings.',
	'run.timeout': 'no answer after {minutes} min. The provider may still finish and charge for this call',
	'run.interrupted': 'Run interrupted before an answer arrived.',

	// Provider parsing
	'provider.noText': '{provider} response contained no text.',
	'provider.noTextReason': '{provider} response contained no text (reason: {reason}).',
	'provider.onlyThinking': '{provider} used the whole token limit before writing an answer.',
	'provider.googleBlocked': 'Google returned no content (possibly blocked by safety filters).',

	// Copy
	'copy.notPrompt': 'Copy Prompt only works on a note with type: prompt.',
	'copy.busy': 'A copy is already in progress for this note — please wait for it to finish.',
	'copy.done': 'Prompt and Agent Studio: prompt copied to clipboard.',
	'copy.failed': 'Prompt and Agent Studio: failed to copy prompt to clipboard.',
	'copy.unexpected': 'Prompt and Agent Studio: copy failed ({error}).',

	// Variable form
	'vars.heading': 'Fill prompt variables',
	'vars.none': 'No variables detected in this prompt.',
	'vars.placeholder': 'Leave blank to omit',
	'vars.showPreview': 'Show preview',
	'vars.hidePreview': 'Hide preview',
	'vars.cancelled': 'Prompt and Agent Studio: cancelled — no changes made.',
	'vars.Continue': 'Continue',
	'vars.Copy': 'Copy',

	// Search
	'search.placeholder': 'Search prompts by title, tag, category, or text…',
	'search.toOpen': 'to open',
	'search.toRun': 'to run',
	'search.toCopy': 'to copy',
	'search.runAria': 'Run prompt',
	'search.copyAria': 'Copy prompt to clipboard',
	'search.noMatch': 'No prompts match this search.',
	'search.none': 'No prompts yet — create one with the "Create prompt note" command.',
	'search.clear': 'Clear filters',

	// Playground
	'play.placeholder': 'Enter a test input for this agent…',
	'play.idle': 'Response will appear here.',
	'play.run': 'Run',
	'play.stop': 'Stop waiting',
	'play.notAgent': 'The playground only works on a note with type: agent.',
	'play.busy': 'A test is already running for this agent — wait for it to finish or discard it first.',
	'play.empty': 'enter a test input before running.',
	'play.fenceConflict':
		'this test input has a line starting with the code-block delimiter (```), which would break the playground block — use a tilde fence (~~~) instead, or remove that line.',
	'play.noSystemPrompt':
		"this agent has no System Prompt yet — add one above before running a test. If you already typed something and still see this, check you didn't paste it below an invisible marker; try Source Mode to see the full structure.",
	'play.noSection': 'this agent note has no Playground section yet — run "Adopt agent note structure" first.',
	'play.fenceMalformed': "this agent note's playground fence is malformed ({problem}) — fix it by hand before running a test.",
	'play.saveFailed': 'could not save your test input ({error}).',
	'play.modelFailed': 'could not resolve a provider/model ({error}).',
	'play.cancelled': 'Test cancelled — no model was chosen.',
	'play.noKey': 'No {provider} key configured. Add one in Settings > Prompt and Agent Studio.',
	'play.failed': 'Test failed ({error}).',
	'play.failedNotice': 'Prompt and Agent Studio: {provider} test failed ({error}).',

	// Agent structure and changelog
	'agent.anchorsBroken':
		'This agent note\'s section structure is broken (marker {marker}, {problem}) — fix it, or run "Adopt agent note structure" first.',
	'changelog.noFolder':
		'Prompt and Agent Studio: changelog not recorded — "Changelog folder" is empty in the plugin settings.',
	'changelog.notIndexed':
		'Prompt and Agent Studio: changelog {target} exists on disk but is not indexed yet — the stamp will be written on the next edit.',
	'changelog.failed':
		'Prompt and Agent Studio: changelog not recorded in {target} — {error}',
	'changelog.renameToo':
		'Prompt and Agent Studio: agent note renamed — rename its changelog too: {oldTarget} → {newTarget}. Otherwise the next stamp starts a new changelog.',
	'changelog.folderInTheWay':
		'A folder exists at {path}, where a note was expected.',
	'set.changelogTarget':
		'Changelog destination',
	'set.changelogTargetDesc':
		'Where each automatic changelog stamp of an agent note is written. "External" keeps the agent note free of history: stamps go to <folder>/<note name>-changelog.md and the changelog never writes to the agent note.',
	'set.changelogNote':
		'Inside the agent note (pas:changelog region)',
	'set.changelogExternal':
		'External note, one per agent',
	'set.changelogFolder':
		'Changelog folder',
	'set.changelogFolderDesc':
		'Vault-relative folder for external changelogs. Empty means the default.',
	'set.changelogFolderFound':
		'Folder found: {folder}',
	'set.changelogFolderNew':
		'Folder will be created on the first external stamp: {folder}',
	'changelog.anchorsBroken':
		'Prompt and Agent Studio: changelog could not be recorded — anchor marker "{marker}" is missing or malformed in this agent note.',

	// Claude Code sync
	'sync.failed': 'Prompt and Agent Studio: sync failed ({error}).',
	'sync.desktopOnly': 'File sync is only available on desktop.',
	'sync.emptySlug': "This note's title produced an empty filename — rename the note before syncing.",
	'sync.noSystemPrompt': "This agent note's System Prompt section is empty — write the system prompt before syncing.",
	'sync.outsideFolder':
		"This note's filename would resolve outside the configured folder ({folder}) — rename the note before syncing.",
	'sync.readFailed': 'Could not read {path} ({error}).',
	'sync.writeFailed': 'Could not write {path} ({error}).',
	'sync.done': 'Synchronized: {path}',

	// Settings
	'set.legacyKey':
		'An older {provider} key is still saved in this vault by another device. It moves out the next time the plugin opens on that device, or you can delete it with the trash button.',
	'set.removeKey': 'Remove key',
	'set.keyUnreadable':
		'Prompt and Agent Studio: could not read the saved {provider} key. It may have been saved on a different device. Please re-enter it.',
	'set.folderFound': 'Folder found: {folder}',
	'set.folderInVault':
		'This folder is inside the vault, so each file written there also shows up as a note with the same name. Prefer the folder your tool reads.',
	'set.folderMissing': 'Folder does not exist: {folder}',
	'set.folderNotDir': 'Path exists but is not a folder: {folder}',
	'set.maxTokens': 'Maximum answer size',
	'set.maxTokensDesc':
		'In tokens, including the model\'s reasoning. Sent to Anthropic, which requires a limit. Default: {default}.',
	'set.timeout': 'Time limit',
	'set.timeoutDesc': 'How many minutes to wait for an answer. Default: {default}.',

	// Destinations, import, panel (2.0)
	'cmd.sync':
		'Sync note with its destinations',
	'cmd.createSkill':
		'Create skill note',
	'cmd.createInstructions':
		'Create instructions note',
	'cmd.destinations':
		'Choose destinations',
	'cmd.import':
		'Import agents and skills from disk',
	'cmd.check':
		'Check note quality',
	'cmd.exportFile':
		'Export prompt as file',
	'cmd.exportSkill':
		'Export prompt as skill',
	'cmd.panel':
		'Open Studio panel',
	'ui.save':
		'Save',
	'ui.add':
		'Add',
	'create.skillHint':
		'What the skill does and when to use it. Tools read only this to decide whether to load it.',
	'create.failed':
		'Prompt and Agent Studio: could not create the note ({error}).',
	'guard.openSyncable':
		'Open an agent, skill or instructions note first.',
	'guard.openCheckable':
		'Open an agent or skill note first.',
	'sync.notSyncable':
		'Sync only works on a note with type: agent or type: skill, in a destination of the same kind.',
	'sync.notConfigured':
		'No folder is configured for {target} — set it in Settings → Prompt and Agent Studio.',
	'sync.wrongPlatform':
		'This agent\'s platform is "{platform}" and it has no file destination. Choose one with the "Choose destinations" command.',
	'sync.noDestination':
		'This note has no destination yet. Choose one with the "Choose destinations" command.',
	'sync.noSkillBody':
		'This note is empty — write the instructions before syncing.',
	'sync.noDescription':
		'{target} requires a description. Fill in the "{property}" Property: without it, the tool does not know when to use this item.',
	'sync.tooLong':
		'{target} accepts at most {max} characters of instructions, and this note has more.',
	'sync.checkFailed':
		'Could not check the {target} folder ({error}).',
	'sync.folderMissing':
		'The {target} folder does not exist: {folder}. Create it yourself or fix the path in Settings.',
	'sync.notDirectory':
		'The {target} path is not a folder: {folder}.',
	'sync.oldKept':
		'The previous file is still there: {path}. The tool will load both until you delete it.',
	'sync.secretBody':
		'The text contains something that looks like an access key ({sample}). It would be written to {path}, outside the vault, where it may end up in a repository.',
	'instructions.heading':
		'Files for these instructions',
	'instructions.explain':
		'The note is written as a marked block inside each file, for example AGENTS.md or CLAUDE.md. The rest of the file is never touched. The list is saved on this device only.',
	'instructions.add':
		'Add a file',
	'instructions.unlink':
		'Unlink (the file keeps the block)',
	'instructions.noFiles':
		'These instructions have no file yet. Add one with the "Choose destinations" command.',
	'instructions.broken':
		'The marked block in {path} is damaged ({problem}). Fix or delete the pas:instructions lines by hand.',
	'instructions.markerInside':
		'This note contains a pas:instructions marker, which would break the block. Remove it first.',
	'instructions.notAbsolute':
		'Use the full path of the file, starting at the drive or root: {path}',
	'instructions.notMarkdown':
		'Only .md or .mdc files can be used: {path}',
	'instructions.noFolder':
		'The folder of this file does not exist: {path}',
	'instructions.isFolder':
		'This is a folder, not a file: {path}',
	'destinations.noFolder':
		'No folder set yet. Set it in the plugin settings.',
	'destinations.hint':
		'Turning a destination off does not delete a file already written.',
	'destinations.saveFailed':
		'Prompt and Agent Studio: could not save the destinations ({error}).',
	'import.explain':
		'These files are not linked to any note. Each one you leave on becomes a note, and the file stays where it is.',
	'import.nothing':
		'No new agents or skills were found in the configured folders.',
	'import.risks':
		'Read the file before trusting it. It:',
	'import.unmanaged':
		'Kept only in the file: {keys}',
	'import.skipped':
		'Could not be read:',
	'import.confirm':
		'Import',
	'import.done':
		'Prompt and Agent Studio: {count} note(s) created.',
	'import.failed':
		'Prompt and Agent Studio: not imported — {items}',
	'import.hasAnchors':
		'contains pas: markers, reserved for the structure of agent notes',
	'import.riskHooks':
		'runs commands through hooks',
	'import.riskMcp':
		'starts its own MCP servers',
	'import.riskCommands':
		'runs commands when loaded (!`…`)',
	'import.riskPermissions':
		'skips permission prompts ({mode})',
	'import.riskBash':
		'may use the terminal without asking',
	'export.empty':
		'this note has no prompt text',
	'export.askVariables':
		'Before starting, ask for the value of each of these items if it was not given: {names}. In the text below they appear between double braces.',
	'export.done':
		'Prompt and Agent Studio: exported to {path}',
	'export.failed':
		'Prompt and Agent Studio: export failed ({error}).',
	'export.confirm':
		'Export',
	'quality.heading':
		'Quality of {title}',
	'quality.clean':
		'No problems found.',
	'quality.error':
		'Error',
	'quality.warning':
		'Warning',
	'quality.noDescription':
		'The "{property}" Property is empty, so tools cannot tell when to use this item.',
	'quality.shortDescription':
		'The description is very short. Say what it does and when to use it.',
	'quality.longDescription':
		'The description has {length} characters; the limit is {max}.',
	'quality.longCompatibility':
		'skill_compatibility is longer than {max} characters.',
	'quality.longSkill':
		'The skill has {lines} lines. Above {max}, move details to separate files in its folder.',
	'quality.noName':
		'The title leaves no valid name. Use letters from a to z or numbers.',
	'quality.renamed':
		'The skill will be called "{name}": names accept only lowercase letters, numbers and hyphens.',
	'quality.secret':
		'The text contains something that looks like an access key ({sample}).',
	'quality.noDestination':
		'No destination chosen yet.',
	'quality.cursorTwice':
		'Cursor already reads the Claude Code folder of a project, so this agent may appear twice there.',
	'quality.wrongType':
		'{property} was ignored: the value is not of type {type}.',
	'quality.unknownValue':
		'{property}: "{value}" is not a known value ({values}).',
	'diff.summary':
		'{added} line(s) added, {removed} removed',
	'diff.gap':
		'… {count} unchanged line(s)',
	'panel.filter':
		'Filter by name…',
	'panel.refresh':
		'Refresh',
	'panel.empty':
		'No notes yet. Create one, or let the setup guide make some examples.',
	'panel.noMatch':
		'No note with this name.',
	'panel.prompt':
		'Prompts',
	'panel.agent':
		'Agents',
	'panel.skill':
		'Skills',
	'panel.instructions':
		'Instructions',
	'panel.issues':
		'{count} issue(s) to review',
	'state.synced':
		'up to date',
	'state.missing':
		'not written yet',
	'state.vault-changed':
		'changed in the vault',
	'state.disk-changed':
		'changed on disk',
	'state.blocked':
		'needs attention',
	'set.foldersHeading':
		'Destination folders',
	'set.foldersDesc':
		'One folder per tool, where that tool already reads its files. Leave empty the ones you do not use. Saved on this device only. The plugin never creates these folders.',
	'set.folderDesc':
		'Example: {example}',
	'set.folderNone':
		'No folder set.',

	'action.failed':
		'Prompt and Agent Studio: {error}',
	'cmd.saveVersion':
		'Save version',
	'cmd.versions':
		'View versions',
	'cmd.createEval':
		'Create test for this note',
	'cmd.runEval':
		'Run test',
	'guard.openVersioned':
		'Open a prompt, agent, skill or instructions note first.',
	'model.empty':
		'Type or choose a model ID first.',
	'run.noUrl':
		'Prompt and Agent Studio: the address of this provider is missing. Add it in Settings > Prompt and Agent Studio.',
	'vars.lastValue':
		'Value used last time',
	'vars.fromNote':
		'From the note "{note}"',
	'vars.noSelection':
		'No text is selected in "{note}"',
	'vars.emptyNote':
		'The note "{note}" is empty',
	'vars.noNote':
		'No other note was opened yet',
	'version.reason':
		'What changed (optional)',
	'version.reasonHint':
		'Helps you recognise this version later.',
	'version.saved':
		'Version v{number} saved.',
	'version.unchanged':
		'Nothing changed since v{number}, so no version was saved.',
	'version.failed':
		'Prompt and Agent Studio: could not finish with the version ({error}).',
	'version.wrongType':
		'Only prompt, agent, skill and instructions notes have versions and tests.',
	'version.empty':
		'This note has no text yet.',
	'version.none':
		'This note has no saved versions. Use "Save version" to create the first one.',
	'version.heading':
		'Versions of {title}',
	'version.from':
		'Compare',
	'version.to':
		'With',
	'version.current':
		'current',
	'version.currentNote':
		'The note as it is now',
	'version.same':
		'These two are identical.',
	'version.open':
		'Open version',
	'version.restore':
		'Restore this version',
	'version.restoreHint':
		'Both buttons use the version chosen in "Compare". Before restoring, the current note is saved as a version.',
	'version.pickOne':
		'Choose a saved version in "Compare".',
	'version.beforeRestore':
		'Before restoring v{number}',
	'version.restored':
		'v{number} restored. The previous text is in v{saved}.',
	'eval.case':
		'Case',
	'eval.input':
		'Input',
	'eval.variables':
		'Variables',
	'eval.criteria':
		'Criteria',
	'eval.contains':
		'contains',
	'eval.notContains':
		'not contains',
	'eval.judge':
		'judge',
	'eval.templateIntro':
		'Each case is sent to the model and its answer is checked against the criteria. Copy the whole case to add another. Criteria you can use: `contains: text`, `not contains: text`, `regex: /pattern/i`, `json` (the answer must be valid JSON) and `judge: question` (an AI decides, with one extra call).',
	'eval.inCase':
		'Case {name}: {problem}',
	'eval.noCases':
		'No case found. Each case starts with a "## Case" heading.',
	'eval.unknownRule':
		'unknown criterion "{rule}"',
	'eval.emptyRule':
		'the criterion "{rule}" is empty',
	'eval.badRegex':
		'invalid regular expression: {value}',
	'eval.needsInput':
		'the "### Input" section is empty',
	'eval.inputUnused':
		'a prompt takes variables, not an input. Move the text to "### Variables"',
	'eval.missingVariables':
		'no value for {names} ({version})',
	'eval.notEval':
		'this is not a test note',
	'eval.noTarget':
		'the note under test was not found ({path}). Check the eval_alvo property',
	'eval.heading':
		'Test {title}',
	'eval.versions':
		'Versions',
	'eval.models':
		'Models',
	'eval.addModel':
		'Add model',
	'eval.removeModel':
		'Remove model',
	'eval.repetitions':
		'Repetitions',
	'eval.repetitionsDesc':
		'Answers vary, so repeating each case gives a more reliable result.',
	'eval.judgeModel':
		'Judge model',
	'eval.choose':
		'Choose',
	'eval.none':
		'None chosen',
	'eval.pickVersion':
		'Choose at least one version.',
	'eval.pickModel':
		'Add at least one model.',
	'eval.pickJudge':
		'Choose the judge model.',
	'eval.calls':
		'This will make {total} calls to the models. Each one may be charged by the provider.',
	'eval.callsWithJudge':
		'This will make up to {total} calls: {answers} for the answers and {judge} for the judge. Each one may be charged by the provider.',
	'eval.start':
		'Run',
	'eval.stop':
		'Stop',
	'eval.progress':
		'{done} of {total} answers ready',
	'eval.background':
		'You can close this window. The run continues, and its results are saved in the vault.',
	'eval.finished':
		'Test of {title} finished. The results are in "{folder}".',
	'eval.failed':
		'Prompt and Agent Studio: the test failed: {error}',
	'eval.results':
		'Results of {title}',
	'eval.nothingRan':
		'The test was stopped before any answer arrived.',
	'eval.col.version':
		'Version',
	'eval.col.model':
		'Model',
	'eval.col.passRate':
		'Passed',
	'eval.col.cost':
		'Cost',
	'eval.col.seconds':
		'Time per answer',
	'eval.col.failures':
		'Failed calls',
	'eval.undecided':
		'{count} undecided',
	'eval.openRun':
		'Open',
	'eval.noCost':
		'A cost of "—" means the model\'s price is missing in the settings, or the provider did not report the tokens.',
	'eval.judgeUnclear':
		'the judge gave no clear answer',
	'eval.judgeNote':
		'Judge: {model}, {calls} calls, cost {cost} (not included in this run\'s cost)',
	'eval.unknownCost':
		'unknown',
	'eval.resultNotSaved':
		'Prompt and Agent Studio: a test result could not be saved in the vault ({error}).',
	'eval.recordFailed':
		'Prompt and Agent Studio: the answer is in the note, but the run could not be recorded ({error}).',
	'set.recordRuns':
		'Record every run',
	'set.recordRunsDesc':
		'Saves a note in "{folder}" for each "Run prompt", with version, model, tokens, time and cost. Tests are always recorded.',
	'set.prices':
		'Model prices',
	'set.pricesDesc':
		'Optional, used to calculate the cost. One model per line, in US$ per million tokens: model: input / output. Copy the values from the provider\'s price page.',
	'set.pricesInvalid':
		'These price lines were not understood and will be ignored:\n{lines}',
	'panel.eval':
		'Tests',
	'sync.taken':
		'{path} is already written by the note {note}. Rename one of the two notes.',
	'import.changed':
		'the file changed after the list was opened. Open the import again',
	'changelog.taken':
		'Prompt and Agent Studio: {target} already holds the history of {note}, so this change was not recorded. Rename one of the two notes.',
	'run.needsHttps':
		'Prompt and Agent Studio: to use a key, the server address must start with https://, unless it is on this computer. Change the address or remove the key in Settings > Prompt and Agent Studio.',
	'eval.judgeReceives':
		'It receives the prompt and the answer of each case.',
	'eval.regexTooSlow':
		'the expression took too long or could not run',
	'eval.stopped':
		'not checked: the test was stopped',
	'version.changedMeanwhile':
		'the note changed while the current version was being saved, so nothing was restored. Try again',
	'model.filter':
		'Filter models',
	'run.noProfile':
		'Prompt and Agent Studio: this provider is no longer in the settings. Choose another model with "Change Model".',
	'run.needsApproval':
		'Prompt and Agent Studio: the address of this provider was not approved on this device. Check it in Settings > Prompt and Agent Studio.',
	'set.language':
		'Language',
	'set.languageDesc':
		'Language of the menus and messages. Your notes do not change.',
	'set.languageAuto':
		'Same as Obsidian',
	'set.root':
		'Folder',
	'set.rootDesc':
		'Where the plugin creates your prompts, agents, tests and results. Changing it offers to move what already exists.',
	'folder.invalid':
		'This folder name cannot be used. Avoid the characters \\ : * ? " < > | # ^ [ ] and names that start with a dot.',
	'folder.inside':
		'The new folder is inside the current one, so the notes cannot be moved there.',
	'folder.taken':
		'The notes cannot be moved because "{folder}" already exists.',
	'folder.heading':
		'Change the folder?',
	'folder.body':
		'From now on, new notes go to "{to}". You can also move everything that is in "{from}", including files of your own. Links are updated as Obsidian is set to do.',
	'folder.keep':
		'Only use it for new notes',
	'folder.move':
		'Move everything',
	'folder.moved':
		'Prompt and Agent Studio: everything is now in "{folder}".',
	'folder.busy':
		'Nothing was changed. The system did not let the folder be renamed, usually because another program is using it. Close the file manager windows and editors that are open in it, restart Obsidian and try again.',
	'folder.failed':
		'Prompt and Agent Studio: could not change the folder ({error}).',
	'set.providers':
		'AI providers',
	'set.providersDesc':
		"Choose a key from Obsidian's keychain for each provider you use, or create one there. The keychain stays on this device and is not synced with the vault.",
	'provider.add':
		'Add provider',
	'provider.edit':
		'Edit provider',
	'provider.remove':
		'Remove provider',
	'provider.removeBody':
		'Notes that use {provider} will ask for another model the next time they run. The key stays in the keychain.',
	'provider.service':
		'Service',
	'provider.serviceDesc':
		'Fills in the name and the address.',
	'provider.other':
		'Another server',
	'provider.name':
		'Name',
	'provider.address':
		'Address',
	'provider.addressDesc':
		'Any server compatible with the OpenAI Chat Completions format. Your prompts, and the key you choose, are sent to it.',
	'provider.nameMissing':
		'Give the provider a name.',
	'provider.addressInvalid':
		'Use a complete address that starts with http:// or https://, without a user or password in it.',
	'provider.notApproved':
		'{address} was added or changed on another device. Nothing is sent to it until you approve it here.',
	'provider.approve':
		'Approve address',
	'provider.test':
		'Test connection',
	'provider.testing':
		'Testing…',
	'provider.connected':
		'Connected. Models available: {count}.',
	'provider.failed':
		'Could not connect ({error}).',
	'provider.chooseKey':
		'Choose a key first.',
	'provider.keyReset':
		'Prompt and Agent Studio: the server changed, so its key was cleared. If the new server needs a key, choose it now.',
	'set.costsHeading':
		'Privacy and spending',
	'set.testsHeading':
		'Tests and history',
	'set.advanced':
		'Advanced',
	'set.noteLanguage':
		'Names used in new notes',
	'set.noteLanguageDesc':
		'Language of the Properties, headings and folders the plugin creates. Notes in both languages work side by side, and existing ones are not renamed.',
	'privacy.sendAnyway':
		'Send anyway',
	'privacy.useCodes':
		'Replace with codes and send',
	'privacy.foundHeading':
		'Sensitive data found',
	'privacy.foundBody':
		'This text goes to {providers} and seems to contain the data below. With codes, the model receives something like [EMAIL_1], and the real values come back in the answer.',
	'privacy.kind.SECRET':
		'Access key',
	'privacy.kind.PASSWORD':
		'Password',
	'privacy.kind.EMAIL':
		'Email',
	'privacy.kind.CPF':
		'CPF',
	'privacy.kind.CNPJ':
		'CNPJ',
	'privacy.blocked':
		'Not sent: the text comes from a private note, and {provider} is not on this computer. Choose a local model, or change what is private in the settings.',
	'limit.daily':
		'The daily limit of {limit} was reached. Nothing else is sent today, unless you change it in the settings.',
	'limit.monthly':
		'The monthly limit of {limit} was reached. Nothing else is sent this month, unless you change it in the settings.',
	'limit.noPriceHeading':
		'Price not known',
	'limit.noPriceBody':
		'There is no price for {models}, so your spending limit cannot be guaranteed. You can update the prices in the settings.',
	'eval.estimate':
		'Estimated cost: {cost}, assuming answers of about {tokens} tokens.',
	'eval.estimateUnknown':
		'Estimated cost: unknown, because a price is missing. You can update the prices in the settings.',
	'eval.overLimit':
		'This may not finish. {limit} The test stops when a limit is reached and keeps the answers it already has.',
	'set.sensitive':
		'Sensitive data',
	'set.sensitiveDesc':
		'Looks for access keys, passwords, emails, CPF and CNPJ before sending. It helps, but does not find everything.',
	'set.sensitive.ask':
		'Ask every time',
	'set.sensitive.codes':
		'Always replace with codes',
	'set.sensitive.off':
		'Do not check',
	'set.privateFolders':
		'Private folders',
	'set.privateFoldersDesc':
		'One per line. Notes in them are only sent to models on this same computer. Any note with the property "private: true" is also private.',
	'set.privateTags':
		'Private tags',
	'set.privateTagsDesc':
		'Separated by commas. Notes with one of these tags are also private.',
	'set.dailyLimit':
		'Daily limit (US$)',
	'set.monthlyLimit':
		'Monthly limit (US$)',
	'set.dailyLimitDesc':
		'Empty: no limit. Spent today: {spent}.',
	'set.monthlyLimitDesc':
		'Empty: no limit. Spent this month: {spent}. Estimate for this vault on this device; the last call may go slightly over the limit.',
	'set.limitInvalid':
		'Use a number greater than zero, such as 2.50.',
	'set.priceList':
		'Public price list',
	'set.priceListNone':
		'Not downloaded yet. It comes from the LiteLLM project on GitHub, only when you click. Prices typed below take priority.',
	'set.priceListDate':
		'{count} prices, updated on {date}. From the LiteLLM project on GitHub. Prices typed below take priority.',
	'set.priceUpdate':
		'Update prices',
	'set.priceUpdated':
		'Prices updated: {count} models.',
	'set.priceFailed':
		'Prompt and Agent Studio: could not update the prices ({error}).',
	'set.metricsOnly':
		'Record only numbers',
	'set.metricsOnlyDesc':
		'Run and test notes keep the model, tokens, time, cost and results, without the prompts, answers, variables or criteria.',

	// Sync preview, undo, inspection (2.1.5)
	'cmd.syncAll':
		'Sync all notes',
	'cmd.undoSync':
		'Undo sync',
	'sync.doneMany':
		'{count} files updated. To go back, use "Undo sync".',
	'sync.upToDate':
		'nothing to do, everything is already up to date.',
	'sync.nothing':
		'no note has a destination yet. Choose one with the command "Choose destinations".',
	'sync.emptyDescription':
		'The Property "{property}" is empty, so the tool does not know when to use this item.',
	'preview.heading':
		'Review before syncing',
	'preview.explain':
		'Only what is on will be written. The previous content is kept, so you can go back with "Undo sync".',
	'preview.again':
		'These changed while the list was open, so they were not written. Review them again.',
	'preview.disk-changed':
		'Changed outside the plugin',
	'preview.disk-changedDesc':
		'Writing replaces what is in the file now.',
	'preview.remove':
		'Old files of renamed notes',
	'preview.removeDesc':
		'Turned on, the old file is deleted after the new one is written. If it stays, the tool loads both.',
	'preview.missing':
		'New files',
	'preview.missingDesc':
		'They do not exist yet and will be created.',
	'preview.vault-changed':
		'Updates',
	'preview.vault-changedDesc':
		'Only the note changed since the last sync.',
	'preview.blocked':
		'Not possible yet',
	'preview.blockedDesc':
		'Fix the reason shown and sync again.',
	'preview.showChange':
		'Show changes',
	'preview.apply':
		'Write ({count})',
	'undo.explain':
		'Files changed by the plugin, newest first. The last {count} changes of each file are kept on this device only.',
	'undo.empty':
		'No file was changed on this device yet.',
	'undo.unavailable':
		'Could not read the saved copies ({error}).',
	'undo.created':
		'created',
	'undo.changed':
		'updated',
	'undo.removed':
		'deleted',
	'undo.button':
		'Undo',
	'undo.clear':
		'Delete copies',
	'undo.clearDesc':
		'Deletes the copies kept on this device. The files stay as they are.',
	'undo.nothing':
		'{path} is already as it was before.',
	'undo.edited':
		'{path} was created by the plugin but changed since, so it was not deleted. Delete it yourself if you no longer need it.',
	'undo.moved':
		'{path} changed while the question was open, so nothing was done. Try again.',
	'undo.done':
		'Undone: {path}',
	'undo.restoreHeading':
		'Bring back the previous content?',
	'undo.restoreBody':
		'{path} will have the content from before this sync. The note does not change.',
	'undo.restore':
		'Bring back',
	'undo.deleteHeading':
		'Delete the file that was created?',
	'undo.deleteBody':
		'{path} did not exist before this sync. The note does not change.',
	'undo.delete':
		'Delete file',
	'undo.changedSince':
		'The file changed after this sync. Those later changes would be replaced too.',
	'import.notGuaranteed':
		'The warnings help you decide, but they do not guarantee that a file is safe. Read what comes from others.',
	'import.show':
		'Read the file',
	'import.hosts':
		'Points to: {hosts}',
	'import.riskPrograms':
		'has programs in its folder ({files})',
	'import.riskUnread':
		'has files that could not be checked ({files})',
	'import.riskTooMany':
		'has too many files to check them all',
	'import.riskInvisible':
		'has invisible characters, which can hide instructions ({characters})',
	'import.andMore':
		'and {count} more',
	'set.useFolder':
		'Use the folder found',

	// Comparison, test state, help from AI, selection, linked notes (2.1.6)
	'cmd.runOnSelection':
		'Run prompt on selection',
	'cmd.suggestCases':
		'Suggest test cases with AI',
	'cmd.compareRuns':
		'Compare test results',
	'cmd.improve':
		'Improve with AI',
	'ui.back':
		'Back',
	'vars.linked':
		'Text of the linked note. Changes here apply only to this run.',
	'vars.linkMissing':
		'the linked note {name} was not found',
	'vars.linkWhole':
		'{name} points to a part of a note. Link the whole note instead',
	'selection.pick':
		'Choose a prompt to run on the selected text',
	'selection.none':
		'Select some text in a note first.',
	'selection.replace':
		'Replace selection',
	'selection.confirm':
		'Replace',
	'selection.below':
		'Insert below',
	'selection.copied':
		'Answer copied.',
	'selection.changed':
		'Prompt and Agent Studio: the selected text changed or the note is no longer open, so nothing was written. You can still copy the answer.',
	'compare.heading':
		'Answers side by side',
	'compare.criterion':
		'Criterion {number}',
	'compare.passed':
		'{passed} of {total}',
	'compare.answer':
		'Answer {number}',
	'compare.choose':
		'Choose results to compare ({count})',
	'compare.none':
		'there are no test results for this note yet',
	'test.passed':
		'Test: passed',
	'test.failed':
		'Test: failed',
	'test.untested':
		'Test: not run on this text',
	'test.explain':
		'Result of the tests with the text as it is now',
	'test.failedSync':
		'This text failed its last test.',
	'test.untestedSync':
		'This text has not been fully tested since it last changed.',
	'assistant.waiting':
		'Prompt and Agent Studio: waiting for {model}...',
	'cases.heading':
		'Suggested cases',
	'cases.explain':
		'Read them and change what you need. Nothing runs when you save.',
	'improve.goal':
		'What to improve (optional)',
	'improve.goalHint':
		'For example: shorter answers. The text of this note is sent to its model. You see the changes before anything is replaced.',
	'improve.heading':
		'Changes suggested for {title}',
	'improve.explain':
		'If you accept, the current text is saved as a version first.',
	'improve.apply':
		'Accept',
	'improve.lost':
		'Variables or links that disappeared: {names}',
	'improve.added':
		'New variables or links: {names}',
	'improve.incomplete':
		'the model did not return a complete text, so there is nothing to compare. Try again or use another model',
	'improve.same':
		'The model suggested no changes.',
	'improve.reason':
		'Before improving with AI',
	'improve.done':
		'Text replaced. The previous one is in v{number}.',
	'improve.changed':
		'the note changed after the text was sent, so nothing was replaced. Try again',
	'improve.marks':
		"the suggested text has one of the plugin's own marks, so it was not used",

	// Setup guide and panel (2.2.0)
	'cmd.setup': 'Open setup guide',
	'guard.openTestable': 'Open a prompt, agent, skill, instructions or test note first.',
	'set.setup': 'Setup guide',
	'set.setupDesc': 'Language, folder, AI provider, tools and examples, step by step.',
	'set.setupOpen': 'Open',
	'setup.step': 'Step {number} of {total}',
	'setup.next': 'Next',
	'setup.finish': 'Finish',
	'setup.leave': 'Set up later',
	'setup.closed': 'Prompt and Agent Studio: you can open the setup guide again from the settings or the command palette.',
	'setup.language': 'Welcome to Prompt and Agent Studio',
	'setup.languageText': 'Write your prompts, agents and skills as notes, test them on different AI models and use them in your tools. First, choose the language.',
	'setup.folder': 'Where should your notes go?',
	'setup.folderText': 'Everything the plugin creates in the vault stays in this folder. You can change it later.',
	'setup.provider': 'Connect an AI model',
	'setup.providerText': 'Needed only to run prompts and tests. The provider may charge for each use.',
	'setup.later': 'Not now',
	'setup.address': 'Your prompts are sent to {address}.',
	'setup.local': '{provider} runs on this computer and needs no key. Open it before testing.',
	'setup.key': 'API key',
	'setup.keyDesc': 'Create it on the {provider} website. It stays in the keychain of Obsidian, on this device.',
	'setup.tools': 'Tools on this computer',
	'setup.toolsText': 'The plugin can write your agents and skills to these folders. Nothing is written until you sync and confirm.',
	'setup.noTools': 'No known tool folder was found. You can add folders later, in the settings.',
	'setup.examples': 'Start with examples',
	'setup.examplesText': 'Ready-made notes to try, change or delete.',
	'setup.examplesToggle': 'Create the examples',
	'setup.examplesDesc': 'Each one comes with a test. Notes that already exist are not changed.',
	'test.none': 'This note has no test',
	'test.noneBody': 'A test runs "{note}" on example cases and checks each answer.',
	'test.write': 'Write it myself',
	'test.which': 'Which test?',
	'test.whichBody': '"{note}" has more than one.',
	'panel.create': 'Create',
	'panel.run': 'Run',
	'panel.runHint': 'Run the open prompt, or look for one',
	'panel.test': 'Test',
	'panel.testHint': 'Test the open note',
	'panel.sync': 'Sync',
	'panel.all': 'All',
	'panel.attention': 'To review',
	'panel.recent': 'Recent',
	'panel.more': 'Show {count} more',
	'panel.first': 'Create your first prompt',
	'gov.heading': 'AI governance',
	'gov.sectionDesc': 'Paid module, with its own license. Everything else in the plugin stays free.',
	'gov.simulated': 'Test build: the license is simulated and nothing is sent. Keys: {keys}.',
	'gov.license': 'License',
	'gov.licensePlaceholder': 'Paste your key',
	'gov.activate': 'Activate',
	'gov.buy': 'Buy',
	'gov.renew': 'Renew',
	'gov.check': 'Check now',
	'gov.remove': 'Remove from this device',
	'gov.activated': 'License activated.',
	'gov.checked': 'License checked.',
	'gov.removed': 'License removed from this device.',
	'gov.removedOffline': 'The key was removed from this device, but the store did not confirm it. This device may still count in your license.',
	'gov.status.none': 'No license on this device.',
	'gov.status.active': 'Active until {date}.',
	'gov.status.trial': 'Trial until {date}.',
	'gov.status.forever': 'Active, with no end date.',
	'gov.status.expired': 'The license has expired. Your notes remain readable.',
	'gov.status.cancelled': 'The store no longer accepts this license. Your notes remain readable.',
	'gov.status.unverified': 'The license could not be checked for more than 14 days. Connect to the internet and check again.',
	'gov.problem.empty': 'Paste the key first.',
	'gov.problem.invalid': 'The store does not know this key.',
	'gov.problem.expired': 'This license has expired.',
	'gov.problem.cancelled': 'This license was cancelled.',
	'gov.problem.too-many-devices': 'This license is already in use on all the devices it allows. Remove it from one of them.',
	'gov.problem.unreachable': 'Could not reach the store. Try again later.',
	'gov.problem.keychain': 'Obsidian could not keep the key in its keychain.',
	'gov.configure': 'Configure governance',
	'gov.configureLocked': 'Needs an active governance license.',
	'gov.configureOn': 'Governance is on.',
	'gov.configureOff': 'Governance is off.',
	'gov.explain': 'Who answers for each prompt, agent, skill and instruction, and which ones are approved. No note changes until you fill in its record.',
	'gov.enabled': 'Turn governance on',
	'gov.enabledDesc': 'Off, the plugin works exactly like the free version.',
	'gov.approver': 'Your name',
	'gov.approverDesc': 'Goes in the approvals made on this device. It is stated by you: the plugin has no login to prove it.',
	'gov.approverMissing': 'Enter your name to turn governance on.',
	'gov.savedOn': 'Saved. Governance is on.',
	'gov.savedOff': 'Saved. Governance is off.',
	'gov.saveFailed': 'Could not save. Try again.',
	'panel.record': 'Incomplete record',
	'cmd.record': 'Governance record',
	'cmd.inventory': 'Open AI inventory',
	'gate.retired': '"{note}" is retired and is not run. To use it again, change its status in the governance record.',
	'gate.retiredWarning': 'The governance license is not active: "{note}" is retired and was run anyway.',
	'sync.retiredWarning': 'This note is retired. The governance license is not active, so it can still be written.',
	'sync.retired': '"{note}" is retired. There are no files to remove.',
	'sync.retiredEdited': 'The note is retired, but this file was changed outside the plugin. Remove it yourself if you no longer need it: {path}',
	'sync.removed': 'Removed: {path}',
	'sync.removedMany': '{count} files changed for retired notes.',
	'preview.retired': 'Files of retired notes',
	'preview.retiredDesc': 'When on, the file is deleted. In a shared instructions file, only the block of the note is taken out.',
	'rec.heading': 'Governance record: {note}',
	'rec.wrongType': 'Open a prompt, agent, skill or instructions note.',
	'rec.saved': 'Record saved: {note}',
	'rec.owner': 'Owner',
	'rec.ownerDesc': 'Who answers for this item.',
	'rec.purpose': 'Purpose',
	'rec.purposeDesc': 'What it is used for.',
	'rec.data': 'Types of data',
	'rec.dataDesc': 'What it receives or handles. More than one can be on.',
	'rec.data.public': 'Public',
	'rec.data.publicDesc': 'Anyone may see it.',
	'rec.data.internal': 'Internal',
	'rec.data.internalDesc': 'For use inside the organization.',
	'rec.data.confidential': 'Confidential',
	'rec.data.confidentialDesc': 'Contracts, strategy, secrets.',
	'rec.data.personal': 'Personal',
	'rec.data.personalDesc': 'Identifies someone: name, document, contact, health.',
	'rec.risk': 'Risk',
	'rec.riskDesc': 'Turn on what is true for this item.',
	'rec.trait.commands': 'Runs commands or programs',
	'rec.trait.commandsDesc': 'Terminal, scripts, automations. High risk.',
	'rec.trait.people': 'Influences decisions about people',
	'rec.trait.peopleDesc': 'Hiring, credit, health, discipline. High risk.',
	'rec.trait.files': 'Writes files',
	'rec.trait.filesDesc': 'Creates or changes files. Medium risk.',
	'rec.trait.published': 'The result is published or sent to others',
	'rec.trait.publishedDesc': 'Without much review in between. Medium risk.',
	'rec.detected': 'On because the settings of this item allow it, or set no limit on its tools.',
	'rec.result': '{risk}. Why: {why}.',
	'rec.resultPending': 'Choose the types of data to see the risk.',
	'rec.noReasons': 'none of the points above applies',
	'rec.risk.low': 'Low risk',
	'rec.risk.medium': 'Medium risk',
	'rec.risk.high': 'High risk',
	'rec.riskUnknown': 'Risk not set',
	'rec.chosen': 'Risk to record',
	'rec.chosenNone': 'The calculated one',
	'rec.reason': 'Reason for the change',
	'rec.reasonDesc': 'Why the calculated risk does not fit.',
	'rec.reasonMissing': 'Write the reason for recording a different risk.',
	'rec.status': 'Status',
	'rec.statusDesc': 'A retired item is not run or synced, and the plugin offers to remove its files. It can still be tested.',
	'rec.status.draft': 'Draft',
	'rec.status.review': 'In review',
	'rec.status.approved': 'Approved',
	'rec.status.retired': 'Retired',
	'panel.expiring': 'Expired or expiring',
	'cmd.approve': 'Approve item',
	'cmd.checkHistory': 'Check decision history',
	'rec.standing.draft': 'Draft',
	'rec.standing.review': 'In review',
	'rec.standing.approved': 'Approved until {date}',
	'rec.standing.changed': 'Changed after the approval',
	'rec.standing.expired': 'Approval expired on {date}',
	'rec.standing.retired': 'Retired',
	'gov.validity': 'Days an approval is valid',
	'gov.validityDesc': 'Applies to the next approvals. The ones already given keep their date.',
	'gov.validityWrong': 'Each period must be a whole number of days, from 1 to {max}.',
	'approve.heading': 'Approve: {note}',
	'approve.content': 'What is being approved',
	'approve.changes': 'Changes since the last approval',
	'approve.sameText': 'The text and the settings are the same as in the last approval.',
	'approve.linked': 'Linked notes, also part of the approval: {notes}',
	'approve.until': 'Valid until {date}, while the text, settings, purpose, data and risk stay the same',
	'approve.noTest': 'Test: this note has none',
	'approve.needsTest': 'A high risk item needs a passed test of the current text. Without it, it can only be approved as an exception.',
	'approve.noTestWarning': 'There is no passed test of the current text.',
	'approve.by': 'Approved by',
	'approve.reason': 'Reason',
	'approve.reasonDesc': 'Why it can be used.',
	'approve.exceptionDesc': 'Why it can be used without a passed test. It goes in the history as an exception.',
	'approve.confirm': 'Approve',
	'approve.asException': 'Approve as an exception',
	'approve.missing': 'Enter the name and the reason.',
	'approve.retired': 'This note is retired. Change its status in the governance record before approving it.',
	'approve.incomplete': 'Fill in the governance record first.',
	'approve.pickModel': 'Choose the model of this prompt first: it is part of the approval.',
	'approve.changedMeanwhile': 'Not approved: the note or its record changed while the screen was open. Open it again to see how it is now.',
	'approve.versionReason': 'Approved',
	'approve.done': '"{note}" approved until {date}.',
	'decision.approval': '"{note}" was approved in version {version}. {risk}. {test}. Valid until {date}.',
	'decision.exception': '"{note}" was approved as an exception in version {version}. {risk}. {test}. Valid until {date}.',
	'decision.risk': 'The risk of "{note}" went from "{from}" to "{to}".',
	'decision.status': 'The status of "{note}" went from "{from}" to "{to}".',
	'decision.rules': 'The governance rules changed:',
	'decision.validity': '{risk}: approval valid for {days} days.',
	'history.clean': 'No problem found. Decisions checked: {count}.',
	'history.empty': 'No decision recorded yet.',
	'history.altered': 'Changed after they were written. An approval in one of them does not count:',
	'history.missing': 'A decision made before these is missing:',
	'history.limits': 'This finds common changes, but does not prevent them. It may not notice when the latest decisions are deleted or when everything is rewritten.',
	'gate.noRisk': '"{note}" has no risk set yet. Fill in its governance record.',
	'gate.notApproved': '"{note}" has no valid approval ({risk} · {standing}).',
	'gate.approveFirst': 'Use "Approve item" before running or syncing it. It can still be tested.',
	'gate.lockEnded': 'It was not held back because the governance license is not active.',
	'data.blocked': 'The rules do not allow sending data of this type to {provider} / {model}: {type}, set in "{note}".',
	'data.undeclared': '"{note}" does not say which types of data it uses, so no data rule applies to it. Fill in its governance record.',
	'data.personalFound': 'The text seems to have personal data, but "{note}" does not declare it in its governance record.',
	'gov.lock': 'Items without a valid approval',
	'gov.lockDesc': 'What happens when running or syncing one. Testing is always allowed, and copying or exporting only warns.',
	'gov.lock.block': 'Block',
	'gov.lock.warn': 'Warn',
	'gov.lock.off': 'Allow',
	'gov.dataRules': 'Rules by type of data',
	'gov.dataRulesDesc': 'Which providers may get each type. Models on this computer always may. They also apply to tests. With more than one type, all of them must allow it.',
	'gov.dataRulesOn': 'Apply the rules',
	'gov.dataRulesEnded': 'The rules go on protecting your data without an active license. They can be turned off, but not edited.',
	'gov.dataRulesTurnOff': 'Turn rules off',
	'gov.rule.any': 'Any provider',
	'gov.rule.chosen': 'Chosen providers',
	'gov.rule.local': 'Only this computer',
	'gov.ruleModels': 'Models, or empty for all',
	'decision.lock': '{risk} without approval: {level}.',
	'decision.dataRulesOn': 'Rules by type of data: on.',
	'decision.dataRulesOff': 'Rules by type of data: off.',
	'decision.dataRule': '{type}: {allowed}.',
	'cmd.report': 'Create governance report',
	'report.explain': 'Creates a note and a CSV with the inventory, approvals, exceptions, blocks and costs. The text of prompts and answers is left out.',
	'report.from': 'From',
	'report.to': 'To',
	'report.create': 'Create report',
	'report.wrongPeriod': 'Enter two valid dates, the first one before the last.',
	'report.fileName': 'governance report',
	'report.done': 'Report created: {path}',
	'report.title': 'AI governance report',
	'report.period': 'Decisions and costs from {from} to {to}. The inventory is as of now.',
	'report.made': 'Created on {date} by {by}',
	'report.csv': 'Spreadsheet: {path}',
	'report.summary': 'Summary',
	'report.inUse': 'Items in use: {count}',
	'report.retired': 'Retired: {count}',
	'report.incomplete': 'With an incomplete record: {count}',
	'report.outdated': 'Approval ended by a change or by its date: {count}',
	'report.total': 'In use',
	'report.approved': 'Approved',
	'report.notApproved': 'Not approved',
	'report.testPassed': 'Test passed',
	'report.approvals': 'Approvals in the period',
	'report.exceptions': 'Exceptions in the period',
	'report.blocks': 'Blocks in the period',
	'report.otherDecisions': 'Other decisions in the period',
	'report.spending': 'Costs in the period',
	'report.spendingTotal': 'Total: {cost}.',
	'report.spendingNote': 'An estimate from the runs and tests recorded in this vault. Runs that were not recorded, and the model that judges answers, are not included.',
	'report.unpriced': 'Records without a known price, left out of the total: {count}.',
	'report.unknownCost': 'Unknown',
	'report.inventory': 'Inventory',
	'report.history': 'Decision history',
	'report.limits': 'Limits of this report',
	'report.limitName': 'The plugin has no login: the names of owners and approvers are declared, not proven.',
	'report.limitHistory': 'Checking the history reveals common changes, but does not prevent them. It may not notice when the latest decisions are deleted or when everything is rewritten.',
	'report.limitScope': 'It covers what goes through the plugin, not what other tools do with the files they received.',
	'report.limitLaw': 'It helps to organize evidence, but does not guarantee compliance with any law or standard.',
	'report.nothing': 'None.',
	'report.unreadable': 'Could not be read',
	'report.altered': '(changed after it was written)',
	'report.note': 'Note',
	'report.path': 'Path',
	'report.type': 'Type',
	'report.type.prompt': 'Prompt',
	'report.type.agent': 'Agent',
	'report.type.skill': 'Skill',
	'report.type.instructions': 'Instructions',
	'report.type.eval': 'Test',
	'report.validUntil': 'Approved until',
	'report.decidedBy': 'Approved by',
	'report.test': 'Test',
	'report.test.passed': 'Passed',
	'report.test.failed': 'Failed',
	'report.test.untested': 'Not done with this text',
	'report.test.none': 'None',
	'report.calls': 'Calls',
	'report.cost': 'Cost (US$)',
	'report.when': 'When',
	'report.decision': 'Decision',
	'report.who': 'Who',
	'report.details': 'Details',
	'report.kind.approval': 'Approval',
	'report.kind.exception': 'Exception',
	'report.kind.status': 'Status',
	'report.kind.risk': 'Risk',
	'report.kind.rules': 'Rules',
	'report.kind.block': 'Block',
	'gov.codePlaceholder': 'Purchase code or key',
	'gov.emailPlaceholder': 'Purchase email',
	'gov.whatIsSent': 'The code and the email are in the receipt from the store. A trial key needs no email. To check the license, the plugin sends the code, a fingerprint of the email (not the email itself) and a random id of this device. None of your notes are sent.',
	'gov.problem.code': 'Not found. Check the code and the email of the purchase. After paying, it may take a few minutes to work.',
};

export type MessageKey = keyof typeof en;
