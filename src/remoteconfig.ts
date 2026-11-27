/* Firebase Remote Config: where the cloud model names live, so they can change without a deploy
   (Firebase's guidance for AI Logic: "Change model names remotely"). The fetch starts as the page
   loads and is never waited for: the models are built on the person's first action, which comes
   later, and until a fetch succeeds the names are the in-app defaults. Values are fetched at most
   once an hour (once a minute on localhost). Offline, or where the browser cannot store them, the
   defaults stand. */
import { fetchAndActivate, getRemoteConfig, getValue, isSupported, type RemoteConfig } from 'firebase/remote-config';
import { app } from './firebase';
import { DEFAULT_MODELS, RC_KEYS, pickModel, type ModelJob } from './ai/modelnames';

let rc: RemoteConfig | null = null;

/** Settles once the first fetch has worked or failed; reads never wait for it. */
export const configReady: Promise<void> = (async () => {
  try {
    if (!(await isSupported())) return;
    rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
    rc.settings.fetchTimeoutMillis = 8_000;
    rc.defaultConfig = { [RC_KEYS.read]: DEFAULT_MODELS.read, [RC_KEYS.fallback]: DEFAULT_MODELS.fallback };
    await fetchAndActivate(rc);
  } catch (e) {
    console.warn('[remote config] using the built-in model names:', e);
  }
})();

/** The model name for a job: from Remote Config when it holds a valid one, else the default. */
export function modelName(job: ModelJob): string {
  return pickModel(rc ? getValue(rc, RC_KEYS[job]).asString() : null, DEFAULT_MODELS[job]);
}
