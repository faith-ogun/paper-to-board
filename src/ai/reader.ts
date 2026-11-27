/* Reading a drawing through Firebase AI Logic.

   PREFER_ON_DEVICE (the live read of a sketch): Gemini Nano inside Chrome reads it when the model is
   there and downloaded, so the drawing never leaves the computer and the read costs nothing. When the
   device has no model, the same call goes to Gemini in the cloud through Firebase. The response says
   which happened (`inferenceSource`), and the page shows it.

   ONLY_IN_CLOUD (the whole circuit, as a netlist; netreading.ts): a photo of paper whenever there is a
   connection, the finished sketch once the pen has rested (cloudcheck.ts), a drawing the on-device
   model says is beyond it, and "Read it in the cloud". On 21 photos of real paper the cloud read all
   21 right, and that read is what lets any circuit be checked: a Raspberry Pi, a transistor, a 555. */
import { getGenerativeModel, InferenceMode, InferenceSource, Schema, ThinkingLevel, type GenerativeModel } from 'firebase/ai';
import { ai } from '../firebase';
import type { Circuit } from '../engine/types';
import { toChain, type Netlist } from '../engine/net';
import { READ_PROMPT, READ_JSON_SCHEMA, parseReading, fromModel } from './reading';
import { NET_PROMPT, NET_KINDS, readNetlist } from './netreading';
import { READ_CREATE_OPTIONS } from './device';

/** Where an answer came from. */
export type Where = 'on_device' | 'in_cloud';

/** Falls back here when the device cannot read: small, quick (about 1.4 s) and a fraction of a cent. */
export const CLOUD_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
/** Used when the on-device model says a drawing is beyond it, or the person asks: the bigger model, with
    the picture at full size, which is what the on-device model cannot see. Answers in about 2 s on the
    Agent Platform backend (21 Nov 2026); on the Developer API without billing it never answered. */
export const CLOUD_READ_MODEL = 'gemini-3.8-flash';
/** A read that takes longer than this has failed; the SDK default is three minutes. */
const REQUEST_OPTIONS = { timeout: 45_000 };

export interface ReadResult {
  circuit: Circuit;
  /** The whole circuit, when it is more than one plain loop (read in the cloud as a netlist). */
  net: Netlist | null;
  unsure: boolean;
  branches: boolean;
  source: Where;
  /** Which model answered: the cloud model's name, or "Gemini Nano" for the device. */
  model: string;
  ms: number;
  raw: string;
}

/** The same compact schema for the cloud, in the SDK's own Schema form. */
const cloudSchema = Schema.object({
  properties: {
    v: Schema.number(),
    p: Schema.array({
      items: Schema.object({
        properties: {
          k: Schema.enumString({ enum: ['r', 'l', 'b'] }),
          x: Schema.string(),
          c: Schema.string(),
          f: Schema.boolean(),
        },
        optionalProperties: ['x', 'c', 'f'],
      }),
    }),
    m: Schema.boolean(),
  },
});

/** The netlist for any circuit, read by the bigger cloud model. */
const netSchema = Schema.object({
  properties: {
    v: Schema.number(),
    parts: Schema.array({
      items: Schema.object({
        properties: {
          id: Schema.string(),
          k: Schema.enumString({ enum: [...NET_KINDS] }),
          x: Schema.string(),
          c: Schema.string(),
        },
        optionalProperties: ['x', 'c'],
      }),
    }),
    nets: Schema.array({ items: Schema.array({ items: Schema.string() }) }),
    u: Schema.array({ items: Schema.string() }),
  },
  optionalProperties: ['u'],
});

let hybrid: GenerativeModel | null = null;
let cloudOnly: GenerativeModel | null = null;

/** Built lazily, on the person's first action: the SDK asks for that. */
function hybridModel(): GenerativeModel {
  hybrid ??= getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: {
      model: CLOUD_FALLBACK_MODEL,
      generationConfig: { responseMimeType: 'application/json', responseSchema: cloudSchema },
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
      // Low thinking: the same netlists as the default on five test drawings, at a median of about
      // 6 s against 10 (24 Nov 2026; vault/50_Results/Whole-circuit reads in the cloud.md).
      generationConfig: { responseMimeType: 'application/json', responseSchema: netSchema, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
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
  const result = await model.generateContent([where === 'cloud' ? NET_PROMPT : READ_PROMPT, { type: 'inlineData', inlineData: { data, mimeType: image.type } }]);
  const ms = performance.now() - t0;
  const raw = result.response.text();
  const source: Where = result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  if (import.meta.env.DEV) console.debug('[reader]', source, where, Math.round(ms) + ' ms', raw);
  const model2 = source === 'on_device' ? 'Gemini Nano' : where === 'cloud' ? CLOUD_READ_MODEL : CLOUD_FALLBACK_MODEL;
  if (where === 'cloud') {
    // The cloud reads the whole circuit. One plain loop goes back to the original board and steps.
    const net = readNetlist(raw), chain = toChain(net);
    return { circuit: chain ?? { volts: net.volts, chain: [] }, net: chain ? null : net, unsure: false, branches: !chain, source, model: model2, ms, raw };
  }
  const reading = fromModel(parseReading(raw));
  return { ...reading, net: null, source, model: model2, ms, raw };
}

/** Asks Chrome to download the on-device model (about 4 GB, once). Progress is 0 to 1. */
export async function prepareDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  await hybridModel().initializeDeviceModel(onProgress);
}
