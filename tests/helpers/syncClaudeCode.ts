import { syncNoteToTarget } from '../../src/targets/syncTarget';
import type { SyncTargetDeps, SyncTargetResult } from '../../src/targets/syncTarget';

type Confirmations = 'confirmOverwrite' | 'confirmRemoveOld' | 'confirmSecret';

/** The shared engine as the Claude Code tests, older than the other targets, call it. */
export function syncClaudeCodeAgent({
	openConfirmModal,
	...deps
}: Omit<SyncTargetDeps, 'targetId' | Confirmations> &
	Partial<Pick<SyncTargetDeps, Confirmations>> & {
		openConfirmModal: SyncTargetDeps['confirmOverwrite'];
	}): Promise<SyncTargetResult> {
	return syncNoteToTarget({
		confirmRemoveOld: () => Promise.resolve(false),
		confirmSecret: () => Promise.resolve(false),
		...deps,
		targetId: 'claude-code',
		confirmOverwrite: openConfirmModal,
	});
}
