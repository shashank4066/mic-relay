# Mic Relay

A local karaoke game for 2–8 friends sharing one screen. Play the included 44-second original demo, bring your own audio and lyrics, or search YouTube for any song when you start it with the optional local launcher. Runs offline after download, with no ads, tracking or uploads.

## Play

Open `index.html` in Chrome or Edge, or use the GitHub Pages site. To keep a copy for offline play, download the raw `index.html` file. It contains the game, original instrumental, artwork and fonts.

1. Enter each singer’s name. Use **Change song** to choose a song:
   - **YouTube** (only when the game is opened through the local launcher below): search by name or paste a video link, pick a result, and the audio and synced lyrics are fetched automatically. Songs are cached in `.cache/` and listed under **Recently loaded** next time. Only choose videos you’re allowed to use.
   - **My device**: pick one or more audio files from your device. Matching LRC files can be selected at the same time.
2. Choose **Lyrics & parts** to adjust timings and assign lines, including **Everyone** for choruses. Plain lyrics start evenly spaced. **Tap to sync** lets you mark each line while listening. Save an LRC file to keep timings and singer positions for another session.
3. Choose **Record live** to sing through the song in one take, **Record turns** to pass the microphone and retry each part, or **Practice** to play without a microphone.
4. In either recording mode, choose **Finish & listen** to stop partway through a song. In turn mode, you can also finish between singers. Your recording waits on the results screen until you press **Start listening**. Tick **Hear the song during replay** to add the backing track, and follow the highlighted **Who sang what** list to see each singer’s lines as they play.
5. **Save vocals WAV** downloads the microphone track only. Save before leaving the round. Reloading clears the recordings and the list of songs.

Use headphones so speakers don’t bleed into the mic. Browser microphone permission is required for recording. Uploaded songs, lyrics and microphone samples stay in memory on the current device. Recording supports tracks up to 15 minutes and 600 lyric lines.

### YouTube songs (optional local launcher)

The static page stays fully offline; YouTube search is enabled by the launcher in `server.cjs`, which serves the same `index.html` on `http://127.0.0.1:8787/` and adds a few local `/api/` endpoints. It needs:

- Node.js 18 or newer (no `npm install` required)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) on your `PATH`, kept up to date: `python -m pip install -U yt-dlp`

Run it from the repository folder:

```
node server.cjs
```

It opens the game in your browser. Pass `--port 9000` to change the port (the default 8787 moves up automatically if busy) or `--no-open` to skip opening the browser. You can also point `YTDLP` at a specific yt-dlp executable and `MIC_RELAY_CACHE` at another cache folder.

What the launcher does:

- **Search** YouTube by song name or pasted link and list results with thumbnails.
- **Download** the chosen video’s audio with yt-dlp to `.cache/youtube/` (git-ignored). Cached songs load instantly next time. Videos must be under 15 minutes and not live streams or premieres.
- **Lyrics** are looked up on [LRCLIB](https://lrclib.net) and filled in when a good match is found. Synced lyrics are preferred; plain lyrics start evenly spaced. You can still edit or replace them.
- YouTube songs behave exactly like local files: preview, lyrics editor, live/turn recording, practice and WAV export all work.

The launcher only listens on `127.0.0.1`, and only makes network requests to YouTube and LRCLIB when you search for a song. Cached audio stays on your machine until you delete `.cache/`. Downloading copyrighted music may be restricted in your country; only download content you have the right to use.

## Development

The static `index.html` is generated from `src/`. With Node.js installed, run `node build.cjs` in the repository root after changing the sources. No packages or service credentials are required. Commit the regenerated page along with the changes to deploy from the root of the main branch through GitHub Pages. `server.cjs` has no dependencies outside Node.js and is not needed for the static site.

## Credits

“Windows Down” is an original demo with a backing track made with Sound. The illustration was made with ImageGen. Lilita One and Nunito are distributed under the SIL Open Font License. Their notices are included in `src/lilitaone.txt`, `src/nunito.txt` and the standalone page.
