/* Reading the steps aloud with the browser's own voices. */

export const canSpeak = (): boolean => 'speechSynthesis' in window;

export function say(t: string): void {
  if (!canSpeak()) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t);
  u.lang = 'en-GB';
  u.rate = 0.95;
  speechSynthesis.speak(u);
}

export function stopSpeaking(): void {
  if (canSpeak()) speechSynthesis.cancel();
}
