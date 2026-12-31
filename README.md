# Mic Relay

A local karaoke game for 2–8 friends sharing one screen. Play the included 44-second original demo or bring your own audio and lyrics. Runs offline after download, with no ads, tracking or uploads.

## Play

Open `index.html` in Chrome or Edge, or use the GitHub Pages site. To keep a copy for offline play, download the raw `index.html` file. It contains the game, original instrumental, artwork and fonts.

1. Enter each singer’s name. Use **Change song** to pick one or more audio files from your device. Matching LRC files can be selected at the same time. Only choose audio you’re allowed to use.
2. Choose **Lyrics & parts** to adjust timings and assign lines, including **Everyone** for choruses. Plain lyrics start evenly spaced. **Tap to sync** lets you mark each line while listening. Save an LRC file to keep timings and singer positions for another session.
3. Choose **Record live** to sing through the song in one take, **Record turns** to pass the microphone and retry each part, or **Practice** to play without a microphone.
4. In either recording mode, choose **Finish & listen** to stop partway through a song. In turn mode, you can also finish between singers. Your recording plays back on the results screen. Enable the backing track there if you want to hear the two together.
5. **Save vocals WAV** downloads the microphone track only. Save before leaving the round. Reloading clears the recordings and the list of songs.

Use headphones so speakers don’t bleed into the mic. Browser microphone permission is required for recording. Uploaded songs, lyrics and microphone samples stay in memory on the current device. The game does not send them to a server. Recording supports tracks up to 15 minutes and 600 lyric lines.

## Development

The static `index.html` is generated from `src/`. With Node.js installed, run `node build.cjs` in the repository root after changing the sources. No packages or service credentials are required. Commit the regenerated page along with the changes to deploy from the root of the main branch through GitHub Pages.

## Credits

“Windows Down” is an original demo with a backing track made with Sound. The illustration was made with ImageGen. Lilita One and Nunito are distributed under the SIL Open Font License. Their notices are included in `src/lilitaone.txt`, `src/nunito.txt` and the standalone page.
