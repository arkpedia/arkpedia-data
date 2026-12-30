#!/usr/bin/env node
// Scheduled EN, JP and KR Kernel reconciliation. Keep the shared wiki reader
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
import { checkRegionalKernel, planRegionalKernel, REGIONS } from './regional-kernel.mjs';
import { checkKernelReceipt, planClientKernel, RECEIPT } from './client-kernel.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const repo = 'ArknightsAssets/ArknightsGamedata';
const excel = 'en/gamedata/excel';

export function readKernelClient(root, region = 'en') {
  const table = name => read(path.join(root, '.cache/upstream/en-gamedata', region, 'gamedata/excel', name + '_table.json'));
  return { characters: table('character'), items: table('item').items, gachaTable: table('gacha') };
}

export function readRegionalClients(root) {
  return Object.fromEntries(REGIONS.map(region => [region, readKernelClient(root, region)]));
}

const readRegional = async options => (await import('./regional-kernel-notices.mjs')).readRegionalKernelNotices(options);

export async function syncClientKernel(root, { readNotices = readRegional, now = defaultNow(), readText = page => readWikiText(page, now), write = true } = {}) {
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
    const errors = checkKernelReceipt({ receipt: previous, operators, banners });
    if (previous.regions) errors.push(...checkRegionalKernel({ receipt: previous, operators }));
    for (const [i, reason] of errors.entries()) {
      fail('kernel-pool:previous:' + i, reason);
    }
  }
  const plan = planClientKernel({ operators, ...client, banners, posts: readOfficialNews(root), moves, previous, pin, now });
  const changes = new Map(plan.changes.map(({ op, next }) => [op, next]));
  const current = () => operators.map(op => changes.get(op) ?? op);
  if (!plan.errors.length && !issues.entries.length) {
    const clients = readRegionalClients(root);
    const notices = {};
    for (const region of REGIONS) {
      notices[region] = await readNotices({ region, now, previous: previous?.regions?.[region] });
    }
    const afterGlobal = current();
    const local = planRegionalKernel({ operators: afterGlobal, receipt: plan.receipt, previous, clients, notices, pin, now });
    plan.errors.push(...local.errors);
    plan.holds.push(...local.holds);
    if (!local.errors.length) {
      plan.receipt.regions = local.regions;
      const originals = new Map(operators.map(op => [op.internalName, op]));
      for (const { op, next } of local.changes) changes.set(originals.get(op.internalName), next);
      plan.errors.push(...checkRegionalKernel({ receipt: plan.receipt, clients, now, operators: current() }),
        ...checkKernelReceipt({ receipt: plan.receipt, client, banners, operators: current() }));
    }
  }
  for (const [i, reason] of plan.errors.entries()) {
    const region = /^(JP|KR):/i.exec(reason)?.[1]?.toLowerCase();
    fail('kernel-pool:client:' + i, reason, region ? sourceRef.replace('/en/gamedata/', '/' + region + '/gamedata/') : sourceRef);
  }
  if (issues.entries.length) return { moved: [], held: write ? issues.commit() : issues.entries };
  for (const { id, reason, sourceRef: ref } of plan.holds) {
    const region = REGIONS.find(code => id.startsWith(code + ':'));
    const fallback = region ? sourceRef.replace('/en/gamedata/', '/' + region + '/gamedata/') : sourceRef;
    waiting.add({ key: 'operator:' + id, reason, sourceRef: ref ?? fallback, action: 'kept-previous' });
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
  return { moved: [...changes.values()].map(next => next.name), held: waiting.entries };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { moved, held } = await syncClientKernel(process.cwd(), { write: !process.argv.includes('--dry-run') });
  console.log('Kernel additions:', moved.join(', ') || 'none');
  for (const entry of held) console.warn(entry.reason);
}
