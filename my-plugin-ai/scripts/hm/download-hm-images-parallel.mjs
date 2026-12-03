// Parallel version of download-hm-images.mjs: several Kaggle CLI downloads at once.
// Usage (from my-plugin-ai/): node scripts/hm/download-hm-images-parallel.mjs --kaggle <kaggle.exe> [--workers 8] [--reverse]
import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";

const run = promisify(execFile);
const COMPETITION = "h-and-m-personalized-fashion-recommendations";
const DIR = path.join("data", "hm");
const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const kaggle = arg("--kaggle", "kaggle");
const workers = Number(arg("--workers", 8));
let files = fs.readFileSync(path.join(DIR, "candidates.txt"), "utf8").split("\n").filter(Boolean);
if (process.argv.includes("--reverse")) files = files.reverse();

let next = 0;
let ok = 0;
let missing = 0;
async function worker() {
  while (next < files.length) {
    const file = files[next++];
    const target = path.join(DIR, file);
    if (fs.existsSync(target)) { ok++; continue; }
    try {
      await run(kaggle, ["competitions", "download", "-c", COMPETITION, "-f", file, "-p", DIR, "-q"]);
      const zipped = `${target}.zip`;
      if (fs.existsSync(zipped)) {
        await run("C:/Windows/System32/tar.exe", ["-xf", zipped, "-C", path.dirname(target)]);
        fs.unlinkSync(zipped);
      }
      if (fs.existsSync(target)) ok++; else missing++;
    } catch {
      missing++;
    }
    if ((ok + missing) % 50 === 0) console.log(`${ok + missing}/${files.length} (${missing} missing)`);
  }
}
await Promise.all(Array.from({ length: workers }, worker));
console.log(`Photos: ${ok} present, ${missing} missing`);
