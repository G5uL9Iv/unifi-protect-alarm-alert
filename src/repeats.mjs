// Repeats: decides whether an alarm is new or a repeat of one that just alerted.
//
//   1) BURST_WINDOW_SECONDS (default 5): one event often makes UniFi send the same
//      alarm several times. Everything inside this window is ONE alert.
//   2) REALERT_COOLDOWN_SECONDS (default 120): after an alert, how long before the
//      same alarm alerts again. Measured from the first alert, so a real re-press
//      always gets through on schedule. 0 turns the cooldown off.
//
//   COOLDOWN_SCOPE=alarm (default): each alarm name has its own burst window and
//      cooldown, so a doorbell can never silence a smoke alarm.
//   COOLDOWN_SCOPE=global: one burst window and cooldown shared by all alarms.
//   COOLDOWN_SLIDES=true: every suppressed press restarts the cooldown.
//   URGENT_REPRESS_COUNT=N: N presses while suppressed force a new alert.
//
// A press that arrives while an earlier alert for the same alarm is STILL BEING SENT
// waits for that alert's outcome before it is answered. If the earlier one reached
// somebody, the press is a repeat. If it reached nobody, the press takes over and
// sends, so a failure can never swallow the presses made while it was failing.
//
// This only works because ONE process handles every request (one container).
// Two copies would each keep their own memory and both would alert.

import { performance } from 'node:perf_hooks';
import { limits } from './settings.mjs';

const recent = new Map();      // key -> { burstUntil, coolUntil, presses, outcome }
const MAX_RECENT = 200;        // keep memory bounded if names are unbounded

// One look at the clock and the memory. Returns one of:
//   { alert: true, finish }             send now, then call finish(reached) ONCE
//   { alert: false, reason, outcome }   a repeat; `outcome` is a promise while the
//                                       alert it repeats is still being sent
// `counted` is false when the same press looks again after waiting, so that one
// press never counts twice towards URGENT_REPRESS_COUNT.
function decide(alarmName, counted) {
  // A steady clock: the wall clock can jump backwards and stretch a cooldown.
  const now = performance.now() / 1000;
  const { burstS, cooldownS, slides, urgentN, global } = limits();
  const key = global ? '*' : alarmName.toLowerCase();
  const last = recent.get(key);
  const inBurst = Boolean(last) && now < last.burstUntil;
  const suppressed = inBurst || (Boolean(last) && now < last.coolUntil);

  if (suppressed) {
    if (counted) last.presses += 1;
    if (slides) last.coolUntil = now + cooldownS;
    if (!(counted && urgentN > 0 && last.presses >= urgentN)) {
      return { alert: false, reason: inBurst ? 'burst' : 'cooldown', outcome: last.outcome };
    }
  }

  for (const [k, e] of recent) if (e.burstUntil <= now && e.coolUntil <= now) recent.delete(k);
  if (recent.size >= MAX_RECENT) recent.delete(recent.keys().next().value);
  let settle;
  const mine = { burstUntil: now + burstS, coolUntil: now + cooldownS, presses: 0 };
  mine.outcome = new Promise((resolve) => { settle = resolve; });
  recent.set(key, mine);

  // Reached nobody: forget this alert first, so the next press (or one that is
  // waiting) is not suppressed. Only forgets what THIS alert set, in case a newer
  // alert has started since.
  const finish = (reached) => {
    mine.outcome = null;
    if (!reached && recent.get(key) === mine) recent.delete(key);
    settle(Boolean(reached));
  };
  return { alert: true, finish };
}

// Resolves to { alert: true, finish } or { alert: false, reason }. Whoever gets
// `finish` MUST call it exactly once, with true if at least one text or call was
// accepted and false otherwise: presses that arrived meanwhile are waiting on it.
export async function shouldAlert(alarmName) {
  for (let counted = true; ; counted = false) {
    const { outcome, ...decision } = decide(alarmName, counted);
    if (decision.alert || !outcome) return decision;
    if (await outcome) return decision;
    // The alert this press was waiting for reached nobody. Look again: the first
    // waiting press now sends, and any others wait for that one.
  }
}

// For tests only.
export function resetRepeatsForTest() { recent.clear(); }
