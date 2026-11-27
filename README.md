<!-- README open items (clear each line when done, delete the block when empty):
- Video link: after filming on 29 November 2026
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
  and the steps write themselves. A photo of paper, and any circuit with a chip, a Raspberry Pi or a transistor, goes to Gemini in the cloud, read whole.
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
  <img src="https://img.shields.io/badge/cloud-3.5_Flash--Lite_·_3.8_Flash-0e8f85" alt="Reads photos and whole circuits with Gemini 3.8 Flash in the cloud, and falls back to 3.5 Flash-Lite when there is no device model">
  <img src="https://img.shields.io/badge/Firebase-AI_Logic_hybrid-FFCA28" alt="Firebase AI Logic in hybrid mode">
  <img src="https://img.shields.io/badge/tests-155_passing-2ea043" alt="155 tests passing">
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

Paper to Board stands beside you. You draw, it reads, it checks, it shows you the board. Your
sketch is read on your own computer, so a classroom of thirty can draw at once without a login
or a bill.

## How it works, in four steps

1. **You draw.** On the ruled paper in the browser, with a mouse, a trackpad, a finger or a pen:
   a battery, a zigzag with "390" beside it, a triangle for the LED. Or photograph a drawing that
   already exists, on paper, a whiteboard or a textbook page.
2. **The model on your computer reads it.** After every pause of the pen, the page asks Firebase
   AI Logic for a reading in `PREFER_ON_DEVICE` mode, with no connection needed. Gemini Nano,
   the model inside Chrome, answers with structured JSON: the supply, the parts in the order the
   current meets them, each value as written, each LED's colour and direction, and whether the
   drawing is beyond one loop.
3. **Plain code decides.** For one loop, Ohm's law gives the current through the LED and the heat
   in the resistor; the verdict is GO, CHECK or STOP with the arithmetic shown and a one-tap fix
   (the next standard resistor value). For any other circuit, a circuit solver (nodal analysis)
   works out every current it can stand behind, and rules catch the mistakes numbers cannot: 5 V
   on a 3.3 V pin, a missing base resistor, a motor on a pin, grounds not joined, an input left
   floating, a capacitor backwards. Code lays every part out on a breadboard (chips across the
   gap, boards and servos off the board on leads), writes the steps, the parts list and a share
   link that holds the whole circuit inside itself.
4. **The cloud reads the whole circuit.** A photo of paper goes to Gemini 3.8 Flash whenever
   there is a connection, and so does your sketch once you stop drawing, to check the device's
   reading, and so does a sketch the device says is beyond one loop. It reads the whole circuit as
   a netlist: every part, its pins and every wire. With no built-in model, Gemini 3.5 Flash-Lite
   reads the sketch. Both sit behind App Check, the page says which one answered, and automatic
   cloud reads while you draw are held to one every 15 seconds.

## What moves on the screen

Draw the loop and the strip under the paper says "Reading your sketch on this computer", then
"Board rebuilt from a read on this computer in 3.6 s". The breadboard on the right fills in, the
safety check flips from STOP to GO the moment you correct a wrong value, and the first step appears
with the hole it names highlighted on the board. A running tally beside the
paper counts the reads that stayed on the computer and the reads that went to the cloud, about
one check each time you stop drawing. "Explain this circuit" streams a beginner's explanation in any of
eleven languages, from the same on-device model when it knows the language.

## On the iPhone

The same idea runs as an iPhone app, installed through
[TestFlight](https://testflight.apple.com/join/Gkk7Ma4K) on iOS 27 or later. You draw on ruled
paper with your finger and Apple's model on the phone reads it after every pause: from iOS 27
that model can look at pictures, and it answers the same typed question as Chrome's model. A photo
of paper is read whole in the cloud, as on the web.
When the phone has no model, or its read fails, Gemini in the cloud answers through Firebase AI
Logic for iOS, whose `GeminiLanguageModel` plugs into the same Apple `LanguageModelSession`, so
both sides return the same typed answer. iOS has no hybrid switch like `PREFER_ON_DEVICE`, so the
app makes these choices itself, by the web page's rules: the phone reads the sketch, Gemini 3.8
Flash checks it once you stop drawing and reads every photo, and Gemini 3.5 Flash-Lite reads when
the phone has no model.

<p align="center">
  <img src="assets/readme/iphone-read.gif" width="264" alt="Recorded on an iPhone 17 Pro Max: a biro drawing on ruled paper is photographed, Apple's model on the phone reads it in 4.1 seconds, the check says GO at 15.4 mA, and the breadboard and the first step appear.">
</p>

The solver, the rules, the board and the steps are the web engine ported line for line to Swift, with 76 tests, and App Check uses App Attest, so only the genuine app can reach the cloud. On an iPhone 17
Pro Max (iOS 27.0.1, 21 November 2026), Apple's model read 4 of 5 test drawings fully right, at
2.5 to 4.2 s a read. The recording above, made on the same phone on 24 November from the TestFlight
build, is a photo of a drawing on real paper, read on the phone in 4.1 s. On real paper the cloud
proved far better at photos (see the journey), so the phone now reads a photo only offline.

## Architecture

| Layer | What |
|---|---|
| The page (`index.html`, `src/main.ts`) | Vite and TypeScript, no framework. The paper, the chain of parts, the verdict, the board, the steps, the parts list, the share link. |
| The live loop (`src/live.ts`) | Waits 900 ms of stillness, reads once, never twice at once, reads again once if the sketch changed meanwhile. Automatic only when the on-device model is present. |
| The reader (`src/ai/reader.ts`) | One `getGenerativeModel` call in `PREFER_ON_DEVICE` mode with a JSON schema for both ends; the response says whether the device or the cloud answered. |
| The engine (`src/engine/`) | Ohm's law, the E12 resistor series, colour bands, breadboard placement, the steps, the share link. Plain functions with tests. |
| Any circuit (`src/engine/net.ts`, `solve.ts`, `analyse.ts`, `wiring.ts`, `netplace.ts`) | The netlist and its parts library (boards and their pins included), the circuit solver, the rules, the pin names and wiring words, and the breadboard layout for any circuit, checked by a test that rebuilds what the board joins. |
| Firebase | AI Logic on the Gemini API in Google Cloud (the Agent Platform, global endpoint; about a hundredth of a cent a cloud read, with a €5 monthly budget alert), App Check (a debug token on localhost, reCAPTCHA Enterprise on the public site), Remote Config (the cloud model names, so a retired model can be swapped without a deploy), Hosting. |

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

# The engine tests (155), and a production build into dist/
npm test
npm run build

# The iPhone app (Xcode 27.2 and XcodeGen; iOS 27 or later)
cd ios && xcodegen generate && open PaperToBoard.xcodeproj
```

The on-device path needs Chrome 148 or later with the built-in model downloaded (the page offers
it); any other browser reads through the cloud. App Check uses a debug token on localhost and in
iPhone Debug builds (registered in the Firebase console, never in git), reCAPTCHA Enterprise on
the public site and App Attest in the iPhone's Release builds.

## The journey

The first version, built on 15 November 2026, took a photograph and gave back a report. It worked
(Chrome's model read all four example drawings on the device, 3.2 to 3.8 s a read once loaded),
and it read as a form: nothing on the screen moved while you watched.

A day of reading forums and past entries settled what should move: the canvas went in, read after
every pause, with the board rebuilding itself, which only makes sense when a read is free and
private. On 21 November a compact answer shape with one-letter keys, and no worked example in the
prompt, cut a read from 6 to 9 s to 3 to 4 s.

On 24 November the reading grew from one loop to any circuit, because a beginner's questions after
the first loop are a transistor, a 555 or a servo on a Raspberry Pi. Gemini 3.8 Flash reads the
whole circuit as a netlist, and plain code does what it did before, at any size: a circuit solver,
rules for the classic mistakes, and a breadboard layout that a test proves joins exactly what the
drawing joins.

On 26 November twenty drawings on real paper, photographed with the iPhone, showed the small
model reading photos far worse than clean drawings: 5 of 12 one-loop photos fully right, values ten
times too big, a backwards LED passed as GO, a Raspberry Pi read as a battery and a resistor, and
never a word that a drawing was beyond it. Gemini 3.8 Flash read all 21 photos right, at a median
of 2.9 s. Photos went to the cloud that day, and the cloud now checks every finished sketch.

One thing found on the way: on the Gemini Developer API without billing, the larger models never
answered (a 503 after three minutes), so the backend is the Gemini API in Google Cloud.

## What this is not

- **Not a simulator.** The solver works out steady currents for batteries, board pins, resistors,
  LEDs, diodes and switches. Transistors, chips, motors, sensors and modules are checked for how
  they are wired, not simulated, and the page lists what it could not check. It cannot see your
  code, so a board's output pins are checked as if switched on.
- **Photos and big circuits read in the cloud.** A sketch reads on the device in a few seconds;
  a photo, or a circuit with a chip or a board, is read whole by Gemini 3.8 Flash, 2.3 to 14 s a
  read in tests on 24 and 26 November 2026. With no connection, the device reads a photo and says
  to check it.
- **A gap in the wire reads as a part.** Leave a gap where a part will go and the small model may
  name a part for it before you draw one. The next read corrects it, and every part can be
  corrected by hand.
- **Arithmetic, with stated assumptions.** The check uses a 20 mA LED target, typical forward
  voltages per colour and a 0.25 W kit resistor. It does not know your particular LED's datasheet.
- **Measured on one machine.** Timings are from one MacBook running Chrome 157 and one iPhone
  17 Pro Max, 16 to 26 November 2026. Yours will differ.
- **Not filmed yet.** The video is the open item at the top of this file.

## Repo layout

```
index.html            the page: paper, chain, verdict, board, steps
technology.html       how the work is split, and the on-device test
src/main.ts           state, rendering, the live canvas and the flows
src/live.ts           the live loop: settle, serialise, coalesce
src/sketch/model.ts   the sketch as data: strokes, labels, versions
src/ui/sketch.ts      the canvas: pen, label, rubber, undo, export
src/firebase.ts       Firebase, App Check and getAI, the Firebase AI Logic service
src/remoteconfig.ts   Remote Config: the cloud model names, changeable without a deploy
src/ai/reader.ts      the Firebase AI Logic reads: device first, and the whole circuit in the cloud
src/ai/reading.ts     the prompt, the schema, the normaliser
src/engine/           Ohm's law, E12, bands, placement, steps, share;
                      net, solve, analyse, wiring, netplace: any circuit
tests/                155 tests over the engine, any circuit, the loop, the cloud check, the model names and the sketch
ios/                  the iPhone app: SwiftUI, Apple's model, the engine in Swift
.claude/skills/       Firebase's agent skills, loaded by the coding agent that built it
```

## Stack

| Layer | Technology |
|---|---|
| On the device | Gemini Nano through Chrome's Prompt API, via the Firebase AI Logic SDK |
| In the cloud | Gemini 3.5 Flash-Lite as the fallback and 3.8 Flash for hard drawings, on the Gemini API in Google Cloud, through Firebase AI Logic |
| Trust | Firebase App Check (debug token locally, reCAPTCHA Enterprise in production) |
| Page | Vite 8, TypeScript 5, Vitest 5, no framework |
| Model names | Firebase Remote Config on the web (`src/remoteconfig.ts`); the names in `src/ai/modelnames.ts` are the defaults |
| Hosting | Firebase Hosting, static files from `dist/` |
| iPhone | SwiftUI and PencilKit; Apple's Foundation Models on the phone; Firebase AI Logic for iOS for Gemini; App Check with App Attest; TestFlight |

## License

[Apache-2.0](./LICENSE). Open source and free for commercial use.

---

<p align="center">
  <sub>The model reads. The code decides. Your sketch is read as you draw.<br>
  Faith Ogundimu&nbsp;·&nbsp;Firebase #BuildHybridAI 2026&nbsp;·&nbsp;November 2026</sub>
</p>
