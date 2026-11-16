/* The README film: the live canvas, drawn stroke by stroke, read after each pause, the verdict and the
   board coming from the app's own engine (check, place, boardSVG, stepHTML), so what the film shows is
   what the code does. Timings of the two reads are the ones measured on Faith's Chrome on 16 Nov 2026. */
import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadFigtree } from "@remotion/google-fonts/Figtree";
import { loadFont as loadCaveat } from "@remotion/google-fonts/Caveat";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { check } from "../../../src/engine/check";
import { place } from "../../../src/engine/place";
import { stepHTML } from "../../../src/engine/steps";
import { boardSVG } from "../../../src/ui/board";
import { bands, BAND_HEX, LED_HEX, fmtOhms } from "../../../src/engine/units";
import type { Circuit } from "../../../src/engine/types";

const figtree = loadFigtree("normal", { weights: ["500", "700", "800", "900"], subsets: ["latin"] }).fontFamily;
const caveat = loadCaveat("normal", { weights: ["700"], subsets: ["latin"] }).fontFamily;
const mono = loadMono("normal", { weights: ["400", "600"], subsets: ["latin"] }).fontFamily;

export const FILM = { fps: 30, seconds: 20, frames: 600 };

/* tokens, as in src/styles.css */
const C = { bg: "#f6f5ef", surface: "#fff", fg: "#171a21", soft: "#4b5160", muted: "#747b8a", line: "#dcd9ce", cream: "#efede5",
  blue: "#1f3c9e", blueSoft: "#e8edfb", blueText: "#1a3489", cloud: "#0e8f85", amber: "#d08a00",
  red: "#d9463b", redInk: "#b2362d", tintRed: "#fcebe9", green: "#2f9e5b", greenInk: "#237a46", tintGreen: "#e6f6ec", ink: "#1f3c9e" };

type Pt = [number, number];
interface Stroke { pts: Pt[]; at: [number, number]; w?: number }
interface Label { text: string; x: number; y: number; at: [number, number] }

/* the sketch, in the app's 1000 by 640 paper space. The whole loop is drawn first, with a value of 220,
   because the model fills in parts it cannot see on a bare loop (observed on Faith's Chrome, 16 Nov): the
   honest story is a complete drawing with a wrong value, caught by Ohm's law, then corrected. */
const STROKES: Stroke[] = [
  { pts: [[150, 320], [150, 120], [340, 120]], at: [0.6, 1.2] },
  { pts: [[490, 120], [850, 120], [850, 275]], at: [1.2, 1.8] },
  { pts: [[850, 345], [850, 520], [150, 520], [150, 365]], at: [1.8, 2.6] },
  { pts: [[100, 325], [200, 325]], at: [2.6, 2.8] },
  { pts: [[125, 355], [175, 355]], at: [2.8, 3.0], w: 11 },
  { pts: [[815, 275], [885, 275], [850, 345], [815, 275]], at: [3.5, 4.2] },
  { pts: [[815, 345], [885, 345]], at: [4.2, 4.4] },
  { pts: [[888, 300], [925, 272], [915, 272], [925, 272], [925, 282]], at: [4.4, 4.7] },
  { pts: [[895, 330], [932, 302], [922, 302], [932, 302], [932, 312]], at: [4.7, 5.0] },
  { pts: [[340, 120], [355, 95], [380, 145], [405, 95], [430, 145], [455, 95], [478, 140], [490, 120]], at: [5.4, 6.6] },
];
interface Label2 extends Label { gone?: number }
const LABELS: Label2[] = [
  { text: "+", x: 60, y: 300, at: [3.0, 3.3] },
  { text: "9V", x: 60, y: 420, at: [3.3, 3.5] },
  { text: "red LED", x: 690, y: 410, at: [5.0, 5.4] },
  { text: "220", x: 360, y: 80, at: [6.7, 7.1], gone: 11.3 },
  { text: "390", x: 360, y: 80, at: [12.2, 12.6] },
];
/* the rubber passes over the 220 */
const RUBBER: Stroke = { pts: [[345, 60], [460, 60], [345, 90], [460, 90]], at: [11.0, 11.8], w: 44 };
/* the two reads: measured on Faith's Chrome at 6 s each on 16 Nov */
const READ1: [number, number] = [8.0, 11.0];
const READ2: [number, number] = [13.5, 16.5];

const d = (pts: Pt[]): string => pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");

const Card: React.FC<{ style?: React.CSSProperties; children: React.ReactNode }> = ({ style, children }) => (
  <div style={{ background: C.surface, border: "1.5px solid " + C.line, borderRadius: 16, padding: 16, boxShadow: "0 1px 2px rgba(23,26,33,.05), 0 10px 30px rgba(23,26,33,.07)", ...style }}>{children}</div>
);
const Pill: React.FC<{ on?: boolean; icon?: boolean; children: React.ReactNode }> = ({ on, icon, children }) => (
  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, height: 32, padding: icon ? 0 : "0 12px", width: icon ? 32 : undefined, borderRadius: 8, fontSize: 13, fontWeight: 800,
    background: on ? C.fg : C.surface, color: on ? "#fff" : C.fg, border: "1.5px solid " + (on ? C.fg : C.line), boxShadow: "0 1px 2px rgba(23,26,33,.05)" }}>{children}</span>
);
const Dot: React.FC<{ color: string; pulse?: number }> = ({ color, pulse = 1 }) => (
  <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: color, marginRight: 7, verticalAlign: -1, transform: `scale(${pulse})` }} />
);
const Num: React.FC<{ n: string; children: React.ReactNode }> = ({ n, children }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 900, fontSize: 18 }}>
    <span style={{ width: 28, height: 28, borderRadius: 8, background: C.blue, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13 }}>{n}</span>{children}
  </span>
);

export const Film: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const p = (a: number, b: number): number => interpolate(t, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  /* what the model has read so far */
  const stage = t < READ1[1] ? 0 : t < READ2[1] ? 1 : 2;
  const c: Circuit = stage === 0 ? { volts: 9, chain: [] } : { volts: 9, chain: [{ kind: "resistor", ohms: stage === 1 ? 220 : 390 }, { kind: "led", colour: "red", forward: true }] };
  const v = check(c);
  const plan = place(c);
  const locked = v.level === "stop" || v.level === "wait";
  const board = boardSVG(plan, c, 0, false, locked);
  const word = v.word ?? { go: "GO", stop: "STOP", warn: "CHECK", wait: "WAITING" }[v.level];
  const title = v.level === "wait" ? "Waiting for your drawing" : v.title;
  const detail = v.level === "wait" ? "Draw the battery (two plates, the longer one is +), then the parts along the loop. The check runs after every pause." : v.detail;

  /* the strip under the paper */
  const reading = (t >= READ1[0] && t < READ1[1]) || (t >= READ2[0] && t < READ2[1]);
  const drawn = t >= 0.6;
  const reads = stage;
  let strip: { color: string; text: string };
  if (reading) strip = { color: C.blue, text: "Reading your sketch on this computer" };
  else if (stage === 2) strip = { color: C.blue, text: "Board rebuilt from a read on this computer in 6.0 s." };
  else if (stage === 1 && t < 11.0) strip = { color: C.blue, text: "Board rebuilt from a read on this computer in 6.6 s." };
  else if (drawn) strip = { color: C.amber, text: "Reads when you pause" };
  else strip = { color: C.blue, text: "Draw the battery and the loop. After each pause the model on this computer reads the sketch and the board rebuilds itself." };
  const pulse = reading ? 1 + 0.35 * Math.abs(Math.sin(t * Math.PI)) : 1;
  const readStart = t >= READ2[0] ? READ2[0] : READ1[0];
  const sweep = ((t - readStart) * 0.9) % 1;

  const verdictBg = v.level === "go" ? C.tintGreen : v.level === "stop" ? C.tintRed : C.surface;
  const verdictBorder = v.level === "go" ? C.green : v.level === "stop" ? C.red : C.line;
  const wordColor = v.level === "go" ? C.greenInk : v.level === "stop" ? C.redInk : C.muted;
  const stepCount = locked ? "Not yet" : "Step 1 of " + plan.items.length;
  const stepText = locked ? (v.level === "wait" ? "Draw the circuit on the paper. The steps appear here as the model reads it." : "The safety check found a problem with the drawing. Fix it above and the steps appear here.") : stepHTML(plan.items[0], c);
  const pop = stage === 2 ? interpolate(t, [READ2[1], READ2[1] + 0.35], [0.96, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;

  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: figtree, color: C.fg, fontSize: 16, lineHeight: 1.5 }}>
      <style>{`.hl{opacity:.7}.hole{font-family:${mono};font-size:.86em;font-weight:600;background:${C.blueSoft};color:${C.blueText};padding:1px 6px;border-radius:6px;white-space:nowrap}b{font-weight:800}`}</style>

      {/* header */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 56, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 40px", borderBottom: "1.5px solid " + C.line, background: "rgba(246,245,239,.9)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 900, fontSize: 19, letterSpacing: "-.02em" }}>
          <svg viewBox="0 0 32 32" width={30} height={30}><rect x="2" y="2" width="28" height="28" rx="8" fill={C.blue} /><path d="M7 16h4l2-5 3 10 3-10 3 10 2-5h4" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Paper to Board
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", fontSize: 13, fontWeight: 700, color: C.soft, border: "1.5px solid " + C.line, borderRadius: 999, padding: "6px 12px", background: C.surface }}>
          <Dot color={C.blue} />On-device model ready: drawings stay on this computer
        </span>
      </div>

      {/* left: the paper */}
      <Card style={{ position: "absolute", left: 40, top: 76, width: 540 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center" }}>
          <Pill on={t < 11.0 || t >= 12.0}>Pen</Pill><Pill>Label</Pill><Pill on={t >= 11.0 && t < 12.0}>Rubber</Pill><span style={{ flex: 1 }} />
          <Pill icon><svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg></Pill>
          <Pill icon><svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></Pill>
        </div>
        <div style={{ position: "relative", width: 508, height: 325, borderRadius: 14, overflow: "hidden", border: "1.5px solid " + C.line, backgroundColor: "#fdfdf7",
          backgroundImage: "linear-gradient(to right, transparent 44px, #efb8b8 44px, #efb8b8 46px, transparent 46px), repeating-linear-gradient(to bottom, transparent 0 37px, #cfe0f3 37px, #cfe0f3 38px)" }}>
          <svg viewBox="0 0 1000 640" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
            {STROKES.map((s, i) => (
              <path key={i} d={d(s.pts)} fill="none" stroke={C.ink} strokeWidth={s.w ?? 6} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p(s.at[0], s.at[1])} />
            ))}
            {LABELS.map((l, i) => (
              <text key={i} x={l.x} y={l.y} fill={C.ink} fontFamily={caveat} fontWeight={700} fontSize={64} opacity={l.gone && t >= l.gone ? 1 - p(l.gone, l.gone + 0.5) : p(l.at[0], l.at[1])}>{l.text}</text>
            ))}
            {t >= RUBBER.at[0] && t < RUBBER.at[1] + 0.6 && (
              <path d={d(RUBBER.pts)} fill="none" stroke="#fdfdf7" strokeOpacity={0.85} strokeWidth={RUBBER.w} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p(RUBBER.at[0], RUBBER.at[1])} opacity={t < RUBBER.at[1] ? 1 : 1 - p(RUBBER.at[1], RUBBER.at[1] + 0.6)} />
            )}
          </svg>
          {reading && <div style={{ position: "absolute", top: 0, left: `${sweep * 160 - 60}%`, width: "60%", height: 5, background: `linear-gradient(90deg, transparent, ${C.blue} 45%, #4b67c7 55%, transparent)` }} />}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 12, fontSize: 13, fontWeight: 700, color: C.soft }}>
          <span style={{ flex: 1 }}><Dot color={strip.color} pulse={pulse} />{strip.text}</span>
          <span style={{ display: "inline-flex", gap: 6 }}>
            <span style={{ border: "1.5px solid " + C.line, borderRadius: 999, padding: "2px 10px", background: C.surface, whiteSpace: "nowrap" }}>{reads} {reads === 1 ? "read" : "reads"} on this computer</span>
            <span style={{ border: "1.5px solid " + C.line, borderRadius: 999, padding: "2px 10px", background: C.surface, whiteSpace: "nowrap" }}>0 in the cloud</span>
          </span>
        </div>
      </Card>

      {/* left: what I read, and the safety check */}
      <div style={{ position: "absolute", left: 40, top: 556, width: 540, borderRadius: 16, padding: 16, background: verdictBg, border: "1.5px solid " + verdictBorder, boxShadow: "0 1px 2px rgba(23,26,33,.05), 0 10px 30px rgba(23,26,33,.07)", transform: `scale(${pop})` }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 6px", marginBottom: 10 }}>
          <span style={{ background: C.fg, color: "#fff", borderRadius: 999, padding: "5px 12px", fontSize: 13.5, fontWeight: 800 }}>+ 9 V</span>
          {c.chain.map((part, i) => {
            const b = part.kind === "resistor" ? bands(part.ohms) : null;
            return (
              <React.Fragment key={i}>
                <span style={{ color: C.muted, fontWeight: 900 }}>→</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, background: C.surface, border: "1.5px solid " + C.line, borderRadius: 999, padding: "5px 12px", fontSize: 13.5, fontWeight: 700 }}>
                  {part.kind === "resistor" && <span style={{ display: "inline-flex", height: 11, width: 34, borderRadius: 6, background: "#e7d3a6", gap: 3, padding: "0 5px" }}>{b?.map((x, j) => <i key={j} style={{ width: 3, background: BAND_HEX[x], marginLeft: j === b.length - 1 ? "auto" : 0 }} />)}</span>}
                  {part.kind === "led" && <span style={{ width: 13, height: 13, borderRadius: "50% 50% 3px 3px", background: LED_HEX[part.colour], boxShadow: "inset 0 -2px 0 rgba(0,0,0,.18), 0 0 0 1.5px rgba(20,24,31,.4)" }} />}
                  {part.kind === "resistor" ? fmtOhms(part.ohms) : part.kind === "led" ? "Red LED" : "Push button"}
                  {part.kind === "led" && <span style={{ fontSize: 12, color: C.soft }}>▶ forward</span>}
                </span>
              </React.Fragment>
            );
          })}
          <span style={{ color: C.muted, fontWeight: 900 }}>→</span>
          <span style={{ background: C.fg, color: "#fff", borderRadius: 999, padding: "5px 12px", fontSize: 13.5, fontWeight: 800 }}>− back</span>
        </div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 900, fontSize: 40, lineHeight: 1, letterSpacing: "-.03em", color: wordColor }}>{word}</span>
          <span style={{ fontSize: 18, fontWeight: 900 }}>{title}</span>
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 14.5, color: C.fg }}>{detail}</p>
        {v.nums.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginTop: 10 }}>
            {v.nums.map((n, i) => <div key={i} style={{ background: C.surface, border: "1.5px solid " + C.line, borderRadius: 12, padding: "6px 10px" }}><b style={{ display: "block", fontSize: 18 }}>{n[1]}</b><span style={{ fontSize: 11.5, fontWeight: 700, color: C.soft }}>{n[0]}</span></div>)}
          </div>
        )}
        {v.fix && <span style={{ display: "inline-block", marginTop: 12, background: C.blue, color: "#fff", borderRadius: 10, padding: "7px 14px", fontSize: 13.5, fontWeight: 800 }}>{v.fix.label}</span>}
      </div>

      {/* right: the board */}
      <Card style={{ position: "absolute", left: 610, top: 76, width: 550, height: 738 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <Num n="4">Build it</Num>
          <span style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 700, color: C.soft }}>Finished board <Pill icon><svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5" /><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5" /></svg></Pill></span>
        </div>
        <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", background: C.cream, border: "1.5px solid " + C.line }}>
          <svg viewBox={board.viewBox} style={{ display: "block", width: "100%", height: "auto", opacity: locked ? 0.35 : 1, filter: locked ? "blur(2px)" : "none" }} dangerouslySetInnerHTML={{ __html: board.inner }} />
          {locked && (
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: 4 }}>
              <b style={{ fontWeight: 900, fontSize: 22, letterSpacing: "-.01em" }}>{v.level === "wait" ? "Draw the circuit first" : "Fix the drawing first"}</b>
              <span style={{ color: C.soft, fontSize: 14 }}>Nothing goes on the board until the check passes.</span>
            </div>
          )}
        </div>
        <div style={{ marginTop: 14 }}>
          <span style={{ display: "inline-block", fontWeight: 800, fontSize: 12.5, color: "#fff", background: C.blue, borderRadius: 999, padding: "3px 10px" }}>{stepCount}</span>
          <p style={{ margin: "8px 0 0", fontSize: 17, lineHeight: 1.45 }} dangerouslySetInnerHTML={{ __html: stepText }} />
        </div>
      </Card>
    </AbsoluteFill>
  );
};
