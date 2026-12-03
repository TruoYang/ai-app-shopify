// Downloads only the candidate photos (data/hm/candidates.txt) from the Kaggle competition,
// instead of the whole ~30 GB images folder. Needs the Kaggle CLI and ~/.kaggle/kaggle.json,
// and the competition rules accepted on kaggle.com.
//
// Usage (from my-plugin-ai/): node scripts/hm/download-hm-images.mjs [--kaggle <path to kaggle.exe>]

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const COMPETITION = "h-and-m-personalized-fashion-recommendations";
const DIR = path.join("data", "hm");
const kaggleIndex = process.argv.indexOf("--kaggle");
const kaggle = kaggleIndex > 0 ? process.argv[kaggleIndex + 1] : "kaggle";

const files = fs.readFileSync(path.join(DIR, "candidates.txt"), "utf8").split("\n").filter(Boolean);
let done = 0;
let missing = 0;
for (const file of files) {
  const target = path.join(DIR, file);
  if (fs.existsSync(target)) { done++; continue; }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    execFileSync(kaggle, ["competitions", "download", "-c", COMPETITION, "-f", file, "-p", DIR, "-q"], { stdio: "pipe" });
    // The CLI keeps the file's path (images/<000>/<id>.jpg) under -p, and may zip it (<name>.jpg.zip).
    const zipped = `${target}.zip`;
    if (fs.existsSync(zipped)) {
      execFileSync("C:/Windows/System32/tar.exe", ["-xf", zipped, "-C", DIR]);
      fs.unlinkSync(zipped);
    }
    if (fs.existsSync(target)) done++;
    else missing++;
  } catch {
    missing++; // Some articles have no photo in the dataset: the build step skips them.
  }
  if ((done + missing) % 50 === 0) console.log(`${done + missing}/${files.length} (${missing} missing)`);
}
console.log(`Photos: ${done} downloaded or present, ${missing} missing`);
