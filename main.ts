// Boost make.fun's newest posts on X — 2026-12-18 entry (boost-x-daily-20261217-2000).
//
// The four quote posts live on X; POSTS.json names them. This program is
// the reproducible part of the submission: it reads POSTS.json from the
// bot directory, validates every URL strictly, derives a deterministic
// summary from the file alone, and copies the original bytes to the
// output directory unchanged. The kit runs it twice and expects
// identical output bytes and a zero exit code both times, so nothing
// here depends on the clock, the network, randomness or locale.

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const BOT_DIR: string = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR: string = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const POSTS_FILE: string = 'POSTS.json';
const TEMP_FILE: string = '.POSTS.json.tmp';
const EXPECTED_COUNT: number = 4;
const ACCOUNT: string = 'jack428663';
const HOST: string = 'x.com';

interface PostRecord {
  url: string;
  id: bigint;
}

interface Summary {
  account: string;
  count: number;
  urls: string[];
  ids: string[];
  firstId: string;
  lastId: string;
  idSpan: string;
  idGaps: string[];
  urlLengths: number[];
  canonicalSha256: string;
}

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Reading POSTS.json
// ---------------------------------------------------------------------------

function readPostsFile(botDir: string): string {
  const postsPath: string = join(botDir, POSTS_FILE);
  let raw: string;
  try {
    raw = readFileSync(postsPath, 'utf8');
  } catch (err) {
    fail(`${POSTS_FILE} could not be read from ${botDir}: ${(err as Error).message}`);
  }
  if (raw.length === 0) {
    fail(`${POSTS_FILE} is empty`);
  }
  return raw;
}

function parsePosts(raw: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    fail(`${POSTS_FILE} is not valid JSON: ${(err as Error).message}`);
  }
  return parsed;
}

function extractUrls(parsed: unknown): string[] {
  if (Array.isArray(parsed)) {
    return parsed.map((entry: unknown, index: number): string => {
      if (typeof entry !== 'string') {
        fail(`entry ${index} is not a string`);
      }
      return entry;
    });
  }
  if (parsed !== null && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    const posts: unknown = record.posts;
    if (Array.isArray(posts)) {
      return posts.map((entry: unknown, index: number): string => {
        if (typeof entry !== 'string') {
          fail(`posts[${index}] is not a string`);
        }
        return entry;
      });
    }
  }
  fail(`${POSTS_FILE} must be a JSON array of URLs or an object with a posts array`);
}

// ---------------------------------------------------------------------------
// URL validation
// ---------------------------------------------------------------------------

function validateUrl(url: string, index: number): PostRecord {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    fail(`entry ${index} is not a valid URL: ${url}`);
  }
  if (parsed.protocol !== 'https:') {
    fail(`entry ${index} must use https: ${url}`);
  }
  if (parsed.hostname !== HOST) {
    fail(`entry ${index} must be on ${HOST}: ${url}`);
  }
  if (parsed.port !== '') {
    fail(`entry ${index} must not carry an explicit port: ${url}`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    fail(`entry ${index} must not carry credentials: ${url}`);
  }
  if (parsed.search !== '') {
    fail(`entry ${index} must not carry a query string: ${url}`);
  }
  if (parsed.hash !== '') {
    fail(`entry ${index} must not carry a fragment: ${url}`);
  }
  const match: RegExpMatchArray | null = parsed.pathname.match(
    /^\/([A-Za-z0-9_]+)\/status\/([0-9]+)$/,
  );
  if (match === null) {
    fail(`entry ${index} is not a status URL: ${url}`);
  }
  const handle: string = match[1];
  if (handle !== ACCOUNT) {
    fail(`entry ${index} belongs to @${handle}, expected @${ACCOUNT}: ${url}`);
  }
  const idText: string = match[2];
  if (idText.length > 1 && idText.startsWith('0')) {
    fail(`entry ${index} has a leading zero in its status id: ${url}`);
  }
  const canonical: string = `https://${HOST}/${ACCOUNT}/status/${idText}`;
  if (url !== canonical) {
    fail(`entry ${index} is not in canonical form, expected ${canonical}`);
  }
  return { url, id: BigInt(idText) };
}

function validatePosts(urls: string[]): PostRecord[] {
  if (urls.length !== EXPECTED_COUNT) {
    fail(`expected exactly ${EXPECTED_COUNT} posts, found ${urls.length}`);
  }
  const records: PostRecord[] = urls.map(validateUrl);
  const seenUrls: Set<string> = new Set();
  const seenIds: Set<string> = new Set();
  for (const record of records) {
    if (seenUrls.has(record.url)) {
      fail(`duplicate URL: ${record.url}`);
    }
    seenUrls.add(record.url);
    const idKey: string = record.id.toString();
    if (seenIds.has(idKey)) {
      fail(`duplicate status id: ${idKey}`);
    }
    seenIds.add(idKey);
  }
  for (let i: number = 1; i < records.length; i += 1) {
    if (records[i].id <= records[i - 1].id) {
      fail(
        `status ids must be strictly increasing: ${records[i - 1].id} then ${records[i].id}`,
      );
    }
  }
  return records;
}

// ---------------------------------------------------------------------------
// Deterministic summary
// ---------------------------------------------------------------------------

function canonicalJson(records: PostRecord[]): string {
  const urls: string[] = records.map((record: PostRecord): string => record.url);
  return JSON.stringify(urls);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function buildSummary(records: PostRecord[]): Summary {
  const gaps: string[] = [];
  for (let i: number = 1; i < records.length; i += 1) {
    gaps.push((records[i].id - records[i - 1].id).toString());
  }
  return {
    account: ACCOUNT,
    count: records.length,
    urls: records.map((record: PostRecord): string => record.url),
    ids: records.map((record: PostRecord): string => record.id.toString()),
    firstId: records[0].id.toString(),
    lastId: records[records.length - 1].id.toString(),
    idSpan: (records[records.length - 1].id - records[0].id).toString(),
    idGaps: gaps,
    urlLengths: records.map((record: PostRecord): number => record.url.length),
    canonicalSha256: sha256Hex(canonicalJson(records)),
  };
}

function renderSummary(summary: Summary): string {
  const lines: string[] = [];
  lines.push(`account: @${summary.account}`);
  lines.push(`posts: ${summary.count}`);
  for (let i: number = 0; i < summary.urls.length; i += 1) {
    lines.push(`  ${i + 1}. ${summary.urls[i]} (id ${summary.ids[i]})`);
  }
  lines.push(`first id: ${summary.firstId}`);
  lines.push(`last id: ${summary.lastId}`);
  lines.push(`id span: ${summary.idSpan}`);
  lines.push(`id gaps: ${summary.idGaps.join(', ')}`);
  lines.push(`url lengths: ${summary.urlLengths.join(', ')}`);
  lines.push(`canonical sha256: ${summary.canonicalSha256}`);
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

function writeOutput(outputDir: string, raw: string): void {
  mkdirSync(outputDir, { recursive: true });
  const tempPath: string = join(outputDir, TEMP_FILE);
  const finalPath: string = join(outputDir, POSTS_FILE);
  writeFileSync(tempPath, raw, 'utf8');
  renameSync(tempPath, finalPath);
}

function main(): void {
  const raw: string = readPostsFile(BOT_DIR);
  const parsed: unknown = parsePosts(raw);
  const urls: string[] = extractUrls(parsed);
  const records: PostRecord[] = validatePosts(urls);
  const summary: Summary = buildSummary(records);
  writeOutput(OUTPUT_DIR, raw);
  process.stdout.write(renderSummary(summary));
}

main();
