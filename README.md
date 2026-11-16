# Paper to Board

Draw a circuit on the page and watch the breadboard build itself: after every pause of the pen, the
AI model built into Chrome reads the sketch on the device, plain code checks the circuit with Ohm's
law and places every part, and the steps are written. Or photograph a drawing (your own sketch, a
whiteboard, a textbook figure, a screenshot) for the same safety check and layout. The cloud is only
used when the device cannot manage: there is no on-device model, or the drawing is beyond it.

Built for the Firebase #BuildHybridAI 2026 hackathon, by the makers of another app.

## How the work is split

- **On the device.** Gemini Nano, through Firebase AI Logic in `PREFER_ON_DEVICE` mode, turns the
  sketch or photo into a parts list as structured JSON, again after every pause while you draw (`src/ai/reader.ts`). It also explains the circuit in
  the reader's language when it knows that language (`src/ai/explainer.ts`).
- **Plain code.** Ohm's law decides whether the circuit is safe (`src/engine/check.ts`); code lays
  the parts out on the board (`src/engine/place.ts`) and writes the steps, the parts list and the
  share link. The model proposes; code decides.
- **The cloud, only when needed.** The same Firebase call falls back to Gemini in the cloud when the
  browser has no on-device model. When the on-device model says a drawing is beyond it (branches,
  parts it does not know, low confidence), the page offers to send that one drawing to a bigger cloud
  model, and says so. Every reading on the page shows where it was made.
- **App Check** vouches for the page, so no key sits in the browser (`src/firebase.ts`).

## Relation to earlier work

Paper to Board is by the maker of an earlier project (Gemini Live Agent Challenge 2026, honourable mention) and
an earlier project, the commercial tutor that grew out of an earlier project. It shares no code with either. an earlier project and an earlier project
watch a live build through a camera and talk you through it; Paper to Board reads a drawing before
any build and never watches or talks. Everything in this repository was written during the
#BuildHybridAI submission period, from 15 November 2026, in a new Google Cloud project. an earlier project's
name is used with its owner's permission, which is the same person.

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
