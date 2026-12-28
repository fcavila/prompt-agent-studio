/** The only way the plugin changes a file outside the vault: a copy first, then a last look at the disk, then the write. */

import * as externalFiles from './claudeCodeSync';
import type { FileHistory, NewCopy } from './fileHistory';

/** Returns the new modification time, or `undefined` when the file is no longer what `change.before` says. */
export async function changeFile(history: FileHistory, change: NewCopy): Promise<{ mtimeMs: number } | undefined> {
	const { path, before, after, folder } = change;
	const id = await history.keep(change);
	try {
		// Nothing is awaited from this read to the write.
		if ((externalFiles.readTargetFile(path).content ?? null) !== before) {
			await history.drop(id);
			return undefined;
		}
		if (after === null) {
			externalFiles.removeTargetFile(path, folder);
			return { mtimeMs: 0 };
		}
		if (folder !== undefined) externalFiles.ensureItemFolder(folder, path);
		return { mtimeMs: externalFiles.writeTargetFileAtomically(path, after) };
	} catch (error) {
		await history.drop(id);
		throw error;
	}
}
