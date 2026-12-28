/**
 * Runs a user-written pattern in a separate thread. Some valid patterns take
 * minutes on a short text, and a regex cannot be interrupted: in the main
 * thread that would freeze Obsidian.
 */

const TIMEOUT_MS = 2000;

const WORKER_SOURCE =
	'onmessage = ({ data }) => postMessage(new RegExp(data.source, data.flags).test(data.text));';

/** Undefined when the pattern took too long or the thread could not run. */
export function testRegex(
	source: string,
	flags: string,
	text: string,
	timeoutMs = TIMEOUT_MS
): Promise<boolean | undefined> {
	return new Promise((resolve) => {
		let worker: Worker | undefined;
		let url = '';
		const finish = (result: boolean | undefined): void => {
			window.clearTimeout(timer);
			worker?.terminate();
			if (url) URL.revokeObjectURL(url);
			resolve(result);
		};
		const timer = window.setTimeout(() => finish(undefined), timeoutMs);
		try {
			url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
			worker = new Worker(url);
			worker.onmessage = ({ data }: MessageEvent<unknown>) => finish(data === true);
			worker.onerror = () => finish(undefined);
			worker.postMessage({ source, flags, text });
		} catch {
			finish(undefined);
		}
	});
}
