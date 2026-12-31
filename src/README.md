# Mic Relay source

Run `node build.cjs` from the repository root to rebuild the standalone game.

- `shell.html` and `style.css` define the screens and controls.
- `graphics.js` draws the avatars, icons and demo cover.
- `game.js` manages the lobby and singers.
- `edit.js` loads local songs, parses timed lyrics and assigns lines.
- `show.js` runs the song, captures the microphone and exports vocals. The backing plays through a separate path during both recording and optional replay.

The build embeds the included assets, credits and font licenses into `index.html`.
