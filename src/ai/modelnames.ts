/* The Gemini models that answer in the cloud, by job. Their names come from Firebase Remote Config
   (remoteconfig.ts), so a model that is retired or renamed can be swapped from the Firebase console
   without a new deploy. These are the in-app defaults, used before the first fetch, with no
   connection, and whenever Remote Config cannot be reached. Plain data and one check, so it can be
   tested without Firebase. */

export type ModelJob = 'read' | 'fallback';

export const DEFAULT_MODELS: Record<ModelJob, string> = {
  /** The whole-circuit read: a photo of paper, the finished sketch, anything beyond one loop. */
  read: 'gemini-3.8-flash',
  /** The cloud side of the hybrid calls, when the device has no model: small and quick. */
  fallback: 'gemini-3.5-flash-lite',
};

/** The Remote Config parameter that holds each name. */
export const RC_KEYS: Record<ModelJob, string> = {
  read: 'read_model_name',
  fallback: 'fallback_model_name',
};

/** Only a plausible Gemini model name is taken from Remote Config: a typo or an empty value in the
    console must never take the cloud down, so anything else keeps the default. */
export function pickModel(value: string | null | undefined, fallback: string): string {
  const v = (value ?? '').trim();
  return /^gemini-[a-z0-9][a-z0-9.-]{0,60}$/.test(v) ? v : fallback;
}
