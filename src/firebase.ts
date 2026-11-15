/* Firebase: the app, App Check, and the AI Logic service the reader and explainer use.

   App Check proves to Firebase that a request comes from this app. In production that proof comes from
   reCAPTCHA Enterprise; on localhost it comes from a debug token the browser prints to the console,
   which is registered once in the Firebase console. The hackathon accepts debug tokens. */
import { initializeApp } from 'firebase/app';
import { CustomProvider, ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check';
import { GoogleAIBackend, getAI } from 'firebase/ai';
import { firebaseConfig } from './firebase-config';

declare global {
  interface Window { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }
}

export type AppCheckMode = 'recaptcha' | 'debug' | 'none';

export const app = initializeApp(firebaseConfig);

const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
const fixedDebugToken = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || location.hostname.endsWith('.localhost');

function chooseAppCheck(): AppCheckMode {
  if (fixedDebugToken) { window.FIREBASE_APPCHECK_DEBUG_TOKEN = fixedDebugToken; return 'debug'; }
  if (isLocal || import.meta.env.DEV) { window.FIREBASE_APPCHECK_DEBUG_TOKEN = true; return 'debug'; }
  return siteKey ? 'recaptcha' : 'none';
}

export const appCheckMode: AppCheckMode = chooseAppCheck();

const provider = appCheckMode === 'recaptcha' && siteKey
  ? new ReCaptchaEnterpriseProvider(siteKey)
  : new CustomProvider({ getToken: async () => { throw new Error('No App Check provider is configured for this origin'); } });

initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });

/** Gemini Developer API through Firebase: free of charge within its limits, no billing account. */
export const ai = getAI(app, { backend: new GoogleAIBackend() });
