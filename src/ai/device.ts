/* The on-device model as Chrome exposes it: the Prompt API (LanguageModel). The app only asks it
   whether it is there and whether it is downloaded; every prompt goes through Firebase AI Logic. */
import type { LanguageModelCreateOptions } from 'firebase/ai';

export type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
export type DeviceStatus = Availability | 'no-api';

interface LanguageModelStatic {
  availability(opts?: LanguageModelCreateOptions): Promise<Availability>;
  create(opts?: LanguageModelCreateOptions): Promise<unknown>;
}
declare global {
  interface Window { LanguageModel?: LanguageModelStatic }
}

/** Reading a drawing: text in, an image in, English JSON out. */
export const READ_CREATE_OPTIONS: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

/** Explaining: text in, text out in the chosen language. */
export const explainCreateOptions = (lang: string): LanguageModelCreateOptions => ({
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: [lang] }],
});

export const hasPromptApi = (): boolean => typeof window !== 'undefined' && typeof window.LanguageModel !== 'undefined';

export const inFrame = (): boolean => { try { return window.top !== window.self; } catch { return true; } };

export async function deviceStatus(opts: LanguageModelCreateOptions = READ_CREATE_OPTIONS): Promise<DeviceStatus> {
  if (!hasPromptApi()) return 'no-api';
  try { return await window.LanguageModel!.availability(opts); } catch { return 'unavailable'; }
}

let warmSession: unknown = null;

/**
 * Loads the on-device model into memory before the first photo arrives. Chrome unloads Gemini Nano
 * when nothing holds a session, and loading it again costs ten seconds or more on the next read, so
 * this holds one session for the life of the page. Only runs when the model is already downloaded.
 */
export async function warmDevice(): Promise<boolean> {
  if (warmSession) return true;
  if ((await deviceStatus()) !== 'available') return false;
  const session = await window.LanguageModel!.create(READ_CREATE_OPTIONS);
  warmSession = session;
  // The first inference after the model loads pays a set-up cost of several seconds (measured 9 s on
  // 21 Nov against 3.9 s after). A two-word prompt now pays it while the person is still looking at
  // the empty paper, so the first real read is as quick as the rest.
  try { await (session as { prompt(text: string): Promise<string> }).prompt('Reply with ok.'); } catch { /* the read still works without priming */ }
  return true;
}
