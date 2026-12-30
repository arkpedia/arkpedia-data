#!/usr/bin/env node
// Scheduled Global Kernel reconciliation. Keep the shared wiki reader
// available to other consumers, but never let it write a one-date move
// ahead of the independent client and announcement checks here.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beginStage, defaultNow } from '../lib/quarantine.mjs';
import { readLock } from '../content/pin-upstream.mjs';
import { readWikiText, wikiPageUrl } from './wiki-pages.mjs';
import { readOperatorRecords, yearlyPages, STAGE } from './sync-kernel-pool.mjs';
import { readOfficialNews } from './sync-official-news.mjs';
import { datedKernelMoves } from './kernel-pool.mjs';
import { checkKernelReceipt, planClientKernel, RECEIPT } from './client-kernel.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const repo = 'ArknightsAssets/ArknightsGamedata';
const excel = 'en/gamedata/excel';

export function readKernelClient(root) {
  const table = name => read(path.join(root, '.cache/upstream/en-gamedata', excel, name + '_table.json'));
  return { characters: table('character'), items: table('item').items, gachaTable: table('gacha') };
}

export async function syncClientKernel(root, { now = defaultNow(), readText = page => readWikiText(page, now), write = true } = {}) {
  const issues = beginStage(root, STAGE, now);
  const waiting = beginStage(root, 'kernel-pending', now);
  const pin = readLock(root)?.repositories?.[repo]?.commit;
  if (!/^[a-f0-9]{40}$/.test(pin)) throw new Error('Missing EN client pin for Kernel reconciliation');
  const sourceRef = 'https://github.com/' + repo + '/tree/' + pin + '/' + excel;
  const fail = (key, reason, ref = sourceRef) => issues.add({ key, reason, sourceRef: ref, action: 'kept-previous' });
  const receiptPath = path.join(root, RECEIPT);
  const previous = fs.existsSync(receiptPath) ? read(receiptPath) : null;
  const files = readOperatorRecords(root);
  const operators = files.map(f => f.record);
  const banners = read(path.join(root, 'data/headhunting_banners.json'));
  const client = readKernelClient(root);
  const moves = [];
  for (const page of yearlyPages(now)) {
    const source = wikiPageUrl(page);
    let text;
    try {
      text = await readText(page);
    } catch (error) {
      console.warn('Kernel updates unavailable:', page, error.message);
      fail('kernel-pool:' + page, 'Cannot check dated operator transfers on ' + page, source);
      continue;
    }
    const result = datedKernelMoves(text);
    for (const problem of result.problems) fail('kernel-pool:' + page, page + ': ' + problem, source);
    moves.push(...result.moves.map(move => ({ ...move, source: page })));
  }
  if (previous) {
    for (const [i, reason] of checkKernelReceipt({ receipt: previous, operators, banners }).entries()) {
      fail('kernel-pool:previous:' + i, reason);
    }
  }
  const plan = planClientKernel({ operators, ...client, banners, posts: readOfficialNews(root), moves, previous, pin, now });
  const changes = new Map(plan.changes.map(({ op, next }) => [op, next]));
  if (!plan.errors.length) plan.errors.push(...checkKernelReceipt({ receipt: plan.receipt, client, banners,
    operators: operators.map(op => changes.get(op) ?? op) }));
  for (const [i, reason] of plan.errors.entries()) fail('kernel-pool:client:' + i, reason);
  if (issues.entries.length) return { moved: [], held: write ? issues.commit() : issues.entries };
  for (const { id, reason } of plan.holds) {
    waiting.add({ key: 'operator:' + id, reason, sourceRef, action: 'kept-previous' });
  }
  if (write) {
    for (const { file, record } of files) {
      if (changes.has(record)) fs.writeFileSync(file, JSON.stringify(changes.get(record), null, 2) + '\n');
    }
    if (JSON.stringify(previous) !== JSON.stringify(plan.receipt)) {
      fs.writeFileSync(receiptPath, JSON.stringify(plan.receipt, null, 2) + '\n');
    }
    issues.commit();
    waiting.commit();
  }
  return { moved: plan.changes.map(({ next }) => next.name), held: waiting.entries };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { moved, held } = await syncClientKernel(process.cwd(), { write: !process.argv.includes('--dry-run') });
  console.log('Kernel additions:', moved.join(', ') || 'none');
  for (const entry of held) console.warn(entry.reason);
}
