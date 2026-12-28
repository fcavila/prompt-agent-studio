/** Turns agent and skill files that already exist on disk into linked notes. */

import type { App, TFile } from 'obsidian';
import { sectionHeading, bodyHasAnyAgentAnchor, generateAgentBody, replaceSectionContent } from '../agents/agentAnchors';
import { errorText, t } from '../i18n';
import { invisibleCharacters, isProgram, linkedHosts } from '../quality/inspect';
import type { PluginSettings } from '../settings/settingsSchema';
import { buildAgentFrontmatter, buildSkillFrontmatter } from '../storage/frontmatterSchema';
import type { AgentPlatform } from '../storage/frontmatterSchema';
import { propertyName } from '../storage/properties';
import { slugify } from '../storage/slugify';
import type { VaultStorage } from '../storage/vaultStorage';
import * as externalFiles from '../sync/claudeCodeSync';
import { strictName } from './names';
import { TARGETS, getTarget } from './registry';
import { folderOf, marksOf } from './targetState';
import type { ParsedFile, TargetId } from './types';

export interface ImportCandidate {
	targetId: TargetId;
	path: string;
	baseName: string;
	parsed: ParsedFile;
	/** Hash of the content the user is shown; the note is only made from this exact content. */
	hash: string;
	/** Reasons to read the file before trusting it: it can run commands or skip permission prompts. */
	risks: string[];
	/** Servers the text points to: common, so it is shown but does not turn the file off. */
	hosts: string[];
	/** The whole file, for the user to read. */
	content: string;
}

export interface ImportScan {
	candidates: ImportCandidate[];
	/** Files that could not be read, with the reason. */
	skipped: string[];
}

/** Lists files in the configured folders that no note writes to yet. Reads only. */
export function scanForImport(settings: PluginSettings): ImportScan {
	const candidates: ImportCandidate[] = [];
	const skipped: string[] = [];
	for (const target of TARGETS) {
		const check = externalFiles.checkSyncFolder(folderOf(settings, target.id));
		if (!check.ok) continue;
		const linked = Object.values(marksOf(settings, target.id)).map((mark) => mark.targetPath);
		for (const relativePath of externalFiles.listFiles(check.folder)) {
			const baseName = target.baseNameOf(relativePath);
			const resolved = externalFiles.resolveTargetPath(check.folder, relativePath);
			if (baseName === null || !resolved.ok) continue;
			const { path } = resolved;
			if (linked.some((other) => externalFiles.isSamePath(other, path))) continue;
			try {
				const content = externalFiles.readTargetFile(path).content ?? '';
				const parsed = target.parse(content);
				if (!parsed.instructions) continue;
				if (bodyHasAnyAgentAnchor(parsed.instructions)) throw new Error(t('import.hasAnchors'));
				const inspected = inspect(path, content, target.kind === 'skill');
				candidates.push({
					targetId: target.id,
					path,
					baseName,
					parsed,
					hash: externalFiles.hashContent(content),
					risks: [...findRisks(parsed), ...inspected.risks],
					hosts: inspected.hosts,
					content,
				});
			} catch (error) {
				skipped.push(`${path}: ${errorText(error)}`);
			}
		}
	}
	return { candidates, skipped };
}

const MAX_INSPECTED_BYTES = 512 * 1024;
const MAX_NAMES = 5;

/** What the file itself, and for a skill the other files in its folder, may hide. */
function inspect(path: string, content: string, isSkill: boolean): { risks: string[]; hosts: string[] } {
	const risks: string[] = [];
	const hosts = new Set(linkedHosts(content));
	const invisible = new Set(invisibleCharacters(content));
	if (isSkill) {
		const folder = externalFiles.folderNameOf(path);
		const { files, complete } = externalFiles.listTree(folder);
		const programs = files.filter(isProgram);
		if (programs.length > 0) risks.push(t('import.riskPrograms', { files: shorten(programs) }));
		const unread: string[] = [];
		for (const file of files) {
			const resolved = externalFiles.resolveTargetPath(folder, file);
			const text = resolved.ok ? externalFiles.readSmallText(resolved.path, MAX_INSPECTED_BYTES) : undefined;
			if (text === undefined) {
				if (!programs.includes(file)) unread.push(file);
				continue;
			}
			for (const host of linkedHosts(text)) hosts.add(host);
			for (const code of invisibleCharacters(text)) invisible.add(code);
		}
		if (unread.length > 0) risks.push(t('import.riskUnread', { files: shorten(unread) }));
		if (!complete) risks.push(t('import.riskTooMany'));
	}
	if (invisible.size > 0) risks.push(t('import.riskInvisible', { characters: shorten([...invisible]) }));
	return { risks, hosts: [...hosts].sort() };
}

export function shorten(names: string[]): string {
	const rest = names.length - MAX_NAMES;
	return names.slice(0, MAX_NAMES).join(', ') + (rest > 0 ? ` ${t('import.andMore', { count: rest })}` : '');
}

export function findRisks(parsed: ParsedFile): string[] {
	const risks: string[] = [];
	if (parsed.unmanaged.includes('hooks')) risks.push(t('import.riskHooks'));
	if (parsed.unmanaged.some((key) => /^mcp[-_]?servers$/i.test(key))) risks.push(t('import.riskMcp'));
	if (/(^|\s)!`[^`]+`|^\s*```!/m.test(parsed.instructions)) risks.push(t('import.riskCommands'));
	const mode = parsed.properties.cc_permission_mode;
	if (mode === 'bypassPermissions' || mode === 'dontAsk' || mode === 'acceptEdits' || mode === 'auto') {
		risks.push(t('import.riskPermissions', { mode }));
	}
	const allowed = JSON.stringify(parsed.properties.skill_allowed_tools ?? '');
	if (/\bBash\b(?!\()|Bash\(\*\)/.test(allowed)) risks.push(t('import.riskBash'));
	return risks;
}

export interface ImportDeps {
	app: App;
	vaultStorage: VaultStorage;
	settings: PluginSettings;
	saveSettings: () => Promise<void>;
	folder: string;
}

export interface ImportOutcome {
	created: TFile[];
	failed: string[];
}

export async function importItems(deps: ImportDeps, chosen: ImportCandidate[]): Promise<ImportOutcome> {
	const { app, vaultStorage, settings, folder } = deps;
	const created: TFile[] = [];
	const failed: string[] = [];
	for (const candidate of chosen) {
		const { parsed, targetId, path, hash } = candidate;
		const { kind } = getTarget(targetId);
		const name = kind === 'skill' ? strictName(candidate.baseName) : slugify(candidate.baseName);
		try {
			if (!name) throw new Error(t('sync.emptySlug'));
			if (app.vault.getAbstractFileByPath(`${folder}/${name}.md`)) {
				throw new Error(t('create.collision', { path: `${folder}/${name}.md` }));
			}
			// The list may have been open for a while, and its warnings were about the content read then.
			const onDisk = externalFiles.readTargetFile(path);
			if (!onDisk.exists || externalFiles.hashContent(onDisk.content ?? '') !== hash) {
				throw new Error(t('import.changed'));
			}
			const frontmatter = {
				...(kind === 'skill'
					? buildSkillFrontmatter(parsed.description)
					: buildAgentFrontmatter(targetId as AgentPlatform, parsed.description)),
				[propertyName('destinations')]: [targetId],
				...parsed.properties,
			};
			const file = await vaultStorage.createNote(folder, name, noteBody(kind, parsed.instructions), () => frontmatter);
			// The mark describes what the note was made from, so a later edit on either side can be told apart.
			marksOf(settings, targetId)[file.path] = {
				hash,
				mtimeMs: onDisk.mtimeMs ?? 0,
				targetPath: path,
				syncedAt: window.moment().format('YYYY-MM-DD HH:mm'),
			};
			created.push(file);
		} catch (error) {
			failed.push(`${path}: ${errorText(error)}`);
		}
	}
	if (created.length > 0) await deps.saveSettings();
	return { created, failed };
}

function noteBody(kind: 'agent' | 'skill', instructions: string): string {
	if (kind === 'skill') return `${instructions}\n`;
	return replaceSectionContent(
		generateAgentBody(),
		'system-prompt',
		`${sectionHeading('system-prompt')}\n\n${instructions}\n`
	);
}
