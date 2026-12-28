import * as fs from 'fs';
import * as path from 'path';

// Same "validate a non-TypeScript artifact by reading it from disk" precedent
// as tests/styles.test.ts: Jest runs with cwd at the repo root, so
// process.cwd() is used rather than __dirname (fragile under this project's
// ESM config). The `as {...}` cast mirrors the JSON.parse(...) as {...}
// pattern already established in tests/anthropicAdapter.test.ts and friends
// for parsing untyped JSON.
const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'manifest.json'), 'utf-8')) as {
	version: string;
	minAppVersion: string;
};
const versions = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'versions.json'), 'utf-8')) as Record<
	string,
	string
>;
const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8')) as { version: string };

describe('release metadata', () => {
	it('manifest.json, versions.json and package.json all parse as non-empty objects with non-empty version fields', () => {
		// Non-vacuous: without this, the whole file would pass against an
		// empty {} — the same false-positive class this project's tests
		// already guard against (see tests/styles.test.ts's precedent).
		expect(typeof manifest).toBe('object');
		expect(manifest).not.toBeNull();
		expect(typeof versions).toBe('object');
		expect(versions).not.toBeNull();
		expect(typeof pkg).toBe('object');
		expect(pkg).not.toBeNull();
		expect(typeof manifest.version).toBe('string');
		expect(manifest.version.length).toBeGreaterThan(0);
		expect(typeof manifest.minAppVersion).toBe('string');
		expect(manifest.minAppVersion.length).toBeGreaterThan(0);
	});

	it('versions.json has an entry keyed exactly to manifest.version', () => {
		const hasEntry = Object.prototype.hasOwnProperty.call(versions, manifest.version);
		if (!hasEntry) {
			throw new Error(
				`versions.json is missing an entry for manifest.version "${manifest.version}" — this is the exact divergence Obsidian consumes without complaint.`
			);
		}
		expect(hasEntry).toBe(true);
	});

	it('versions.json[manifest.version] equals manifest.minAppVersion', () => {
		expect(versions[manifest.version]).toBe(manifest.minAppVersion);
	});

	it('package.json.version equals manifest.version', () => {
		expect(pkg.version).toBe(manifest.version);
	});

	it('every key and value in versions.json matches semver x.y.z', () => {
		const semver = /^\d+\.\d+\.\d+$/;
		for (const [key, value] of Object.entries(versions)) {
			expect(key).toMatch(semver);
			expect(value).toMatch(semver);
		}
	});

	it('versions.json has at least one entry', () => {
		expect(Object.keys(versions).length).toBeGreaterThan(0);
	});
});
