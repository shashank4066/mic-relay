const fs = require("node:fs");
const path = require("node:path");

const read = (name, encoding = "utf8") =>
  fs.readFileSync(path.join(__dirname, "src", name), encoding);
const scripts = ["graphics.js", "game.js", "youtube.js", "edit.js", "show.js"];
const notices = ["credits.txt", "lilitaone.txt", "nunito.txt"];

const html = read("shell.html")
  .replace("/*STYLE*/", () => read("style.css"))
  .replace("/*GAME*/", () => scripts.map(file => read(file)).join("\n"))
  .replace("/*CREDITS*/", () => notices.map(file => read(file)).join("\n").replaceAll("--", "–"))
  .replace(/\[\[([\w.-]+)\]\]/g, (_, file) => read(file, "base64"));

fs.writeFileSync(path.join(__dirname, "index.html"), html);
console.log("Built index.html");
