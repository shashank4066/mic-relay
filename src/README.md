# Mic Relay source

Run `node build.cjs` from the repository root to rebuild the standalone game.

- `shell.html` and `style.css` define the screens and controls.
- `graphics.js` draws the avatars, icons and demo cover.
- `game.js` manages the lobby and singers.
- `youtube.js` adds the optional YouTube song picker and karaoke vocal-removal client. It talks to the local endpoints provided by `server.cjs` (`/api/status`, `/api/youtube/search`, `/api/youtube/audio/:id`, `/api/thumb/:id`, `/api/lyrics`, `/api/separate`, `/api/separate/status/:jobId`, `/api/separate/result/:key`) and falls back to a notice when the page is served without the launcher.
- `edit.js` loads local files and YouTube songs, optionally swaps in the separated karaoke backing, parses timed lyrics and assigns lines.
- `show.js` runs the song, captures the microphone and exports vocals. The backing plays through a separate path during both recording and optional replay. For karaoke songs it also mixes recorded voices with the instrumental into a stereo WAV.

The build embeds the included assets, credits and font licenses into `index.html`.

`server.cjs` (repository root) is the optional local launcher: it serves `index.html` plus the YouTube/LRCLIB/karaoke endpoints, uses `yt-dlp` for search fallback and audio downloads, runs `audio-separator` from a cached `.cache/venv/` for vocal removal, and caches audio, instrumentals and models in `.cache/`.
