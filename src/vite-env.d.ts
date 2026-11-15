/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** reCAPTCHA Enterprise site key for App Check on the deployed origin. Public. */
  readonly VITE_RECAPTCHA_ENTERPRISE_SITE_KEY?: string;
  /** A registered App Check debug token, for demos on an origin without reCAPTCHA. */
  readonly VITE_APPCHECK_DEBUG_TOKEN?: string;
  /** Chrome origin trial token for the Prompt API, if the deployed origin needs one. */
  readonly VITE_ORIGIN_TRIAL_TOKEN?: string;
}
