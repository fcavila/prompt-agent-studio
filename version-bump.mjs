import { readFileSync, writeFileSync } from 'fs';

// Modeled on obsidianmd/obsidian-sample-plugin's version-bump.mjs, with three
// adjustments documented at each point below.

const targetVersion = process.env.npm_package_version;

// Guard: `npm version <x>` sets npm_package_version before running this
// script via the "version" lifecycle hook. Run any other way (plain `node
// version-bump.mjs`), the variable is absent and the template's original
// script would write the literal string "undefined" into manifest.json,
// silently corrupting it.
if (!targetVersion || !/^\d+\.\d+\.\d+/.test(targetVersion)) {
	console.error(
		'version-bump.mjs: npm_package_version is missing or not a valid semver ' +
			'(got: ' +
			JSON.stringify(targetVersion) +
			'). This script must be invoked via `npm version <x>`, which sets that ' +
			'env var before running the "version" lifecycle hook.'
	);
	process.exit(1);
}

// Read minAppVersion from manifest.json and bump version to target version.
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const { minAppVersion } = manifest;
manifest.version = targetVersion;
// This repo's JSON files are tab-indented and end with a trailing newline;
// match that so the bump never produces a pure formatting diff.
writeFileSync('manifest.json', JSON.stringify(manifest, null, '\t') + '\n');

// Update versions.json with target version and minAppVersion from
// manifest.json. Mutating the parsed object in place (rather than building a
// new one) preserves insertion order of prior entries even when the target
// version's key already exists and is being overwritten.
const versions = JSON.parse(readFileSync('versions.json', 'utf8'));
versions[targetVersion] = minAppVersion;
writeFileSync('versions.json', JSON.stringify(versions, null, '\t') + '\n');
