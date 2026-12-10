import { Injectable } from '@nestjs/common';
import { NightEvent } from '../../common/types/event.types';
import { NightState, Outcome, PendingEvent } from './state.service';

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stable(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

@Injectable()
export class EventOrderingService {
  async submit(state: NightState, event: NightEvent, process: (event: NightEvent) => Promise<Outcome>): Promise<Outcome> {
    const fingerprint = stable(event);
    const done = state.completed.get(event.seq);
    if (done) return done.fingerprint === fingerprint ? done.outcome : { status: 409, body: { error: 'PAYLOAD_MISMATCH' } };
    const existing = state.pending.get(event.seq);
    if (existing) return existing.fingerprint === fingerprint ? existing.promise : { status: 409, body: { error: 'PAYLOAD_MISMATCH' } };
    const running = state.inFlight.get(event.seq);
    if (running) return running.fingerprint === fingerprint ? running.promise : { status: 409, body: { error: 'PAYLOAD_MISMATCH' } };
    if (event.seq < state.nextSeq) return { status: 409, body: { error: 'STALE_SEQ' } };

    let resolve!: (outcome: Outcome) => void;
    const promise = new Promise<Outcome>(r => { resolve = r; });
    const pending: PendingEvent = { event, fingerprint, resolve, promise };
    state.pending.set(event.seq, pending);
    state.wakeGap?.();
    if (!state.pumping) void this.pump(state, process);
    return promise;
  }

  private async pump(state: NightState, process: (event: NightEvent) => Promise<Outcome>): Promise<void> {
    state.pumping = true;
    try {
      while (state.pending.size > 0) {
        let next = state.pending.get(state.nextSeq);
        if (!next) {
          const lowest = Math.min(...state.pending.keys());
          if (lowest < state.nextSeq) {
            const stale = state.pending.get(lowest)!;
            state.pending.delete(lowest);
            stale.resolve({ status: 409, body: { error: 'STALE_SEQ' } });
            continue;
          }
          if (state.gapSince === null) state.gapSince = Date.now();
          const remaining = Math.max(0, state.gapTimeoutMs - (Date.now() - state.gapSince));
          await new Promise<void>(resolve => {
            const timer = setTimeout(() => { state.wakeGap = undefined; resolve(); }, remaining);
            state.wakeGap = () => { clearTimeout(timer); state.wakeGap = undefined; resolve(); };
          });
          next = state.pending.get(state.nextSeq);
          if (!next && state.pending.size > 0) {
            state.nextSeq = Math.min(...state.pending.keys());
            state.gapSince = null;
            continue;
          }
          if (!next) continue;
        }

        state.gapSince = null;
        state.pending.delete(state.nextSeq);
        state.inFlight.set(next.event.seq, next);
        let outcome: Outcome;
        try { outcome = await process(next.event); }
        catch { outcome = { status: 500, body: { error: 'INTERNAL_ERROR' } }; }
        state.inFlight.delete(next.event.seq);
        if (outcome.status !== 400) {
          state.completed.set(next.event.seq, { fingerprint: next.fingerprint, outcome });
          state.nextSeq = next.event.seq + 1;
        }
        next.resolve(outcome);
      }
    } finally {
      state.pumping = false;
      if (state.pending.size > 0) void this.pump(state, process);
    }
  }
}
