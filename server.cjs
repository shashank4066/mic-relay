#!/usr/bin/env node
"use strict";
/*
 * Mic Relay local launcher.
 *
 * Serves the standalone game and adds optional YouTube song support:
 *   - search YouTube (or resolve a pasted link)
 *   - download the chosen song's audio with yt-dlp into .cache/
 *   - look up synced lyrics on LRCLIB
 *   - separate vocals from the music to make a karaoke backing track
 *
 * Requirements: Node.js 18+ and an up-to-date yt-dlp on your PATH
 * (python -m pip install -U yt-dlp). Vocal removal also needs Python 3.10+;
 * its audio-separator tool is installed into .cache/venv on first use.
 * Only download content you have the right to use.
 */

const http = require("node:http");
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomUUID, createHash } = require("node:crypto");

const ROOT = __dirname;
const CACHE_DIR = process.env.MIC_RELAY_CACHE
  ? path.resolve(process.env.MIC_RELAY_CACHE)
  : path.join(ROOT, ".cache");
const AUDIO_DIR = path.join(CACHE_DIR, "youtube");
const META_DIR = path.join(CACHE_DIR, "meta");
const THUMB_DIR = path.join(CACHE_DIR, "thumbs");
const INST_DIR = path.join(CACHE_DIR, "instrumental");
const WORK_DIR = path.join(CACHE_DIR, "work");
const UPLOAD_DIR = path.join(CACHE_DIR, "uploads");
const MODEL_DIR = path.join(CACHE_DIR, "models");
const VENV_DIR = path.join(CACHE_DIR, "venv");

const MAX_SONG_SECONDS = 900; // matches the game's 15-minute recording limit
const MIN_YTDLP_VERSION = "2026.12.12";
const LRCLIB_UA = "MicRelay/1.0 (local karaoke game; https://github.com/shashank4066/mic-relay)";
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const SEP_MODEL = process.env.MIC_RELAY_SEP_MODEL || "UVR-MDX-NET-Inst_HQ_4.onnx";
const SEPARATE_TIMEOUT = 20 * 60 * 1000;
const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;
const UPLOAD_RESULT_TTL = 60 * 60 * 1000;
const AUDIO_EXTS = new Set([".mp3", ".wav", ".m4a", ".mp4", ".aac", ".ogg", ".oga", ".opus", ".webm", ".flac", ".m4b", ".wma", ".aiff", ".aif"]);

const AUDIO_TYPES = {
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
  ".weba": "audio/webm",
  ".opus": "audio/ogg",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav"
};

for (const dir of [AUDIO_DIR, META_DIR, THUMB_DIR, INST_DIR, WORK_DIR, UPLOAD_DIR, MODEL_DIR]) fs.mkdirSync(dir, { recursive: true });

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (status, message) => new HttpError(status, message);

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function sendText(res, status, text, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(text);
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

function formatViews(count) {
  const n = Number(count);
  if (!Number.isFinite(n)) return "";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B views`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M views`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K views`;
  return `${n} views`;
}

function versionParts(v) {
  return String(v).split(/[.\s-]/).map(part => parseInt(part, 10) || 0);
}
function versionOlder(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0;
  }
  return false;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ */
/* yt-dlp                                                              */
/* ------------------------------------------------------------------ */

let ytdlp = null;

function spawnCapture(cmd, args, { timeout = 30000, maxBuffer = 8 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = "", stderr = "", size = 0, settled = false;
    const finish = (error, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(Object.assign(error, { stdout, stderr, code }));
      else resolve({ stdout, stderr, code });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish(new Error(`Timed out after ${Math.round(timeout / 1000)}s`));
    }, timeout);
    const collect = (chunk, which) => {
      size += chunk.length;
      if (size > maxBuffer) {
        try { child.kill(); } catch { /* ignore */ }
        finish(new Error("Output too large"));
        return;
      }
      if (which === "out") stdout += chunk.toString("utf8");
      else stderr += chunk.toString("utf8");
    };
    child.stdout.on("data", chunk => collect(chunk, "out"));
    child.stderr.on("data", chunk => collect(chunk, "err"));
    child.on("error", error => finish(error));
    child.on("close", code => finish(code === 0 ? null : new Error(`Exited with code ${code}`), code));
  });
}

async function probeYtdlp() {
  const candidates = [];
  if (process.env.YTDLP) candidates.push({ cmd: process.env.YTDLP, pre: [] });
  candidates.push({ cmd: "yt-dlp", pre: [] });
  candidates.push({ cmd: "python", pre: ["-m", "yt_dlp"] });
  candidates.push({ cmd: "py", pre: ["-m", "yt_dlp"] });
  for (const candidate of candidates) {
    try {
      const { stdout } = await spawnCapture(candidate.cmd, [...candidate.pre, "--version"], { timeout: 6000, maxBuffer: 65536 });
      const version = stdout.trim().split(/\r?\n/).pop().trim();
      if (!/^\d{4}\.\d{1,2}\.\d{1,2}/.test(version)) continue;
      const help = await spawnCapture(candidate.cmd, [...candidate.pre, "--help"], { timeout: 8000, maxBuffer: 4 * 1024 * 1024 }).catch(() => ({ stdout: "" }));
      ytdlp = {
        ...candidate,
        version,
        jsRuntime: help.stdout.includes("--js-runtimes"),
        remoteComponents: help.stdout.includes("--remote-components"),
        outdated: versionOlder(version, MIN_YTDLP_VERSION)
      };
      return ytdlp;
    } catch { /* try the next candidate */ }
  }
  ytdlp = null;
  return null;
}

function ytdlpBaseArgs() {
  const args = ["--no-warnings", "--no-playlist", "--no-progress"];
  // Help yt-dlp solve YouTube's JavaScript challenges using the Node.js running this server.
  if (ytdlp.jsRuntime) args.push("--js-runtimes", "node:" + process.execPath);
  if (ytdlp.remoteComponents) args.push("--remote-components", "ejs:github");
  return args;
}

function ensureYtdlp() {
  if (!ytdlp) {
    throw bad(503, "yt-dlp was not found. Install it with \"python -m pip install -U yt-dlp\", then restart the launcher.");
  }
}

async function runYtdlp(args, options = {}) {
  ensureYtdlp();
  const extra = [...ytdlp.pre, ...ytdlpBaseArgs(), ...args];
  const result = await spawnCapture(ytdlp.cmd, extra, options);
  return { ...result, output: result.stdout + "\n" + result.stderr };
}

function explainYtdlpFailure(error, extra = "") {
  const text = `${error.stderr || ""}\n${error.stdout || ""}\n${error.message || ""}\n${extra}`;
  const updateHint = "Update yt-dlp with \"python -m pip install -U yt-dlp\" and try again.";
  if (/Sign in to confirm|not a bot|cookies/i.test(text)) {
    return bad(502, `YouTube asked to verify this request. Try another video, or update yt-dlp with "python -m pip install -U yt-dlp".`);
  }
  if (/403|Forbidden|unable to download video data|Requested format is not available|Signature solving failed|n challenge solving failed|SABR|PO Token/i.test(text)) {
    return bad(502, `YouTube refused the audio download. ${updateHint}`);
  }
  if (/Video unavailable|This video is unavailable|has been removed|Private video|members-only|account associated/i.test(text)) {
    return bad(422, "This video is unavailable or private.");
  }
  if (/age|confirm your age/i.test(text)) {
    return bad(422, "This video is age-restricted and cannot be loaded.");
  }
  if (/Unsupported URL|not a valid URL|Incomplete YouTube ID/i.test(text)) {
    return bad(422, "That link is not a playable YouTube video.");
  }
  if (/live event|is_live|live stream/i.test(text)) {
    return bad(422, "Live streams and premieres cannot be loaded.");
  }
  const line = text.split(/\r?\n/).map(s => s.trim()).findLast(s => /^ERROR:/i.test(s)) || "";
  const detail = line.replace(/^ERROR:\s*/i, "").slice(0, 240);
  return bad(502, detail ? `yt-dlp could not load this video: ${detail}` : `yt-dlp could not load this video. ${updateHint}`);
}

/* ------------------------------------------------------------------ */
/* YouTube search                                                      */
/* ------------------------------------------------------------------ */

function extractJsonObject(text, start) {
  // Walk a JSON object starting at text[start] === "{" while respecting strings.
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") { inString = true; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function parseInitialData(html) {
  for (const marker of ["var ytInitialData = ", "ytInitialData = ", "\"ytInitialData\"] = "]) {
    const at = html.indexOf(marker);
    if (at < 0) continue;
    const brace = html.indexOf("{", at + marker.length);
    if (brace < 0) continue;
    const json = extractJsonObject(html, brace);
    if (!json) continue;
    try { return JSON.parse(json); } catch { /* try the next marker */ }
  }
  return null;
}

function parseClock(text) {
  const parts = String(text || "").trim().split(":").map(Number);
  if (!parts.length || parts.some(n => !Number.isFinite(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function parseYoutubeSearchHtml(html, limit = 12) {
  const data = parseInitialData(html);
  if (!data) return [];
  const results = [], seen = new Set();
  const walk = node => {
    if (!node || typeof node !== "object" || results.length >= limit) return;
    if (node.videoRenderer) {
      const v = node.videoRenderer;
      const id = v.videoId;
      const clock = v.lengthText?.simpleText || "";
      const duration = parseClock(clock);
      if (YT_ID.test(id || "") && duration > 0 && !v.upcomingEventData && !seen.has(id)) {
        seen.add(id);
        const title = v.title?.runs?.map(r => r.text).join("") || v.title?.simpleText || "";
        const uploader = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || "";
        const views = v.viewCountText?.simpleText || v.shortViewCountText?.simpleText || "";
        results.push({
          id,
          title: title.trim() || "Untitled video",
          uploader: uploader.trim(),
          duration,
          durationText: formatDuration(duration),
          views: views.replace(/^No views$/i, "").trim(),
          thumb: `api/thumb/${id}`
        });
      }
      return;
    }
    for (const key of Object.keys(node)) walk(node[key]);
  };
  walk(data);
  return results;
}

async function searchYoutubeHtml(query) {
  const response = await fetch("https://www.youtube.com/results?search_query=" + encodeURIComponent(query) + "&hl=en&gl=US", {
    headers: {
      "Accept": "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Cookie": "CONSENT=YES+cb; SOCS=CAI"
    },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`YouTube search returned ${response.status}`);
  return parseYoutubeSearchHtml(await response.text());
}

async function searchYoutubeYtdlp(query) {
  const { stdout } = await runYtdlp(["--flat-playlist", "--dump-single-json", "--skip-download", "ytsearch12:" + query], {
    timeout: 30000,
    maxBuffer: 32 * 1024 * 1024
  });
  const data = JSON.parse(stdout);
  return (data.entries || [])
    .filter(entry => entry && YT_ID.test(entry.id || ""))
    .map(entry => {
      const duration = Math.round(Number(entry.duration) || 0);
      return {
        id: entry.id,
        title: entry.title || "Untitled video",
        uploader: entry.channel || entry.uploader || "",
        duration,
        durationText: formatDuration(duration),
        views: formatViews(entry.view_count),
        thumb: `api/thumb/${entry.id}`
      };
    })
    .filter(entry => entry.duration > 0)
    .slice(0, 12);
}

async function searchYoutube(query) {
  const q = String(query || "").trim().slice(0, 200);
  if (!q) throw bad(400, "Type a song name to search for.");
  let results = [];
  try { results = await searchYoutubeHtml(q); } catch { /* fall back to yt-dlp below */ }
  if (!results.length && ytdlp) {
    try { results = await searchYoutubeYtdlp(q); } catch { /* handled below */ }
  }
  if (!results.length) throw bad(502, "YouTube search failed. Check your internet connection and try again.");
  return results;
}

async function resolveVideo(id) {
  ensureYtdlp();
  let parsed;
  try {
    const { stdout } = await runYtdlp(["--dump-single-json", "--skip-download", "https://www.youtube.com/watch?v=" + id], {
      timeout: 40000,
      maxBuffer: 64 * 1024 * 1024
    });
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw explainYtdlpFailure(error);
  }
  if (parsed.is_live || parsed.live_status === "is_live" || parsed.live_status === "is_upcoming") {
    throw bad(422, "Live streams and premieres cannot be loaded.");
  }
  const duration = Math.round(Number(parsed.duration) || 0);
  return {
    id: parsed.id || id,
    title: (parsed.title || "Untitled video").trim(),
    uploader: parsed.uploader || parsed.channel || "",
    duration,
    durationText: formatDuration(duration),
    views: formatViews(parsed.view_count),
    thumb: `api/thumb/${id}`
  };
}

/* ------------------------------------------------------------------ */
/* Audio download + cache                                              */
/* ------------------------------------------------------------------ */

const audioJobs = new Map();

function metaPath(id) { return path.join(META_DIR, id + ".json"); }

async function findAudioFile(id) {
  const names = await fsp.readdir(AUDIO_DIR).catch(() => []);
  const match = names.find(name => name.startsWith(id + ".") && AUDIO_TYPES[path.extname(name).toLowerCase()]);
  return match ? path.join(AUDIO_DIR, match) : null;
}

async function removeAudioFiles(id) {
  const names = await fsp.readdir(AUDIO_DIR).catch(() => []);
  await Promise.all(names.filter(name => name.startsWith(id + ".")).map(name => fsp.unlink(path.join(AUDIO_DIR, name)).catch(() => {})));
}

async function cachedAudio(id) {
  try {
    const meta = JSON.parse(await fsp.readFile(metaPath(id), "utf8"));
    const file = await findAudioFile(id);
    if (file && meta && meta.id === id) return { meta, file };
  } catch { /* not cached yet */ }
  return null;
}

function publicSong(meta) {
  return {
    id: meta.id,
    title: meta.title || "YouTube song",
    uploader: meta.uploader || "",
    duration: Math.round(Number(meta.duration) || 0),
    durationText: formatDuration(meta.duration),
    thumb: `api/thumb/${meta.id}`
  };
}

async function downloadAudio(id) {
  ensureYtdlp();
  const template = path.join(AUDIO_DIR, id + ".%(ext)s");
  let output = "";
  try {
    const result = await runYtdlp([
      "--write-info-json",
      "--no-overwrites",
      "-f", "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio",
      "--match-filter", `duration <= ${MAX_SONG_SECONDS} & !is_live`,
      "-o", template,
      "https://www.youtube.com/watch?v=" + id
    ], { timeout: 240000, maxBuffer: 16 * 1024 * 1024 });
    output = result.output;
  } catch (error) {
    await removeAudioFiles(id);
    throw explainYtdlpFailure(error);
  }
  const file = await findAudioFile(id);
  const infoFile = path.join(AUDIO_DIR, id + ".info.json");
  let info = null;
  try { info = JSON.parse(await fsp.readFile(infoFile, "utf8")); } catch { /* optional */ }
  if (!file) {
    await removeAudioFiles(id);
    if (/does not pass filter|duration/i.test(output)) {
      throw bad(422, `Only songs up to ${MAX_SONG_SECONDS / 60} minutes long can be loaded.`);
    }
    if (/does not pass filter|live/i.test(output)) {
      throw bad(422, "Live streams cannot be loaded.");
    }
    throw bad(422, "This video cannot be loaded as a song. It may be live, too long or have no audio.");
  }
  if (info && info.duration && Number(info.duration) > MAX_SONG_SECONDS) {
    await removeAudioFiles(id);
    throw bad(422, `Only songs up to ${MAX_SONG_SECONDS / 60} minutes long can be loaded.`);
  }
  const stat = await fsp.stat(file);
  const meta = {
    id,
    title: (info?.title || id).trim(),
    uploader: info?.uploader || info?.channel || "",
    duration: Math.round(Number(info?.duration) || 0),
    addedAt: Date.now(),
    fileName: path.basename(file),
    size: stat.size,
    thumbnailUrl: info?.thumbnail || ""
  };
  await fsp.writeFile(metaPath(id), JSON.stringify(meta));
  if (info) await fsp.unlink(infoFile).catch(() => {});
  return { meta, file };
}

function ensureAudio(id) {
  if (!YT_ID.test(id)) return Promise.reject(bad(400, "Invalid YouTube video id."));
  if (audioJobs.has(id)) return audioJobs.get(id);
  const job = (async () => {
    const cached = await cachedAudio(id);
    if (cached) return cached;
    return downloadAudio(id);
  })().finally(() => audioJobs.delete(id));
  audioJobs.set(id, job);
  return job;
}

async function listRecent() {
  const names = (await fsp.readdir(META_DIR).catch(() => [])).filter(name => name.endsWith(".json"));
  const songs = [];
  for (const name of names) {
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(META_DIR, name), "utf8"));
      if (!meta || !YT_ID.test(meta.id || "")) continue;
      const file = await findAudioFile(meta.id);
      if (!file) continue;
      songs.push({ ...publicSong(meta), addedAt: Number(meta.addedAt) || 0 });
    } catch { /* skip unreadable entries */ }
  }
  songs.sort((a, b) => b.addedAt - a.addedAt);
  return songs.slice(0, 12).map(({ addedAt, ...song }) => song);
}

async function serveAudio(req, res, id) {
  let loaded;
  try {
    loaded = await ensureAudio(id);
  } catch (error) {
    return sendJson(res, error.status || 502, { error: error.message || "Could not fetch this song." });
  }
  let stat;
  try { stat = await fsp.stat(loaded.file); } catch { return sendJson(res, 500, { error: "The cached audio file is missing." }); }
  const type = AUDIO_TYPES[path.extname(loaded.file).toLowerCase()] || "application/octet-stream";
  const headers = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(id + path.extname(loaded.file))}`
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || "").trim());
  if (range) {
    let start = range[1] === "" ? NaN : Number(range[1]);
    let end = range[2] === "" ? NaN : Number(range[2]);
    if (Number.isNaN(start) && Number.isNaN(end)) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    if (Number.isNaN(start)) { start = Math.max(0, stat.size - end); end = stat.size - 1; }
    else if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(loaded.file, { start, end }).on("error", () => res.destroy()).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, "Content-Length": stat.size });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(loaded.file).on("error", () => res.destroy()).pipe(res);
}

/* ------------------------------------------------------------------ */
/* Thumbnails                                                          */
/* ------------------------------------------------------------------ */

const thumbJobs = new Map();

async function fetchThumb(id) {
  const file = path.join(THUMB_DIR, id + ".jpg");
  try { return await fsp.readFile(file); } catch { /* fetch below */ }
  if (thumbJobs.has(id)) return thumbJobs.get(id);
  const job = (async () => {
    for (const name of ["mqdefault", "hqdefault"]) {
      try {
        const response = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) continue;
        const type = response.headers.get("content-type") || "";
        if (!/image\//i.test(type)) continue;
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > 2 * 1024 * 1024 || buffer.length < 100) continue;
        await fsp.writeFile(file, buffer).catch(() => {});
        return buffer;
      } catch { /* try the next size */ }
    }
    throw bad(404, "Thumbnail unavailable.");
  })().finally(() => thumbJobs.delete(id));
  thumbJobs.set(id, job);
  return job;
}

async function serveThumb(req, res, id) {
  if (!YT_ID.test(id)) return sendJson(res, 400, { error: "Invalid video id." });
  try {
    const buffer = await fetchThumb(id);
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": buffer.length,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(req.method === "HEAD" ? undefined : buffer);
  } catch (error) {
    sendJson(res, error.status || 404, { error: error.message || "Thumbnail unavailable." });
  }
}

/* ------------------------------------------------------------------ */
/* Lyrics (LRCLIB)                                                     */
/* ------------------------------------------------------------------ */

const LYRIC_STOPWORDS = new Set([
  "official", "video", "music", "lyric", "lyrics", "audio", "hd", "hdr", "4k", "8k", "remaster", "remastered",
  "visualizer", "visualiser", "mv", "m", "v", "full", "song", "from", "the", "movie", "film", "with", "explicit",
  "clean", "version", "edit", "radio", "extended", "original", "feat", "ft", "featuring", "prod", "by", "and",
  "video", "color", "coded", "eng", "sub", "subtitles", "subtitled", "clip", "live", "performance", "acoustic",
  "cover", "remix", "ost", "soundtrack", "series", "a", "an", "of", "in", "on", "to", "for"
]);
const LYRIC_NOISE = /official|lyric|audio|video|visuali[sz]er|remaster|\b4k\b|\b8k\b|\bhd\b|\bhdr\b|\bmv\b|m\/v|full|color\s*coded|\bsub\b|subtitle|explicit|clean|\bclip\b|live|performance|acoustic|cover|remix|extended|\bversion\b|\bedit\b|radio|movie|film|series|original|soundtrack|\bost\b|from\b/i;

function normLyricText(value) {
  return String(value || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ").replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
}

function lyricTokens(value) {
  return normLyricText(value).split(" ").filter(word => word.length > 1 && !LYRIC_STOPWORDS.has(word));
}

function cleanTrackTitle(title) {
  let text = String(title || "");
  text = text.replace(/[\(\[]([^\)\]]*)[\)\]]/g, (whole, inner) => LYRIC_NOISE.test(inner) ? " " : whole);
  text = text.replace(/\s*[|｜]\s*.*$/, " ");
  text = text.replace(/\s+[-–—]\s*(?:official|lyric|audio|video|visuali[sz]er|hd|4k|remaster)[^-–—]*$/i, " ");
  return text.replace(/\s{2,}/g, " ").replace(/^[\s\-–—_|,.]+|[\s\-–—_|,.]+$/g, "").trim();
}

function cleanArtistName(artist) {
  return String(artist || "").replace(/\s*-\s*Topic\s*$/i, "").replace(/\bVEVO\b/gi, " ").replace(/\bOfficial\b/gi, " ")
    .replace(/\s{2,}/g, " ").trim();
}

async function lrclibSearch(params) {
  const response = await fetch("https://lrclib.net/api/search?" + params.toString(), {
    headers: { "Accept": "application/json", "User-Agent": LRCLIB_UA },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw bad(502, `Lyrics lookup failed (LRCLIB returned ${response.status}).`);
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

async function findLyrics({ title, artist, duration }) {
  title = String(title || "").trim();
  artist = String(artist || "").trim().slice(0, 120);
  if (!title && !artist) return { found: false };
  const ytDuration = Number(duration) > 0 ? Number(duration) : 0;

  // YouTube titles are noisy. Split on pipes, strip bracketed noise, then try a few
  // short queries in parallel batches. LRCLIB's q= matches every word, so dropping
  // filler words such as "official" and "full song" matters a lot.
  const segments = title.split(/\s*[|｜]\s*/).map(part => part.trim()).filter(Boolean);
  const mainSegment = segments[0] || title;
  const extraSegments = segments.slice(1).filter(Boolean);
  const clean = cleanTrackTitle(mainSegment);
  const cleanArtist = cleanArtistName(artist);
  const dash = clean.match(/^(.{2,60}?)\s+[-–—]\s+(.{2,140})$/);
  const left = dash ? dash[1].trim() : "";
  const right = dash ? dash[2].trim() : "";
  const words = text => lyricTokens(text).join(" ");

  const contextTokens = new Set(lyricTokens([title, artist, clean, ...segments].join(" ")));
  const artistTokens = new Set([
    ...lyricTokens(cleanArtist),
    ...extraSegments.flatMap(part => lyricTokens(part)),
    ...(dash ? lyricTokens(left) : [])
  ]);

  const querySets = [];
  const addSet = params => {
    const sp = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      const cleaned = String(value || "").replace(/\s+/g, " ").trim();
      if (cleaned) sp.set(key, cleaned);
    }
    const key = sp.toString();
    if (key && !querySets.some(set => set.key === key)) querySets.push({ key, params: sp });
  };

  addSet({ q: words(clean) });
  if (dash) {
    addSet({ track_name: right, artist_name: left });
    addSet({ track_name: right, artist_name: cleanArtist });
  }
  for (const segment of extraSegments.slice(0, 3)) {
    if (dash) addSet({ track_name: left, artist_name: segment });
    addSet({ q: [dash ? words(left) : words(clean), words(segment)].filter(Boolean).join(" ") });
  }
  addSet({ track_name: clean, artist_name: cleanArtist });
  addSet({ q: words(cleanArtist) + " " + words(clean) });
  if (dash) addSet({ q: words(left) });
  addSet({ q: words(title) });
  const queries = querySets.slice(0, 10);

  const scored = new Map();
  const consider = rows => {
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const synced = typeof row.syncedLyrics === "string" && row.syncedLyrics.trim();
      const plain = typeof row.plainLyrics === "string" && row.plainLyrics.trim();
      if (!synced && !plain) continue;
      const key = row.id != null ? String(row.id) : `${row.trackName}|${row.artistName}|${row.duration}`;
      const trackTokens = lyricTokens(row.trackName || "");
      const overlapTokens = trackTokens.filter(token => contextTokens.has(token)).length;
      const titleFraction = trackTokens.length ? overlapTokens / trackTokens.length : 0;
      const rowArtistTokens = lyricTokens(row.artistName || "");
      const artistOverlap = rowArtistTokens.filter(token => artistTokens.has(token)).length;
      const artistFraction = rowArtistTokens.length ? artistOverlap / rowArtistTokens.length : 0;
      const diff = ytDuration && row.duration ? Math.abs(Number(row.duration) - ytDuration) : null;
      const relevant = overlapTokens > 0 || (diff !== null && diff <= 2 && artistOverlap > 0) || (!contextTokens.size && !artistTokens.size);
      if (!relevant) continue;
      let score = synced ? 60 : 25;
      score += titleFraction * 100 + artistFraction * 30;
      if (diff !== null) {
        if (diff <= 3) score += 60;
        else if (diff <= 8) score += 45;
        else if (diff <= 15) score += 25;
        else if (diff <= 30) score += 10;
        else if (diff > 60) score -= 40;
      }
      if (row.instrumental) score -= 30;
      const previous = scored.get(key);
      if (!previous || score > previous.score) scored.set(key, { row, score, synced: !!synced });
    }
  };

  // A synced match with a close duration and clear title overlap is as good as it gets.
  const CONFIDENCE = 210;
  for (let i = 0; i < queries.length; i += 3) {
    const results = await Promise.allSettled(queries.slice(i, i + 3).map(set => lrclibSearch(set.params)));
    if (results.every(result => result.status === "rejected")) {
      if (i === 0) throw results[0].reason;
      break;
    }
    for (const result of results) if (result.status === "fulfilled") consider(result.value);
    let top = 0;
    for (const entry of scored.values()) if (entry.score > top) top = entry.score;
    if (top >= CONFIDENCE) break;
  }

  let best = null;
  for (const entry of scored.values()) if (!best || entry.score > best.score) best = entry;
  if (!best) return { found: false };
  const c = best.row;
  return {
    found: true,
    synced: best.synced,
    lyrics: best.synced ? c.syncedLyrics : c.plainLyrics,
    trackName: c.trackName || "",
    artistName: c.artistName || "",
    duration: c.duration || 0,
    instrumental: !!c.instrumental
  };
}

/* ------------------------------------------------------------------ */
/* Vocal removal / karaoke backing                                     */
/* ------------------------------------------------------------------ */

const sepJobs = new Map();
const sepKeys = new Map();
let sepEnv = null;
let sepEnvPromise = null;
let sepChain = Promise.resolve();

function venvPaths() {
  const win = process.platform === "win32";
  const bin = path.join(VENV_DIR, win ? "Scripts" : "bin");
  return {
    python: path.join(bin, win ? "python.exe" : "python"),
    separator: path.join(bin, win ? "audio-separator.exe" : "audio-separator")
  };
}

function findInstrumental(key) {
  for (const ext of [".m4a", ".wav"]) {
    const file = path.join(INST_DIR, key + ext);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function separatorStatus() {
  const paths = venvPaths();
  return {
    available: true,
    installed: fs.existsSync(paths.separator) && fs.existsSync(paths.python),
    installing: !!sepEnvPromise,
    model: SEP_MODEL,
    modelDownloaded: fs.existsSync(path.join(MODEL_DIR, SEP_MODEL)),
    note: "Karaoke backing removes the original vocals with audio-separator. The first run installs the tool and model (one-time download)."
  };
}

function publicSepJob(job) {
  return {
    jobId: job.id,
    key: job.key,
    status: job.status,
    progress: job.status === "ready" ? 100 : Math.max(0, Math.min(100, Math.round(job.progress || 0))),
    message: job.message || "",
    error: job.error || "",
    url: job.status === "ready" ? "api/separate/result/" + job.key : ""
  };
}

function pruneSepJobs() {
  if (sepJobs.size < 80) return;
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, job] of sepJobs) {
    if ((job.status === "ready" || job.status === "error") && job.updatedAt < cutoff) {
      sepJobs.delete(id);
      if (sepKeys.get(job.key) === id) sepKeys.delete(job.key);
    }
  }
}

function enqueueSeparation(task) {
  const next = sepChain.then(task, task);
  sepChain = next.catch(() => {});
  return next;
}

function runStreaming(cmd, args, { env, timeout = 60000, maxBuffer = 32 * 1024 * 1024, onText } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = "", stderr = "", size = 0, settled = false, tail = "";
    const finish = (error, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(Object.assign(error, { stdout, stderr, code }));
      else resolve({ stdout, stderr, code });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish(new Error(`Timed out after ${Math.round(timeout / 1000)}s`));
    }, timeout);
    const collect = (chunk, which) => {
      size += chunk.length;
      if (size > maxBuffer) {
        try { child.kill(); } catch { /* ignore */ }
        finish(new Error("Output too large"));
        return;
      }
      const text = chunk.toString("utf8");
      if (which === "out") stdout += text;
      else stderr += text;
      if (onText) {
        tail = (tail + text).slice(-4096);
        onText(tail);
      }
    };
    child.stdout.on("data", chunk => collect(chunk, "out"));
    child.stderr.on("data", chunk => collect(chunk, "err"));
    child.on("error", error => finish(error));
    child.on("close", code => finish(code === 0 ? null : new Error(`Exited with code ${code}`), code));
  });
}

async function findPython() {
  const candidates = [];
  if (process.env.PYTHON) candidates.push({ cmd: process.env.PYTHON, pre: [] });
  if (process.platform === "win32") {
    candidates.push({ cmd: "python", pre: [] }, { cmd: "py", pre: ["-3"] }, { cmd: "python3", pre: [] });
  } else {
    candidates.push({ cmd: "python3", pre: [] }, { cmd: "python", pre: [] });
  }
  for (const candidate of candidates) {
    try {
      const { stdout, stderr } = await spawnCapture(candidate.cmd, [...candidate.pre, "--version"], { timeout: 8000, maxBuffer: 65536 });
      if (/Python\s+3\./i.test(stdout + stderr)) return candidate;
    } catch { /* try the next candidate */ }
  }
  return null;
}

async function findFfmpeg(venvPython) {
  const candidates = [];
  if (process.env.FFMPEG) candidates.push(process.env.FFMPEG);
  candidates.push("ffmpeg");
  for (const cmd of candidates) {
    try {
      const { stdout } = await spawnCapture(cmd, ["-version"], { timeout: 8000, maxBuffer: 256 * 1024 });
      if (/ffmpeg version/i.test(stdout)) return cmd;
    } catch { /* try the next candidate */ }
  }
  try {
    const { stdout } = await spawnCapture(venvPython, ["-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"], {
      timeout: 15000,
      maxBuffer: 65536
    });
    const exe = stdout.trim().split(/\r?\n/).pop();
    if (exe && fs.existsSync(exe)) return exe;
  } catch { /* handled below */ }
  throw bad(500, "ffmpeg was not found. Install ffmpeg (or let the vocal remover finish setting up) and try again.");
}

async function ensureSeparatorEnv(job) {
  if (sepEnv) return sepEnv;
  if (sepEnvPromise) return sepEnvPromise;
  sepEnvPromise = (async () => {
    const paths = venvPaths();
    let installed = false;
    if (fs.existsSync(paths.separator) && fs.existsSync(paths.python)) {
      try {
        const { stdout, stderr } = await spawnCapture(paths.separator, ["--version"], { timeout: 20000, maxBuffer: 256 * 1024 });
        installed = /audio-separator/i.test(stdout + stderr);
      } catch { /* install below */ }
    }
    if (!installed) {
      job.message = "Setting up the vocal remover (one-time download, about 5 minutes)…";
      job.updatedAt = Date.now();
      const base = await findPython();
      if (!base) {
        throw bad(500, "Vocal removal needs Python 3.10+ (with pip). Install Python, restart the launcher, or untick karaoke backing to load the original song.");
      }
      if (!fs.existsSync(paths.python)) {
        job.message = "Creating the vocal remover environment (one-time setup)…";
        try {
          await spawnCapture(base.cmd, [...base.pre, "-m", "venv", VENV_DIR], { timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
        } catch (error) {
          throw bad(500, "Could not create the Python environment for vocal removal. Make sure Python's venv module is available, or untick karaoke backing to load the original song.");
        }
      }
      job.message = "Installing the vocal remover (one-time download, about 5 minutes)…";
      job.updatedAt = Date.now();
      try {
        await spawnCapture(paths.python, [
          "-m", "pip", "install", "--disable-pip-version-check", "--no-input",
          "audio-separator[cpu]", "imageio-ffmpeg"
        ], { timeout: 15 * 60 * 1000, maxBuffer: 32 * 1024 * 1024 });
      } catch (error) {
        const lines = String(error.stderr || error.stdout || error.message || "").trim().split(/\r?\n/).filter(Boolean);
        const detail = lines.slice(-2).join(" ").slice(0, 200);
        throw bad(500, "Could not install the vocal remover automatically." + (detail ? " (" + detail + ")" : "") + " You can run \"python -m pip install audio-separator[cpu] imageio-ffmpeg\" and restart the launcher, or untick karaoke backing.");
      }
      if (!fs.existsSync(paths.separator)) throw bad(500, "The vocal remover installed but audio-separator was not found. Untick karaoke backing to load the original song.");
    }
    const ffmpeg = await findFfmpeg(paths.python);
    return { python: paths.python, separator: paths.separator, ffmpeg };
  })().then(env => {
    sepEnv = env;
    sepEnvPromise = null;
    return env;
  }, error => {
    sepEnvPromise = null;
    throw error;
  });
  return sepEnvPromise;
}

function parseSeparatorProgress(tail) {
  // Only count iteration bars (e.g. "42%|####| 21/49 [00:28<00:35, 1.3s/it]"),
  // not the byte-sized model download bars that precede them.
  const matches = [...String(tail || "").matchAll(/(\d{1,3})%\|[^|\r\n]*\|[^\r\n]*?(?:it\/s|s\/it)/g)];
  if (!matches.length) return null;
  return Math.max(0, Math.min(100, Number(matches.at(-1)[1])));
}

async function separateAudio(job, uploadPath) {
  job.status = "running";
  job.updatedAt = Date.now();
  const work = path.join(WORK_DIR, "sep-" + job.id);
  const inputWav = path.join(work, "input.wav");
  const outDir = path.join(work, "out");
  const outM4a = path.join(work, "instrumental.m4a");
  try {
    await fsp.mkdir(outDir, { recursive: true });
    job.message = "Preparing audio…";
    job.progress = 3;
    const env = await ensureSeparatorEnv(job);
    await runStreaming(env.ffmpeg, ["-y", "-v", "error", "-i", uploadPath, "-vn", "-ar", "44100", "-ac", "2", inputWav], {
      timeout: 5 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024
    });
    job.message = "Separating vocals from the music…";
    job.progress = 8;
    job.updatedAt = Date.now();
    try {
      await runStreaming(env.separator, [
        inputWav,
        "-m", SEP_MODEL,
        "--single_stem", "Instrumental",
        "--output_format", "WAV",
        "--output_dir", outDir
      ], {
        timeout: SEPARATE_TIMEOUT,
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, AUDIO_SEPARATOR_MODEL_DIR: MODEL_DIR },
        onText: tail => {
          const pct = parseSeparatorProgress(tail);
          if (pct !== null) {
            const next = Math.min(88, 8 + Math.round(pct * 0.8));
            if (next > job.progress || /^Downloading/.test(job.message)) {
              job.progress = Math.max(job.progress, next);
              job.message = `Separating vocals from the music… ${pct}%`;
              job.updatedAt = Date.now();
            }
          } else if (/iB\/s/.test(tail.slice(-600))) {
            if (!/^Downloading/.test(job.message)) {
              job.message = "Downloading the separation model (one-time)…";
              job.progress = Math.max(job.progress, 8);
              job.updatedAt = Date.now();
            }
          }
        }
      });
    } catch (error) {
      const detail = String(error.stderr || error.stdout || error.message || "").trim().split(/\r?\n/).filter(Boolean).slice(-2).join(" ").slice(0, 240);
      throw bad(500, "Vocal separation failed." + (detail ? " (" + detail + ")" : "") + " Untick karaoke backing to load the original song.");
    }
    const names = await fsp.readdir(outDir).catch(() => []);
    const wavs = names.filter(name => /\.wav$/i.test(name)).map(name => path.join(outDir, name));
    const wav = wavs.find(file => /instrumental/i.test(path.basename(file))) || wavs[0];
    if (!wav) throw bad(500, "Vocal separation finished without producing an instrumental track. Untick karaoke backing to load the original song.");
    job.message = "Saving karaoke backing…";
    job.progress = 92;
    job.updatedAt = Date.now();
    let finalFile = "";
    try {
      await runStreaming(env.ffmpeg, [
        "-y", "-v", "error", "-i", wav, "-vn", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outM4a
      ], { timeout: 5 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
      if (!(await fsp.stat(outM4a)).size) throw new Error("Empty encode");
      finalFile = path.join(INST_DIR, job.key + ".m4a");
      if (fs.existsSync(finalFile)) await fsp.unlink(outM4a).catch(() => {});
      else await fsp.rename(outM4a, finalFile);
    } catch {
      finalFile = path.join(INST_DIR, job.key + ".wav");
      if (!fs.existsSync(finalFile)) await fsp.copyFile(wav, finalFile);
    }
    job.progress = 100;
    job.status = "ready";
    job.message = "Karaoke backing ready";
    job.updatedAt = Date.now();
  } finally {
    await fsp.rm(uploadPath, { force: true }).catch(() => {});
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

function startSeparationJob(key, uploadPath) {
  const job = {
    id: randomUUID(),
    key,
    status: "queued",
    progress: 0,
    message: "Waiting for the vocal remover…",
    error: "",
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  sepJobs.set(job.id, job);
  sepKeys.set(key, job.id);
  pruneSepJobs();
  enqueueSeparation(async () => {
    try {
      await separateAudio(job, uploadPath);
    } catch (error) {
      job.status = "error";
      job.error = error instanceof HttpError ? error.message : "Vocal separation failed. Untick karaoke backing to load the original song.";
      job.message = job.error;
      job.updatedAt = Date.now();
      if (!(error instanceof HttpError)) console.error("[mic-relay] vocal separation failed:", error);
    }
  });
  return job;
}

async function readAudioUpload(req) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > MAX_UPLOAD_BYTES) throw bad(413, "That audio file is too large to separate (limit 120 MB).");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_UPLOAD_BYTES) throw bad(413, "That audio file is too large to separate (limit 120 MB).");
    chunks.push(chunk);
  }
  if (!size) throw bad(400, "No audio was uploaded for separation.");
  return Buffer.concat(chunks, size);
}

async function handleSeparateUpload(req, res) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: "That audio file is too large to separate (limit 120 MB)." });
  const body = await readAudioUpload(req);
  const fileHash = createHash("sha256").update(body).digest("hex");
  const key = createHash("sha256").update(SEP_MODEL + ":" + fileHash).digest("hex").slice(0, 32);
  if (findInstrumental(key)) {
    return sendJson(res, 200, {
      jobId: "", key, status: "ready", progress: 100,
      message: "Karaoke backing ready", error: "", url: "api/separate/result/" + key
    });
  }
  const existingId = sepKeys.get(key);
  const existing = existingId ? sepJobs.get(existingId) : null;
  if (existing && (existing.status === "queued" || existing.status === "running")) {
    return sendJson(res, 200, publicSepJob(existing));
  }
  const uploadPath = path.join(WORK_DIR, "upload-" + randomUUID() + ".bin");
  await fsp.writeFile(uploadPath, body);
  const job = startSeparationJob(key, uploadPath);
  return sendJson(res, 200, publicSepJob(job));
}

async function serveInstrumental(req, res, key) {
  const file = findInstrumental(key);
  if (!file) return sendJson(res, 404, { error: "That karaoke backing is not ready yet." });
  let stat;
  try { stat = await fsp.stat(file); } catch { return sendJson(res, 404, { error: "That karaoke backing is missing." }); }
  const ext = path.extname(file).toLowerCase();
  const type = ext === ".m4a" ? "audio/mp4" : "audio/wav";
  const headers = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent("karaoke-" + key + ext)}`
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || "").trim());
  if (range) {
    let start = range[1] === "" ? NaN : Number(range[1]);
    let end = range[2] === "" ? NaN : Number(range[2]);
    if (Number.isNaN(start) && Number.isNaN(end)) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    if (Number.isNaN(start)) { start = Math.max(0, stat.size - end); end = stat.size - 1; }
    else if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, "Content-Length": stat.size });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

async function cleanupWorkDir() {
  for (const name of await fsp.readdir(WORK_DIR).catch(() => [])) {
    await fsp.rm(path.join(WORK_DIR, name), { recursive: true, force: true }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* HTTP server                                                         */
/* ------------------------------------------------------------------ */

async function handleApi(req, res, url) {
  const route = url.pathname;
  if (route === "/api/status" && req.method === "GET") {
    return sendJson(res, 200, {
      ok: true,
      app: "mic-relay",
      node: process.version,
      ytdlp: ytdlp
        ? {
            available: true,
            version: ytdlp.version,
            command: [ytdlp.cmd, ...ytdlp.pre].join(" "),
            outdated: ytdlp.outdated,
            minVersion: MIN_YTDLP_VERSION,
            note: ytdlp.outdated
              ? `yt-dlp ${ytdlp.version} is older than ${MIN_YTDLP_VERSION} and YouTube downloads may fail. Update it with "python -m pip install -U yt-dlp".`
              : ""
          }
        : { available: false, note: "yt-dlp was not found. Install it with \"python -m pip install -U yt-dlp\" and restart the launcher." },
      separator: separatorStatus()
    });
  }

  if (route === "/api/separate" && req.method === "POST") {
    return await handleSeparateUpload(req, res);
  }

  const sepStatusMatch = route.match(/^\/api\/separate\/status\/([^/]+)$/);
  if (sepStatusMatch && req.method === "GET") {
    const job = sepJobs.get(sepStatusMatch[1]);
    if (!job) return sendJson(res, 404, { error: "That vocal separation job was not found. Try loading the song again." });
    return sendJson(res, 200, publicSepJob(job));
  }

  const sepResultMatch = route.match(/^\/api\/separate\/result\/([a-f0-9]{32})$/);
  if (sepResultMatch && (req.method === "GET" || req.method === "HEAD")) {
    return await serveInstrumental(req, res, sepResultMatch[1]);
  }

  if (route === "/api/youtube/search" && req.method === "GET") {
    const query = url.searchParams.get("q") || "";
    const results = await searchYoutube(query);
    return sendJson(res, 200, { results });
  }

  if (route === "/api/youtube/info" && req.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!YT_ID.test(id)) throw bad(400, "That does not look like a YouTube video link.");
    const result = await resolveVideo(id);
    return sendJson(res, 200, { result });
  }

  if (route === "/api/youtube/recent" && req.method === "GET") {
    return sendJson(res, 200, { results: await listRecent() });
  }

  const audioMatch = route.match(/^\/api\/youtube\/audio\/([^/]+)$/);
  if (audioMatch && (req.method === "GET" || req.method === "HEAD")) {
    if (!YT_ID.test(audioMatch[1])) return sendJson(res, 400, { error: "Invalid YouTube video id." });
    return serveAudio(req, res, audioMatch[1]);
  }

  if (route === "/api/lyrics" && req.method === "GET") {
    const params = url.searchParams;
    let title = params.get("title") || "";
    let artist = params.get("artist") || "";
    let duration = Number(params.get("duration")) || 0;
    const id = params.get("id") || "";
    if ((!title || !duration) && YT_ID.test(id)) {
      const cached = await cachedAudio(id);
      if (cached) {
        title = title || cached.meta.title || "";
        artist = artist || cached.meta.uploader || "";
        duration = duration || Number(cached.meta.duration) || 0;
      }
    }
    return sendJson(res, 200, await findLyrics({ title, artist, duration }));
  }

  const thumbMatch = route.match(/^\/api\/thumb\/([^/]+)$/);
  if (thumbMatch && (req.method === "GET" || req.method === "HEAD")) {
    return serveThumb(req, res, thumbMatch[1]);
  }

  return sendJson(res, 404, { error: "Not found." });
}

async function handleRequest(req, res) {
  let url;
  try { url = new URL(req.url, "http://127.0.0.1"); } catch { return sendText(res, 400, "Bad request"); }
  try {
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    if (url.pathname === "/" || url.pathname === "/index.html") {
      if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "Method not allowed");
      let html;
      try { html = await fsp.readFile(path.join(ROOT, "index.html")); }
      catch { return sendText(res, 500, "index.html is missing. Run \"node build.cjs\" first."); }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": html.length,
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff"
      });
      return res.end(req.method === "HEAD" ? undefined : html);
    }
    if (url.pathname === "/favicon.ico") { res.writeHead(204); return res.end(); }
    return sendText(res, 404, "Not found");
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : "Something went wrong on the local launcher.";
    if (!res.headersSent) sendJson(res, status, { error: message });
    else res.destroy();
    if (!(error instanceof HttpError)) console.error("[mic-relay]", error);
  }
}

/* ------------------------------------------------------------------ */
/* Startup                                                             */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const options = { port: null, open: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--no-open") options.open = false;
    else if (arg === "--port" || arg === "-p") options.port = Number(argv[++i]);
    else if (arg.startsWith("--port=")) options.port = Number(arg.slice(7));
  }
  if (options.port !== null && (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535)) {
    options.port = null;
    options.badPort = true;
  }
  return options;
}

function usage() {
  return [
    "Mic Relay local launcher",
    "",
    "Usage: node server.cjs [--port 8787] [--no-open]",
    "",
    "Serves index.html on http://127.0.0.1:<port> and enables YouTube song search.",
    "Songs can also be split into a karaoke backing track (instrumental) so you sing over the music without the original vocals.",
    "Needs Node.js 18+ and yt-dlp on your PATH (python -m pip install -U yt-dlp).",
    "Vocal removal also needs Python 3.10+; its audio-separator tool is installed into .cache/venv on first use.",
    "Set YTDLP, FFMPEG, PYTHON, MIC_RELAY_SEP_MODEL or MIC_RELAY_CACHE to override defaults."
  ].join("\n");
}

function openBrowser(url) {
  try {
    if (process.platform === "win32") {
      const child = spawn("cmd", ["/c", "start", "", url], { windowsHide: true, stdio: "ignore", detached: true });
      child.on("error", () => {});
      child.unref();
    } else if (process.platform === "darwin") {
      const child = spawn("open", [url], { stdio: "ignore", detached: true });
      child.on("error", () => {});
      child.unref();
    } else {
      const child = spawn("xdg-open", [url], { stdio: "ignore", detached: true });
      child.on("error", () => {});
      child.unref();
    }
  } catch { /* opening the browser is optional */ }
}

async function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = error => { server.off("listening", onListening); reject(error); };
    const onListening = () => { server.off("error", onError); resolve(); };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage()); return; }
  if (options.badPort) { console.error("--port needs a number between 0 and 65535."); process.exitCode = 2; return; }

  const envPort = process.env.PORT ? Number(process.env.PORT) : null;
  const explicitPort = options.port !== null ? options.port : (Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535 ? envPort : null);
  let port = explicitPort !== null ? explicitPort : 8787;

  const server = http.createServer((req, res) => { handleRequest(req, res); });

  const probePromise = probeYtdlp();
  let bound = false;
  for (let attempt = 0; attempt < 20 && !bound; attempt++) {
    try {
      await listen(server, port);
      bound = true;
    } catch (error) {
      if (error.code === "EADDRINUSE" && explicitPort === null) { port++; continue; }
      if (error.code === "EADDRINUSE") { console.error(`Port ${port} is already in use. Try --port with another number.`); process.exitCode = 1; return; }
      throw error;
    }
  }
  if (!bound) { console.error("Could not find a free port."); process.exitCode = 1; return; }

  const url = `http://127.0.0.1:${port}/`;
  await cleanupWorkDir();
  const tool = await probePromise;
  console.log("Mic Relay is running at " + url);
  if (tool) {
    console.log(`YouTube support: yt-dlp ${tool.version} (${[tool.cmd, ...tool.pre].join(" ")})`);
    if (tool.outdated) {
      console.log(`Warning: yt-dlp ${tool.version} is older than ${MIN_YTDLP_VERSION}; YouTube downloads may fail.`);
      console.log("         Update it with: python -m pip install -U yt-dlp");
    }
  } else {
    console.log("YouTube support: yt-dlp was not found. Install it with \"python -m pip install -U yt-dlp\" and restart.");
    console.log("The game still works with the demo and local audio files.");
  }
  const sep = separatorStatus();
  if (sep.installed && sep.modelDownloaded) {
    console.log(`Karaoke backing: ready (${SEP_MODEL})`);
  } else {
    console.log("Karaoke backing: audio-separator will be set up on first use (one-time download; needs Python 3.10+).");
  }
  console.log("Press Ctrl+C to stop. Cached songs live in " + CACHE_DIR);
  if (options.open) openBrowser(url);

  const shutdown = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1000).unref(); };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch(error => { console.error("[mic-relay] Failed to start:", error); process.exit(1); });
