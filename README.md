<!-- README open items (clear each line when done, delete the block when empty):
- Video link: after filming on 28 November 2026
-->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/paper-to-board-logo-reversed.png">
    <img src="assets/readme/paper-to-board-logo.png" width="420" alt="Paper to Board, draw a circuit and get the breadboard">
  </picture>
</p>

<p align="center"><i>draw a circuit, watch the board build itself</i></p>

<p align="center">
  Sketch a circuit on the page. After every pause of the pen, the model built into <b>Chrome</b> reads it<br>
  on your own computer, plain code checks it with <b>Ohm's law</b> and lays it out on a breadboard,<br>
  and the steps write themselves. The cloud is called only when the device cannot. Nothing is uploaded.
</p>

<p align="center">
  <b>#BuildHybridAI 2026</b>&nbsp;·&nbsp;Firebase AI Logic, hybrid mode&nbsp;·&nbsp;Web, in Chrome with the built-in model&nbsp;·&nbsp;iPhone, with Apple's model
</p>
<p align="center">
  <b>Live:</b> <a href="https://paper-to-board.web.app">paper-to-board.web.app</a>&nbsp;·&nbsp;<b>iPhone:</b> <a href="https://testflight.apple.com/join/Gkk7Ma4K">TestFlight</a>&nbsp;·&nbsp;<b>Video:</b> <i>link on submission</i>
</p>

<p align="center">
  <a href="#how-it-works-in-four-steps"><b>◆ See how it works in four steps&nbsp;→</b></a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#the-journey">The journey</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/on--device-Gemini_Nano-1f3c9e" alt="Reads on the device with Gemini Nano">
  <img src="https://img.shields.io/badge/cloud-3.5_Flash--Lite_·_3.8_Flash-0e8f85" alt="Falls back to Gemini 3.5 Flash-Lite in the cloud, and sends hard drawings to 3.8 Flash">
  <img src="https://img.shields.io/badge/Firebase-AI_Logic_hybrid-FFCA28" alt="Firebase AI Logic in hybrid mode">
  <img src="https://img.shields.io/badge/tests-101_passing-2ea043" alt="101 tests passing">
  <img src="https://img.shields.io/badge/App_Check-enforced-5D6B7A" alt="App Check enforced on every call">
  <img src="https://img.shields.io/badge/cloud_read-a_hundredth_of_a_cent-5D6B7A" alt="A cloud read costs about a hundredth of a cent; a device read costs nothing">
</p>

<p align="center">
  <img src="assets/readme/live-canvas.gif" width="84%" alt="A circuit is drawn on ruled paper with a 220 ohm resistor; after a pause the model on the computer reads it, the check says STOP at 32 mA, the value is rubbed out and 390 written in, the next read turns the check to GO and the breadboard builds with step one highlighted.">
</p>

---

## The problem

You have a circuit on paper. A sketch in a notebook, a diagram on the whiteboard at the end of a
lesson, a figure in a textbook, a screenshot from a forum. Between that drawing and a working
breadboard sit the questions every beginner asks and every teacher answers forty times a term:
which resistor, which way round does the LED go, where does each leg go, is this going to burn
out the moment I connect the battery.

The answers are not hard. They are arithmetic and convention. What makes them slow is that nobody
is standing beside you to say "that one is backwards" before you press the battery clip on, and
the LED, which cannot limit its own current, is gone in a second.

Paper to Board stands beside you. You draw, it reads, it checks, it shows you the board. The
reading happens on your own computer, so a classroom of thirty can use it at once without a
server, a login or a bill.

## How it works, in four steps

1. **You draw.** On the ruled paper in the browser, with a mouse, a trackpad, a finger or a pen:
   a battery, a zigzag with "390" beside it, a triangle for the LED. Or photograph a drawing that
   already exists, on paper, a whiteboard or a textbook page.
2. **The model on your computer reads it.** After every pause of the pen, the page exports the
   ink as a plain PNG and asks Firebase AI Logic for a reading in `PREFER_ON_DEVICE` mode; it
   works with no connection at all. Gemini
   Nano, the model inside Chrome, answers with structured JSON against a schema: the supply
   voltage, the parts in the order the current meets them, each value as written, each LED's
   colour and direction, and whether it saw a split wire or a part it does not know. One read at
   a time; a stroke made during a read queues exactly one more.
3. **Plain code decides.** Ohm's law gives the current through the LED and the heat in the
   resistor; the verdict is GO, CHECK or STOP with the arithmetic shown and a one-tap fix (the
   next standard resistor value). Code places every part on a half-size breadboard, writes the
   steps, the parts list and a share link that holds the whole circuit inside itself.
4. **The cloud, only when the device cannot.** No built-in model in this browser, and the same
   Firebase call goes to Gemini 3.5 Flash-Lite in the cloud instead. A drawing the small model
   says is beyond it (a split wire, a part it does not know) goes once, automatically, to the
   bigger Gemini 3.8 Flash, which sees the picture at full size. Both behind App Check, and the
   page says which one answered. Live
   reading as you draw stays on the device; without one, the sketch is read when you press the
   button, so the cloud is never called in a loop.

## What moves on the screen

Draw the loop and the strip under the paper says "Reading your sketch on this computer", then
"Board rebuilt from a read on this computer in 3.6 s". The breadboard on the right fills in, the
safety check flips from STOP to GO the moment you correct a wrong value, and the first step appears
with the hole it names highlighted on the board. A running tally beside the
paper counts the reads that stayed on the computer and the reads that went to the cloud, which
for most drawings stays at zero. "Explain this circuit" streams a beginner's explanation in any of
eleven languages, from the same on-device model when it knows the language.

## On the iPhone

The same idea runs as an iPhone app, installed through
[TestFlight](https://testflight.apple.com/join/Gkk7Ma4K) on iOS 27 or later. You draw on ruled
paper with your finger, or photograph a drawing, and Apple's model on the phone reads it: from
iOS 27 that model can look at pictures, and it answers the same typed question as Chrome's model.
When the phone has no model, or its read fails, Gemini in the cloud answers through Firebase AI
Logic for iOS, whose `GeminiLanguageModel` plugs into the same Apple `LanguageModelSession`, so
both sides return the same typed answer. iOS has no hybrid switch like `PREFER_ON_DEVICE`, so the
app makes that choice itself, by the web page's rule: the phone first, Gemini 3.5 Flash-Lite when
the phone cannot, Gemini 3.8 Flash when the phone says the drawing is beyond it. If the phone's
model fails once, live reading stops and the cloud reads only when you tap, so a broken model never
turns into a stream of paid reads.

<p align="center">
  <img src="assets/readme/iphone-read.gif" width="264" alt="Recorded on an iPhone 17 Pro Max: a biro drawing on ruled paper is photographed, Apple's model on the phone reads it in 4.1 seconds, the check says GO at 15.4 mA, and the breadboard and the first step appear.">
</p>

The check, the board and the steps are the web engine ported line for line to Swift, with 34
tests, and App Check uses App Attest, so only the genuine app can reach the cloud. On an iPhone 17
Pro Max (iOS 27.0.1, 21 November 2026), Apple's model read 4 of 5 test drawings fully right, at
2.5 to 4.2 s a read. The recording above, made on the same phone on 24 November from the TestFlight
build, is a photo of a drawing on real paper, read on the phone in 4.1 s.

## Architecture

| Layer | What |
|---|---|
| The page (`index.html`, `src/main.ts`) | Vite and TypeScript, no framework. The paper, the chain of parts, the verdict, the board, the steps, the parts list, the share link. |
| The live loop (`src/live.ts`) | Waits 900 ms of stillness, reads once, never twice at once, reads again once if the sketch changed meanwhile. Automatic only when the on-device model is present. |
| The reader (`src/ai/reader.ts`) | One `getGenerativeModel` call in `PREFER_ON_DEVICE` mode with a JSON schema for both ends; the response says whether the device or the cloud answered. |
| The engine (`src/engine/`) | Ohm's law, the E12 resistor series, colour bands, breadboard placement, the steps, the share link. Plain functions with tests. |
| Firebase | AI Logic on the Gemini API in Google Cloud (the Agent Platform, global endpoint; about a hundredth of a cent a cloud read, with a €5 monthly budget alert), App Check (a debug token on localhost, reCAPTCHA Enterprise on the public site), Hosting. |

Read it top to bottom: the page collects ink or a photo, the loop decides when to ask, the reader
asks Firebase once and gets a labelled answer, the engine turns that answer into a verdict and a
board, and Firebase keeps the call keyless and the cloud optional.

**The model reads and nothing else. Whether a circuit is safe, where a leg goes and what the
steps say are decided by code that gives the same answer every time, and that code has tests.**

## Run it

```bash
# The page, at http://localhost:5173
npm install
npm run dev

# The engine tests (101), and a production build into dist/
npm test
npm run build

# The iPhone app (Xcode 27.2 and XcodeGen; iOS 27 or later)
cd ios && xcodegen generate && open PaperToBoard.xcodeproj
```

The on-device path needs Chrome 148 or later with the built-in model downloaded (the page offers
the download, and `chrome://on-device-internals` shows its state); any other browser reads
through the cloud. On localhost, App Check uses a debug token that the browser console prints,
registered once per browser in the Firebase console; the public site uses reCAPTCHA Enterprise,
whose site key is read from `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` at build time. The iPhone app
uses App Check's debug provider in Debug builds, with the token in `ios/Config/Secrets.xcconfig`
(not in git), and App Attest in Release builds. The simulator on a Mac without Apple's vision
model reads through the cloud.

## The journey

The first version, built on 15 November 2026, took a photograph and gave back a report: the
parts, the verdict, the board. It worked, and on 16 November Chrome's model read all four example
drawings correctly on the device, 16.2 s for the first read while the model loaded and 3.2 to
3.8 s after that. It also read as a form. A photo in and a report out is the shape of every
scanner app, and nothing on the screen moved while you watched.

A day of reading forums, GitHub and past Chrome challenge entries settled what should move. The
loudest ask in hobby electronics is "what is this part", which needs small print that Chrome's
model cannot read because every image is shrunk to one fixed size before the model sees it. A
drawing is the opposite case: thick lines and big labels are what the small model reads well, and
nobody, on the device or off it, turns a sketch into a breadboard. So the canvas went in. The
paper is read after every pause, one read at a time, and the board rebuilds itself as you draw.
That loop is only sensible when a read is free and private, which is the whole argument for doing
it on the device. Run for real on the same machine later that day, a sketch took 6 to 9 s a read.
On 21 November the answer the model is asked for was cut to a compact shape with one-letter
keys, which brought a read down to 3 to 4 s, and the worked example was taken out of the prompt,
because the small model had been repeating the example back for drawings that had no parts.

Two things were found on the way and are recorded here so nobody rediscovers them. On the Gemini
Developer API without a billing account, the larger cloud models never answer (a 503 after three
minutes), and with one they ask for prepaid credits; the Gemini API in Google Cloud answers in two
seconds and bills the project, so that is the backend, with a 45 s timeout on every cloud read. And a page can be pretty
and still have too much on it: share and print became two icons, the step list folds away, the
explanation of the hybrid split moved to its own [Technology](technology.html) page, and the
paper got the screen to itself.

## What this is not

- **One loop, for now.** Resistors, LEDs and push buttons in series. A split wire or a chip is
  flagged and offered to the cloud, which lists what it saw as one loop for you to correct.
  Parallel branches are the next thing being built.
- **A plan for your bench.** Code lays out a half-size board and writes the steps. Nothing looks
  at your bench while you build; the printed handout and the share link go with you instead.
- **A gap in the wire reads as a part.** A closed loop with only a battery reads as no parts, but
  leave a gap where a part will go and the small model may name a part for it before you draw
  one. The next read after you draw the part corrects it, and every part is shown for you to
  correct by hand.
- **Arithmetic, with stated assumptions.** The check uses a 20 mA LED target, typical forward
  voltages per colour and a 0.25 W kit resistor. It does not know your particular LED's datasheet.
- **Measured on one machine.** The timings above are from one MacBook running Chrome 157 on
  16 and 21 November 2026 (3 to 4 s for a sketch on the paper once the answer shape was made
  compact; 6 to 9 s before), and from a cloud read of 1.3 to 2.3 s. Yours will differ.
- **Not filmed yet.** The video is the open item at the top of this file.

## Repo layout

```
index.html            the page: paper, chain, verdict, board, steps
technology.html       how the work is split, and the on-device test
src/main.ts           state, rendering, the live canvas and the flows
src/live.ts           the live loop: settle, serialise, coalesce
src/sketch/model.ts   the sketch as data: strokes, labels, versions
src/ui/sketch.ts      the canvas: pen, label, rubber, undo, export
src/ai/reader.ts      one Firebase AI Logic call, device first
src/ai/reading.ts     the prompt, the schema, the normaliser
src/engine/           Ohm's law, E12, bands, placement, steps, share
tests/                101 tests over the engine, the loop and the sketch
prototype/            the single-file prototype the engine was ported from
ios/                  the iPhone app: SwiftUI, Apple's model, the engine in Swift
```

## Stack

| Layer | Technology |
|---|---|
| On the device | Gemini Nano through Chrome's Prompt API, via the Firebase AI Logic SDK |
| In the cloud | Gemini 3.5 Flash-Lite as the fallback and 3.8 Flash for hard drawings, on the Gemini API in Google Cloud, through Firebase AI Logic |
| Trust | Firebase App Check (debug token locally, reCAPTCHA Enterprise in production) |
| Page | Vite 8, TypeScript 5, Vitest 5, no framework |
| Hosting | Firebase Hosting, static files from `dist/` |
| iPhone | SwiftUI and PencilKit; Apple's Foundation Models on the phone; Firebase AI Logic for iOS for Gemini; App Check with App Attest; TestFlight |

## License

[Apache-2.0](./LICENSE). Open source and free for commercial use.

---

<p align="center">
  <sub>The model reads. The code decides. Nothing leaves your computer unless you ask.<br>
  Faith Ogundimu&nbsp;·&nbsp;Firebase #BuildHybridAI 2026&nbsp;·&nbsp;November 2026</sub>
</p>
