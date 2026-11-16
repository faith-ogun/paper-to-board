# The README film

The animated GIF at the top of the project README, made with Remotion from the app's own engine:
`check`, `place`, `boardSVG` and `stepHTML` are imported from `../../src`, so the verdict, the
numbers, the board and the step in the film are what the code produces for that drawing. The read
times shown are the ones measured on a MacBook running Chrome 157 on 16 November 2026.

```bash
npm install
npx remotion render src/index.ts LiveCanvas out/live-canvas.mp4 --codec=h264 --crf=16
bash ~/.claude/skills/readme/scripts/gif.sh out/live-canvas.mp4 ../../assets/readme/live-canvas.gif 1000 10
```

`npx remotion studio` opens the composition for editing.
