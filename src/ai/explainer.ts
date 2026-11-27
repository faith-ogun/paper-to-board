/* Explaining the circuit in the person's language, through the same hybrid call. The on-device model
   writes it when it can write that language; otherwise the SDK sends the same request to the cloud. */
import { getGenerativeModel, InferenceMode, InferenceSource, type GenerativeModel } from 'firebase/ai';
import { ai } from '../firebase';
import { explainCreateOptions } from './device';
import { type Where } from './reader';
import { modelName } from '../remoteconfig';

export const LANG_NAME: Record<string, string> = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese',
  ja: 'Japanese', ko: 'Korean', zh: 'Chinese', ru: 'Russian', ga: 'Irish',
};

const models = new Map<string, GenerativeModel>();
/** The cloud model the explainers were built with, from Remote Config. */
let cloudName = '';

function modelFor(lang: string): GenerativeModel {
  let m = models.get(lang);
  if (!m) {
    cloudName ||= modelName('fallback');
    m = getGenerativeModel(ai, {
      mode: InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: { model: cloudName },
      onDeviceParams: { createOptions: explainCreateOptions(lang) },
    });
    models.set(lang, m);
  }
  return m;
}

export async function explain(prompt: string, lang: string, onChunk: (text: string) => void): Promise<{ source: Where; model: string }> {
  const result = await modelFor(lang).generateContentStream(prompt);
  for await (const chunk of result.stream) {
    const t = chunk.text();
    if (t) onChunk(t);
  }
  const final = await result.response;
  const source: Where = final.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  return { source, model: source === 'on_device' ? 'Gemini Nano' : cloudName };
}
