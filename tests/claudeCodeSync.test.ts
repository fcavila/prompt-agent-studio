import fs from 'fs';
import os from 'os';
import path from 'path';
import {
	checkSyncFolder,
	resolveTargetPath,
	hashContent,
	writeTargetFileAtomically,
	hasDiverged,
	getUsableMark,
} from '../src/sync/claudeCodeSync';
import type { ClaudeCodeSyncMark } from '../src/settings/settingsSchema';

/**
 * Unit contract for the five `claudeCodeSync.ts` primitives (08-01-PLAN.md
 * Task 2) — a real `fs`/`path`/`os`, no mocked filesystem module, same
 * discipline as `tests/secretStore.test.ts` testing real `crypto`.
 */

let tmpDir: string;

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pas-sync-primitives-'));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('checkSyncFolder', () => {
	it('returns not-configured for an empty string', () => {
		expect(checkSyncFolder('')).toEqual({ ok: false, reason: 'not-configured', folder: '' });
	});

	it('returns not-configured for a whitespace-only string', () => {
		expect(checkSyncFolder('   ')).toEqual({ ok: false, reason: 'not-configured', folder: '' });
	});

	it('returns missing for a nonexistent path', () => {
		const missing = path.join(tmpDir, 'does-not-exist');
		expect(checkSyncFolder(missing)).toEqual({ ok: false, reason: 'missing', folder: missing });
	});

	it('returns not-a-directory when the path points at a regular file', () => {
		const filePath = path.join(tmpDir, 'a-file.txt');
		fs.writeFileSync(filePath, 'hi');
		expect(checkSyncFolder(filePath)).toEqual({ ok: false, reason: 'not-a-directory', folder: filePath });
	});

	it('returns ok:true for a real directory', () => {
		expect(checkSyncFolder(tmpDir)).toEqual({ ok: true, folder: tmpDir });
	});
});

describe('resolveTargetPath', () => {
	it('resolves a normal slug to a path inside the folder, using the OS separator', () => {
		const result = resolveTargetPath(tmpDir, 'my-agent.md');
		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error('expected ok:true');
		expect(result.path).toBe(path.join(tmpDir, 'my-agent.md'));
		expect(result.path.startsWith(path.resolve(tmpDir) + path.sep)).toBe(true);
	});

	it('refuses a slug crafted to escape the folder via a traversal sequence', () => {
		expect(resolveTargetPath(tmpDir, '../escaped.md')).toEqual({ ok: false, reason: 'outside-folder' });
	});

	it('refuses a slug crafted to escape the folder via an embedded path separator', () => {
		expect(resolveTargetPath(tmpDir, '../../etc/passwd.md')).toEqual({ ok: false, reason: 'outside-folder' });
	});
});

describe('hashContent', () => {
	it('is deterministic for the same input', () => {
		expect(hashContent('abc')).toBe(hashContent('abc'));
	});

	it('produces a 64-char hex string', () => {
		expect(hashContent('abc')).toMatch(/^[0-9a-f]{64}$/);
	});

	it('produces a different hash for inputs differing by a single character', () => {
		expect(hashContent('abc')).not.toBe(hashContent('abd'));
	});
});

describe('writeTargetFileAtomically', () => {
	it('writes the exact content and returns a numeric mtimeMs matching fs.statSync', () => {
		const target = path.join(tmpDir, 'agent.md');
		const mtimeMs = writeTargetFileAtomically(target, 'hello');
		expect(fs.readFileSync(target, 'utf8')).toBe('hello');
		expect(typeof mtimeMs).toBe('number');
		expect(mtimeMs).toBe(fs.statSync(target).mtimeMs);
	});

	it('overwrites an existing file', () => {
		const target = path.join(tmpDir, 'agent.md');
		writeTargetFileAtomically(target, 'first');
		writeTargetFileAtomically(target, 'second');
		expect(fs.readFileSync(target, 'utf8')).toBe('second');
	});

	it('leaves exactly one entry in the directory after writing — no temp residue', () => {
		const target = path.join(tmpDir, 'agent.md');
		writeTargetFileAtomically(target, 'hello');
		expect(fs.readdirSync(tmpDir)).toEqual(['agent.md']);
	});

	it('throws when the target directory does not exist, and leaves no residue in the parent', () => {
		const target = path.join(tmpDir, 'no-such-subdir', 'agent.md');
		expect(() => writeTargetFileAtomically(target, 'hello')).toThrow();
		expect(fs.readdirSync(tmpDir)).toEqual([]);
	});

	/**
	 * R-1 closure (08-SECURITY.md Residual Observations, validate-phase audit
	 * 2026-07-28). The DECLARED threat vector for T-8-05 is EPERM/EBUSY on the
	 * `renameSync` — covered by the case above. But the plan's truth is broader:
	 * "em sucesso ou em falha, o diretório de destino nunca fica com um arquivo
	 * temporário órfão". A PARTIAL write of the tmp file (ENOSPC, EIO) is also a
	 * failure, and `writeFileSync` used to sit OUTSIDE the try — so the partial
	 * tmp file survived, contradicting the truth.
	 *
	 * The mock writes real bytes before throwing, reproducing a genuine partial
	 * write rather than a no-op failure — a mock that throws without creating
	 * the file would pass even against the broken version.
	 */
	it('cleans up the tmp file when the write itself fails partway through (R-1, ENOSPC/EIO)', () => {
		const target = path.join(tmpDir, 'agent.md');
		const realWriteFileSync = fs.writeFileSync;
		const writeSpy = jest
			.spyOn(fs, 'writeFileSync')
			.mockImplementation(((filePath: string, data: string, options?: unknown) => {
				// Simulate a disk that accepted part of the payload, then died.
				realWriteFileSync(filePath, String(data).slice(0, 3), options as never);
				throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
			}) as unknown as typeof fs.writeFileSync);

		try {
			expect(() => writeTargetFileAtomically(target, 'hello')).toThrow(/ENOSPC/);
		} finally {
			writeSpy.mockRestore();
		}

		// The partial tmp file must not survive the failure.
		expect(fs.readdirSync(tmpDir)).toEqual([]);
	});
});

/** The hash of the real content on disk is the only authority; the modification time proves nothing. */
describe('getUsableMark', () => {
	it('returns undefined when there is no entry for the note path', () => {
		expect(getUsableMark({}, 'Agentes de IA/Studio/agent.md', '/folder/agent.md')).toBeUndefined();
	});

	it('returns the mark when the stored targetPath matches the freshly-resolved target exactly', () => {
		const mark: ClaudeCodeSyncMark = {
			hash: 'abc123',
			mtimeMs: 111,
			targetPath: '/folder/agent.md',
			syncedAt: '2026-07-28 10:00',
		};
		const marks = { 'Agentes de IA/Studio/agent.md': mark };
		expect(getUsableMark(marks, 'Agentes de IA/Studio/agent.md', '/folder/agent.md')).toBe(mark);
	});

	it('returns undefined when the stored targetPath differs — the renamed-note scenario', () => {
		const mark: ClaudeCodeSyncMark = {
			hash: 'abc123',
			mtimeMs: 111,
			targetPath: '/folder/old-slug.md',
			syncedAt: '2026-07-28 10:00',
		};
		const marks = { 'Agentes de IA/Studio/agent.md': mark };
		expect(getUsableMark(marks, 'Agentes de IA/Studio/agent.md', '/folder/new-slug.md')).toBeUndefined();
	});

	it('does not mutate the marks map it receives', () => {
		const mark: ClaudeCodeSyncMark = {
			hash: 'abc123',
			mtimeMs: 111,
			targetPath: '/folder/agent.md',
			syncedAt: '2026-07-28 10:00',
		};
		const marks = { 'Agentes de IA/Studio/agent.md': mark };
		const snapshotBefore = JSON.stringify(marks);
		getUsableMark(marks, 'Agentes de IA/Studio/agent.md', '/folder/agent.md');
		getUsableMark(marks, 'Agentes de IA/Studio/agent.md', '/folder/different-target.md');
		getUsableMark(marks, 'Agentes de IA/Studio/nonexistent.md', '/folder/agent.md');
		expect(JSON.stringify(marks)).toBe(snapshotBefore);
	});
});

/**
 * Task 1 (08-04-PLAN.md) — the two-layer divergence decision (D-10): mtime is
 * a fast path that can skip the read entirely; hash of the real content on
 * disk is the sole authority whenever mtime disagrees or no mark exists.
 */
describe('hasDiverged', () => {
	it('returns true when there is no mark — D-13, no mark is treated as diverged without even looking at content', () => {
		expect(hasDiverged(undefined, 'anything at all')).toBe(true);
	});

	it('returns true for different content even when the modification time was kept (restore, copy, same clock tick)', () => {
		const mark: ClaudeCodeSyncMark = {
			hash: hashContent('the original content that was synced'),
			mtimeMs: 12345,
			targetPath: '/folder/agent.md',
			syncedAt: '2026-07-28 10:00',
		};
		expect(hasDiverged(mark, 'a totally different body')).toBe(true);
	});

	it('returns false when the content hash matches the mark — the copy/restore/OneDrive case', () => {
		const content = 'unchanged content since last sync';
		const mark: ClaudeCodeSyncMark = {
			hash: hashContent(content),
			mtimeMs: 12345,
			targetPath: '/folder/agent.md',
			syncedAt: '2026-07-28 10:00',
		};
		expect(hasDiverged(mark, content)).toBe(false);
	});

	it('returns true when the content hash differs', () => {
		const mark: ClaudeCodeSyncMark = {
			hash: hashContent('the original content'),
			mtimeMs: 12345,
			targetPath: '/folder/agent.md',
			syncedAt: '2026-07-28 10:00',
		};
		expect(hasDiverged(mark, 'genuinely edited content')).toBe(true);
	});

	it('a single-character difference in content already produces true', () => {
		const mark: ClaudeCodeSyncMark = {
			hash: hashContent('abc'),
			mtimeMs: 12345,
			targetPath: '/folder/agent.md',
			syncedAt: '2026-07-28 10:00',
		};
		expect(hasDiverged(mark, 'abd')).toBe(true);
	});
});
