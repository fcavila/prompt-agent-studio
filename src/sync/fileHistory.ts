/**
 * Copies of the files outside the vault, taken before each write, so a sync
 * can be undone. Kept in IndexedDB: on this device only, never in the vault's
 * folder or in `data.json`.
 */

import type { App } from 'obsidian';
import { hashContent } from './claudeCodeSync';

export const COPIES_PER_FILE = 10;

export interface FileCopy {
	id: number;
	/** Milliseconds since 1970. */
	at: number;
	path: string;
	/** Name of the note that was written. */
	note: string;
	/** Content before the change. `null`: there was no file. */
	before: string | null;
	/** Hash of what was left there. `null`: the file was deleted. */
	afterHash: string | null;
	/** Folder of the target, needed to create or remove the folder of a skill. */
	folder?: string;
	/** Sync mark before and after, so undoing a change the user never edited does not look like an outside edit. */
	mark?: { previous: string; written: string };
}

export interface CopyStore {
	add(copy: Omit<FileCopy, 'id'>): Promise<number>;
	all(): Promise<FileCopy[]>;
	remove(ids: number[]): Promise<void>;
}

export type NewCopy = Omit<FileCopy, 'id' | 'at' | 'afterHash'> & { after: string | null };

export class FileHistory {
	constructor(private store: CopyStore) {}

	/** Resolves once the copy is safely stored; only then may the file change. */
	async keep({ after, ...copy }: NewCopy): Promise<number> {
		const afterHash = after === null ? null : hashContent(after);
		const id = await this.store.add({ ...copy, afterHash, at: Date.now() });
		const same = (await this.list()).filter((other) => other.path === copy.path);
		await this.store.remove(same.slice(COPIES_PER_FILE).map((other) => other.id));
		return id;
	}

	/** For a change that did not happen after all. */
	drop(id: number): Promise<void> {
		return this.store.remove([id]);
	}

	/** Newest first. */
	async list(): Promise<FileCopy[]> {
		return (await this.store.all()).sort((a, b) => b.id - a.id);
	}

	async clear(): Promise<void> {
		await this.store.remove((await this.store.all()).map((copy) => copy.id));
	}
}

const TABLE = 'copies';
const VAULT_ID_KEY = 'prompt-agent-studio-history';

/** One database per vault: all vaults share the same IndexedDB. */
export function openCopyStore(app: App): CopyStore {
	let opening: Promise<IDBDatabase> | undefined;

	const open = () => {
		opening ??= new Promise<IDBDatabase>((resolve, reject) => {
			let vaultId = app.loadLocalStorage(VAULT_ID_KEY) as string | null;
			if (!vaultId) {
				vaultId = window.crypto.randomUUID();
				app.saveLocalStorage(VAULT_ID_KEY, vaultId);
			}
			const request = window.indexedDB.open(`prompt-agent-studio-${vaultId}`, 1);
			request.onupgradeneeded = () => {
				request.result.createObjectStore(TABLE, { keyPath: 'id', autoIncrement: true });
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
		}).catch((error) => {
			opening = undefined;
			throw error;
		});
		return opening;
	};

	/** Resolves when the data is stored, not just when the request was accepted. */
	const run = async <T>(mode: IDBTransactionMode, action: (table: IDBObjectStore) => IDBRequest<T> | undefined) => {
		const transaction = (await open()).transaction(TABLE, mode);
		return new Promise<T | undefined>((resolve, reject) => {
			const request = action(transaction.objectStore(TABLE));
			transaction.oncomplete = () => resolve(request?.result);
			transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB'));
		});
	};

	return {
		add: async (copy) => Number(await run('readwrite', (table) => table.add(copy))),
		all: async () => ((await run('readonly', (table) => table.getAll())) ?? []) as FileCopy[],
		remove: async (ids) => {
			if (ids.length === 0) return;
			await run('readwrite', (table) => {
				for (const id of ids) table.delete(id);
				return undefined;
			});
		},
	};
}
