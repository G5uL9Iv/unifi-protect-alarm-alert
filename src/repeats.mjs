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
// This only works because ONE process handles every request (one container).
// Two copies would each keep their own memory and both would alert.

import { performance } from 'node:perf_hooks';
import { limits } from './settings.mjs';

const recent = new Map();      // key -> { burstUntil, coolUntil, presses }
const MAX_RECENT = 200;        // keep memory bounded if names are unbounded

export function shouldAlert(alarmName) {
  // A steady clock: the wall clock can jump backwards and stretch a cooldown.
  const now = performance.now() / 1000;
  const { burstS, cooldownS, slides, urgentN, global } = limits();
  const key = global ? '*' : alarmName.toLowerCase();
  const last = recent.get(key);
  const inBurst = Boolean(last) && now < last.burstUntil;
  const suppressed = inBurst || (Boolean(last) && now < last.coolUntil);

  if (suppressed) {
    last.presses += 1;
    if (slides) last.coolUntil = now + cooldownS;
    if (!(urgentN > 0 && last.presses >= urgentN)) {
      return { alert: false, reason: inBurst ? 'burst' : 'cooldown' };
    }
  }

  for (const [k, e] of recent) if (e.burstUntil <= now && e.coolUntil <= now) recent.delete(k);
  if (recent.size >= MAX_RECENT) recent.delete(recent.keys().next().value);
  const mine = { burstUntil: now + burstS, coolUntil: now + cooldownS, presses: 0 };
  recent.set(key, mine);

  // Undo, for when nothing could be sent: the next press must not be suppressed.
  // Only clears what THIS alert set, in case a newer alert has started since.
  const release = () => { if (recent.get(key) === mine) recent.delete(key); };
  return { alert: true, release };
}

// For tests only.
export function resetRepeatsForTest() { recent.clear(); }
