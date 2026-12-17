# L8 Toolkit presentation video

The README's video and GIF, made in code with [Remotion](https://www.remotion.dev) (React). It is
separate from the app: its own `package.json`, nothing here is bundled into L8 Toolkit.

```powershell
cd video
bun install
bun run studio       # preview and scrub the edit in a browser
bun run render       # out/master.mp4, then out/l8-toolkit.mp4 (1080p, 78 s, music, under 10 MB)
bun run render:gif   # out/l8-toolkit.gif (8 s of the notch, 672 px wide, 10 fps)
bun run typecheck
```

## How it is made

Three steps, each one a script:

1. **Clips** (`capture/`): the real UI, filmed from the app's browser preview. Start it at the
   repository root (`bun run dev`, port 1420), then `bun run clips` (or `node
   capture/record-clips.mjs <name>...` for some). Each clip is a scenario in `record-clips.mjs`:
   Edge (headless) opens a preview page, a drawn pointer moves and clicks, and the frames are
   assembled into `public/clips/<name>.mp4` (60 fps) with the moments it marked in `<name>.json`.
   The page is filmed in slow motion (its clock and CSS animations run four times slower), so
   that every animation is caught at a smooth frame rate even at 1080p.
2. **Music** (`audio/compose-music.py`): an original track and the sound effects, synthesized
   with numpy and scipy: no sample, nothing to license. `bun run music` writes
   `public/audio/*.wav`. It is 120 BPM: one beat is 15 frames.
3. **Edit** (`src/`): Remotion cuts the clips to the beat, moves the camera, and adds the
   captions, the genie scene and the sounds.

`capture/contact-sheet.py <clip> <seconds,...>` and `capture/peek.mjs "<query>"` help plan a
scenario: frames of a clip, or screenshots of preview pages, in `out/`.

## Layout

- `src/beat.ts`: the music's grid. The scenes must land on its parts (`root.tsx` checks it).
- `src/root.tsx`: the order of the scenes and the two compositions (`Presentation`, `Teaser`).
- `src/scenes/`: titles, notch, dock and Start, desktop widgets, status area, Settings, recap.
- `src/components/`: the clip shot (camera), captions, label pills, the genie (the same curve as
  `src-tauri/src/window_effects/genie.rs`), a terminal window, the pointer, sound cues.
- `public/`: the clips, the music, the app icon and `dock-rest.jpg` (the genie's stage). The clips
  and the music are not committed: `bun run clips` and `bun run music` make them again.

When the app's UI changes, film its clips again: the edit picks them up as they are, but check
the cuts in `bun run studio` (the marks of a clip move when its scenario changes).

Remotion is free for individuals and small teams; see its license before using it in a company.
