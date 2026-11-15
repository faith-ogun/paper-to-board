# Paper to Board

Photograph a circuit drawing (your own sketch, a whiteboard, a textbook figure, a datasheet, a
screenshot) and get a safety check and a step-by-step breadboard layout. The drawing is read by the
AI model built into Chrome, on the device; plain code checks the circuit with Ohm's law and places
every part; the cloud is only used when the device cannot manage.

Built for the Firebase #BuildHybridAI 2026 hackathon, by the team behind another app.

## How the work is split

- **On the device.** Gemini Nano, through Firebase AI Logic in `PREFER_ON_DEVICE` mode, turns the
  photo into a parts list as structured JSON (`src/ai/reader.ts`). It also explains the circuit in
  the reader's language when it knows that language (`src/ai/explainer.ts`).
- **Plain code.** Ohm's law decides whether the circuit is safe (`src/engine/check.ts`); code lays
  the parts out on the board (`src/engine/place.ts`) and writes the steps, the parts list and the
  share link. The model proposes; code decides.
- **The cloud, only when needed.** The same Firebase call falls back to Gemini in the cloud when the
  browser has no on-device model. When the on-device model says a drawing is beyond it (branches,
  parts it does not know, low confidence), the page offers to send that one drawing to a bigger cloud
  model, and says so. Every reading on the page shows where it was made.
- **App Check** vouches for the page, so no key sits in the browser (`src/firebase.ts`).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5173 in Chrome on a desktop. For on-device reading, Chrome needs its built-in
model (`chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` enabled, then the model is
downloaded on first use, about 4 GB). Without it, drawings are read in the cloud through Firebase.

The first run prints an App Check debug token to the browser console. Register it in the Firebase
console under App Check so that cloud calls from that browser are accepted.

```bash
npm test        # the engine: units, safety check, placement, share links, model-output parsing
npm run build   # type-check and bundle to dist/
```

## Layout

- `index.html`, `src/main.ts`, `src/styles.css`: the page.
- `src/engine/`: the deterministic part. No model, no network.
- `src/ai/`: the Firebase AI Logic calls and the prompt and schema the model answers with.
- `src/ui/`: the breadboard drawing, the example drawings, speech and small DOM helpers.
- `tests/`: Vitest suites for the engine.
- `prototype/index.html`: the single-file prototype the real app was built from.
- `HANDOFF.md`: where the project stands and what happens next.
