/* Model errors as a person can read them, with the one line Faith needs when it is a setup problem
   rather than the model. Shared by the main page and the Technology page. */

export const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function friendly(e: unknown): string {
  const m = msgOf(e);
  if (/app ?check|\b40[13]\b|PERMISSION_DENIED|unauthenticated/i.test(m)) return m + ' App Check refused this browser. On localhost, register the debug token printed in the console under App Check in the Firebase console.';
  if (/not been used|SERVICE_DISABLED|API_NOT_ENABLED|not enabled|does not have required permission|serviceusage/i.test(m)) return m + ' Finish the Firebase AI Logic setup in the Firebase console: the AI Logic service agent needs its role on the project.';
  if (/quota|\b429\b|RESOURCE_EXHAUSTED/i.test(m)) return m + ' The free quota is used up for the moment; try again in a minute.';
  if (/deadline|timed? ?out|timeout/i.test(m)) return m + ' The cloud did not answer in time; try again.';
  return m;
}
