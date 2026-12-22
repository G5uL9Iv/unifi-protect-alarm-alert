// Messages: what people read and hear.

import { env, whole, callMode } from './settings.mjs';

const DEFAULT_ALERT_MESSAGE = 'EMERGENCY: a monitored alarm was triggered. Please respond now.';
const DEFAULT_CALL_MESSAGE = 'Emergency alert. A monitored alarm was triggered. Please respond now.';

// Make caller-supplied text safe for one log line or a message: no control
// characters (which could forge extra log lines) and a sane length.
export function cleanText(v, max = 64) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, max);
}

// ALERT_MESSAGE and CALL_MESSAGE may contain {alarm}, replaced by the alarm name.
function fillMessage(template, alarmName) {
  return template.replaceAll('{alarm}', () => cleanText(alarmName) || 'unnamed alarm');
}

// The text message for this alarm.
export function buildSmsText(alarmName) {
  return fillMessage(env('ALERT_MESSAGE') || DEFAULT_ALERT_MESSAGE, alarmName);
}

// Everything placed in a call script must go through this, because the script is XML.
function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// For pager mode: 20 seconds of silence, then the call ends.
const DEAD_AIR_TWIML =
  '<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="20"/></Response>';

// Build the TwiML (Twilio's call script) that an ANSWERED call plays.
//   CALL_MODE=say (default): speak CALL_MESSAGE in CALL_VOICE, CALL_LOOP times.
//   CALL_MODE=pager: silence. The ringing itself is the alert.
//   CALL_MODE=bridge: speak CALL_MESSAGE, then join everyone who answers into one
//     conference call. Billed per person per minute, so set CALL_TIME_LIMIT_SECONDS.
export function buildCallTwiml(roomName, alarmName = '') {
  const mode = callMode();
  if (mode === 'pager') return DEAD_AIR_TWIML;

  const message = fillMessage(env('CALL_MESSAGE') || DEFAULT_CALL_MESSAGE, alarmName);
  const voice = env('CALL_VOICE') || 'Polly.Joanna-Neural';

  if (mode === 'bridge') {
    // Everyone who answers this alert joins the same room; each alert has its own.
    //   startConferenceOnEnter=true  the first person does not wait on hold
    //   endConferenceOnExit=false    one person hanging up does not end the call
    //   beep=onEnter                 a beep when someone joins
    const room = xmlEscape(roomName || 'alarm');
    return (
      '<?xml version="1.0" encoding="UTF-8"?><Response>' +
      '<Pause length="1"/>' +
      `<Say voice="${xmlEscape(voice)}">${xmlEscape(message)} Connecting you now.</Say>` +
      '<Dial><Conference startConferenceOnEnter="true" endConferenceOnExit="false" ' +
      `beep="onEnter">${room}</Conference></Dial>` +
      '</Response>'
    );
  }

  // mode === 'say'. In TwiML, loop="0" means "repeat until someone hangs up" and
  // 1000 is the most Twilio does, so 0 and a typo fall back to 3.
  const loop = whole('CALL_LOOP', 3, 1000) || 3;
  return (
    '<?xml version="1.0" encoding="UTF-8"?><Response>' +
    '<Pause length="1"/>' +
    `<Say voice="${xmlEscape(voice)}" loop="${loop}">${xmlEscape(message)}</Say>` +
    '</Response>'
  );
}
