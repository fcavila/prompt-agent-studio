import { Worker as NodeWorker } from 'worker_threads';

/** The browser's Worker and blob addresses on top of a real Node thread, so a stuck pattern is really stuck and really stopped. */
export function useWorker(): void {
	class BlobStub {
		constructor(readonly parts: string[]) {}
	}
	class WorkerStub {
		onmessage?: (event: { data: unknown }) => void;
		private thread: NodeWorker;

		constructor(source: string) {
			const bridge = `const { parentPort } = require('worker_threads');
				let onmessage; const postMessage = (data) => parentPort.postMessage(data);
				parentPort.on('message', (data) => onmessage({ data }));`;
			this.thread = new NodeWorker(bridge + source, { eval: true });
			this.thread.on('message', (data) => this.onmessage?.({ data }));
		}

		postMessage(data: unknown): void {
			this.thread.postMessage(data);
		}

		terminate(): void {
			void this.thread.terminate();
		}
	}
	Object.assign(globalThis, { Blob: BlobStub, Worker: WorkerStub });
	URL.createObjectURL = (blob) => (blob as unknown as BlobStub).parts.join('');
	URL.revokeObjectURL = () => undefined;
}
