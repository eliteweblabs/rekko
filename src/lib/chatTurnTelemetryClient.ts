/** Browser-only beacons for chat turn recovery (see chatTurnEvents.ts on the server). */

import type { ChatTurnClientEvent } from './chatTurnRecovery';
import { composeTrace } from './chatComposeTrace';

/** Skip beacons while the session cookie is rejected — each one is another console 401. */
let telemetryBlockedUntil = 0;

export function postChatTurnTelemetry(
  threadId: string,
  event: ChatTurnClientEvent,
  detail?: Record<string, unknown>,
): void {
  composeTrace(`react.turn.${event}`, { threadId, ...detail }, 'warn', { snap: true });
  if (typeof fetch === 'undefined') return;
  if (Date.now() < telemetryBlockedUntil) return;
  void fetch(`/api/chats/${encodeURIComponent(threadId)}/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, detail: detail ?? undefined }),
    __reaveQuiet401: true,
  } as RequestInit)
    .then((res) => {
      if (res.status === 401) {
        telemetryBlockedUntil = Date.now() + 20_000;
        if (event !== 'recovery_auth_fail') {
          composeTrace('react.turn.recovery_auth_fail', { threadId, phase: event }, 'error', {
            snap: true,
          });
        }
      } else if (res.ok) {
        telemetryBlockedUntil = 0;
      }
    })
    .catch(() => {
      /* offline — local ring buffer still has composeTrace */
    });
}
