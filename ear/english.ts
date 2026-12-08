// How common an English word is: its rank in the 50,000 most frequent words of the OpenSubtitles
// 2018 corpus (hermitdave/FrequencyWords, CC-BY-SA 4.0), downloaded once into the cache. Subtitles
// are speech, so a common word there is one a recogniser has heard often.
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { cacheDir } from "./models.ts";

const URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt";

/** Rank by lowercase word, 1 for the most common. A word missing has no rank. */
export type English = ReadonlyMap<string, number>;

export function parseEnglish(text: string): English {
  const ranks = new Map<string, number>();
  for (const line of text.split("\n")) {
    const word = line.split(" ")[0]?.trim();
    if (word && !ranks.has(word)) ranks.set(word, ranks.size + 1);
  }
  return ranks;
}

export async function english(cache = cacheDir()): Promise<English> {
  const file = join(cache, "english-50k.txt");
  if (!existsSync(file)) {
    mkdirSync(cache, { recursive: true });
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`download of the English word list failed: HTTP ${res.status}`);
    await Bun.write(`${file}.partial`, res);
    renameSync(`${file}.partial`, file);
  }
  return parseEnglish(readFileSync(file, "utf8"));
}
