// Per-device singing settings shared by Sing Along and Pitch Practice (localStorage).
const KEY = 'solomon.sing.device';

export interface DeviceSettings {
  /** mic + output latency compensation */
  latencyMs: number;
  strictOctave: boolean;
}

const DEFAULTS: DeviceSettings = { latencyMs: 120, strictOctave: false };

export function loadDevice(): DeviceSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

export function saveDevice(d: DeviceSettings) {
  localStorage.setItem(KEY, JSON.stringify(d));
}
