/* Reading a drawing through Firebase AI Logic in hybrid mode.

   PREFER_ON_DEVICE: Gemini Nano inside Chrome reads the photo when it is there and downloaded, so the
   drawing never leaves the computer and the read costs nothing. When the device has no model, the same
   call goes to Gemini in the cloud through Firebase. The response says which happened
   (`inferenceSource`), and the page shows it.

   ONLY_IN_CLOUD: used only when the person asks for it, after the on-device model has said the drawing
   is beyond it (branches, parts it does not know, or low confidence), or after it has failed. */
import { getGenerativeModel, InferenceMode, InferenceSource, Schema, type GenerativeModel } from 'firebase/ai';
import { ai } from '../firebase';
import type { Circuit } from '../engine/types';
import { READ_PROMPT, READ_JSON_SCHEMA, parseReading, fromModel } from './reading';
import { READ_CREATE_OPTIONS } from './device';

/** Where an answer came from. */
export type Where = 'on_device' | 'in_cloud';

/** Falls back here when the device cannot read. Runs without billing on the Gemini Developer API. */
export const CLOUD_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
/** Used when the person sends a hard drawing to the cloud on purpose. The same small model as the fallback,
    but the picture goes at full size, which is what the on-device model cannot see. Checked 16 Nov: on this
    project without billing, gemini-3.8-flash and gemini-3.6-flash never answer (503 "deadline expired" after
    three minutes) and gemini-3.5-flash takes about 15 s even for one word, so the lite model is the one. */
export const CLOUD_READ_MODEL = 'gemini-3.5-flash-lite';
/** A read that takes longer than this has failed; the SDK default is three minutes. */
const REQUEST_OPTIONS = { timeout: 45_000 };

export interface ReadResult {
  circuit: Circuit;
  unsure: boolean;
  branches: boolean;
  source: Where;
  /** Which model answered: the cloud model's name, or "Gemini Nano" for the device. */
  model: string;
  ms: number;
  raw: string;
}

/** The same schema for the cloud, in the SDK's own Schema form. */
const cloudSchema = Schema.object({
  properties: {
    supply_volts: Schema.number(),
    parts: Schema.array({
      items: Schema.object({
        properties: {
          kind: Schema.enumString({ enum: ['resistor', 'led', 'button'] }),
          value: Schema.string(),
          colour: Schema.string(),
          forward: Schema.boolean(),
        },
        optionalProperties: ['value', 'colour', 'forward'],
      }),
    }),
    other_branches: Schema.boolean(),
    confidence: Schema.enumString({ enum: ['high', 'low'] }),
  },
});

let hybrid: GenerativeModel | null = null;
let cloudOnly: GenerativeModel | null = null;

/** Built lazily, on the person's first action: the SDK asks for that. */
function hybridModel(): GenerativeModel {
  hybrid ??= getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: {
      model: CLOUD_FALLBACK_MODEL,
      generationConfig: { responseMimeType: 'application/json', responseSchema: cloudSchema, temperature: 0.1 },
    },
    onDeviceParams: {
      createOptions: READ_CREATE_OPTIONS,
      promptOptions: { responseConstraint: READ_JSON_SCHEMA },
    },
  }, REQUEST_OPTIONS);
  return hybrid;
}

function cloudModel(): GenerativeModel {
  cloudOnly ??= getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: CLOUD_READ_MODEL,
      generationConfig: { responseMimeType: 'application/json', responseSchema: cloudSchema, temperature: 0.1 },
    },
  }, REQUEST_OPTIONS);
  return cloudOnly;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Reads one drawing. `where` is 'auto' for the hybrid call (device first, cloud if the device cannot)
 * or 'cloud' to send it to the bigger cloud model on purpose.
 */
export async function readDrawing(image: Blob, where: 'auto' | 'cloud' = 'auto'): Promise<ReadResult> {
  if (image.type !== 'image/jpeg' && image.type !== 'image/png') throw new Error('The picture must be a JPEG or a PNG');
  const model = where === 'cloud' ? cloudModel() : hybridModel();
  const data = await blobToBase64(image);
  const t0 = performance.now();
  const result = await model.generateContent([READ_PROMPT, { type: 'inlineData', inlineData: { data, mimeType: image.type } }]);
  const ms = performance.now() - t0;
  const raw = result.response.text();
  const source: Where = result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  if (import.meta.env.DEV) console.debug('[reader]', source, where, Math.round(ms) + ' ms', raw);
  const reading = fromModel(parseReading(raw));
  return { ...reading, source, model: source === 'on_device' ? 'Gemini Nano' : where === 'cloud' ? CLOUD_READ_MODEL : CLOUD_FALLBACK_MODEL, ms, raw };
}

/** Asks Chrome to download the on-device model (about 4 GB, once). Progress is 0 to 1. */
export async function prepareDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  await hybridModel().initializeDeviceModel(onProgress);
}
