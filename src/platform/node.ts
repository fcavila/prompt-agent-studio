/**
 * The few parts of Node this plugin uses, on the desktop only: files of the AI
 * tools outside the vault (`sync/claudeCodeSync.ts`), fingerprints, and reading
 * the keys version 1.0 saved (`settings/secretStore.ts`).
 *
 * The types are written here, and not taken from `@types/node`, so that the list
 * shows all the plugin can ask of the system, and the code is fully typed for
 * whoever checks it without that package. Each module loads when first used.
 */

export interface FileStat {
	mtimeMs: number;
	size: number;
	isFile: () => boolean;
	isDirectory: () => boolean;
}

export interface FileSystem {
	existsSync: (path: string) => boolean;
	statSync(path: string): FileStat;
	statSync(path: string, options: { throwIfNoEntry: false }): FileStat | undefined;
	lstatSync: (path: string) => FileStat;
	realpathSync: (path: string) => string;
	readFileSync: (path: string, encoding: 'utf8') => string;
	writeFileSync: (path: string, content: string, encoding: 'utf8') => void;
	renameSync: (from: string, to: string) => void;
	rmSync: (path: string, options?: { force: boolean }) => void;
	rmdirSync: (path: string) => void;
	mkdirSync: (path: string) => void;
	readdirSync(path: string): string[];
	readdirSync(path: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}

export interface Paths {
	sep: string;
	basename: (path: string) => string;
	dirname: (path: string) => string;
	isAbsolute: (path: string) => boolean;
	join: (...parts: string[]) => string;
	relative: (from: string, to: string) => string;
	resolve: (...parts: string[]) => string;
}

export interface System {
	homedir: () => string;
	hostname: () => string;
	platform: () => string;
	userInfo: () => { username: string };
}

export interface Hash {
	update: (text: string, encoding: 'utf8') => Hash;
	digest: (encoding: 'hex') => string;
}

export interface Decipher {
	setAuthTag: (tag: Uint8Array) => void;
	update: (data: string, from: 'hex', to: 'utf8') => string;
	final: (to: 'utf8') => string;
}

export interface Crypto {
	createHash: (algorithm: 'sha256') => Hash;
	scryptSync: (password: string, salt: string, length: number) => Uint8Array;
	createDecipheriv: (algorithm: 'aes-256-gcm', key: Uint8Array, iv: Uint8Array) => Decipher;
}

declare function require(id: 'fs'): FileSystem;
declare function require(id: 'path'): Paths;
declare function require(id: 'os'): System;
declare function require(id: 'crypto'): Crypto;

// Loaded when first used, never when the plugin starts.
export const nodeFs = () => require('fs');
export const nodePath = () => require('path');
export const nodeOs = () => require('os');
export const nodeCrypto = () => require('crypto');
