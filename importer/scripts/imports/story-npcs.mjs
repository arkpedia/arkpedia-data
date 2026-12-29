/**
 * Reviewed NPC identities, not a list of every [name] printed in a script.
 * Role labels are scoped to chapters. The same label can belong to a playable
 * operator or to an unrelated character. Keep these mappings out of People.
 */
import fs from 'node:fs';
import path from 'node:path';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const local = name => read(new URL(name, import.meta.url));
const cast = local('./story-npc-cast.json');
const alternate = local('./story-npc-art.json');
const inventory = new Set(local('./story-characters.json').paths);
const extras = new Set(['char_511_asnipe', 'char_509_acast', 'char_513_apionr']);
const filename = /^[a-z0-9_-]+(?:\/[a-z0-9_#$-]+)?(?:#\d+)?(?:\$\d+)?\.png$/;
const text = value => value?.trim().replace(/ +\n/g, '\n');

/** A local illustration belongs to this NPC, with an optional single-letter variant. */
export function isNpcPortrait(file, id, files) {
  if (inventory.has(file) && filename.test(file)) return true;
  const prefix = '/content-art/story-npcs/' + id;
  return /^npc_[\w.-]+$/.test(id) && file.startsWith(prefix)
    && /^(?:_[A-Z])?\.webp$/.test(file.slice(prefix.length)) && files.has(file.slice(1));
}

function otherArt(row) {
  const asset = /^https:\/\/raw\.githubusercontent\.com\/(?:fexli\/ArknightsResource\/[a-f0-9]{40}\/avgs\/npcs\/avg_npc_[a-z0-9_]+|yuanyan3060\/ArknightsGameResource\/[a-f0-9]{40}\/skin\/char_[a-z0-9_]+)\.png$/;
  const known = asset.test(row.url) && /^(?:[a-f0-9]{32}|[a-f0-9]{40})$/.test(row.sourceHash);
  if (!known || !/^[a-f0-9]{64}$/.test(row.sha256) || Math.min(row.width, row.height) < 512) throw Error('Unverified NPC artwork: ' + row.url);
  return row.url;
}

/** Only public English entries with a reviewed game ID. Enemy text describes its encounter. */
export function npcProfile(name, row, { handbook, enemies, cards }) {
  const info = Object.values(handbook.npcDict).find(npc => npc.name === name);
  if (info) {
    const records = handbook.handbookDict[info.npcId]?.storyTextAudio ?? [];
    const record = records.find(s => s.storyTitle === 'Profile') ?? records.find(s => s.storyTitle === 'Intel File 1');
    const body = text(record?.stories?.[0]?.storyText);
    if (!body) throw Error('NPC profile unavailable: ' + info.npcId);
    return { source: 'handbook', sourceId: info.npcId, title: record.storyTitle, text: body };
  }
  if (row.enemy) {
    const enemy = enemies[row.enemy];
    const body = text(enemy?.description);
    if (!enemy || enemy.enemyId !== row.enemy || enemy.hideInHandbook || !body || !enemy.name) throw Error('Invalid NPC enemy: ' + row.enemy);
    return { source: 'enemy', sourceId: row.enemy, title: enemy.name, text: body };
  }
  if (row.card) {
    const card = cards[row.card];
    if (card?.charCardName !== name || !card.charCardDesc || !card.charCardTitle) throw Error('Invalid NPC card: ' + row.card);
    return { source: 'event', sourceId: row.card, title: card.charCardTitle, text: text(card.charCardDesc) };
  }
}

/** Everything needed for a later offline app compile, including the original EN and AVG revisions. */
export function npcSource({ game, revision, artRevision, data = 'data' }) {
  const table = name => read(path.join(game, 'excel', name + '.json'));
  const handbook = table('handbook_info_table');
  const tables = { handbook, enemies: table('enemy_handbook_table').enemyData, cards: table('activity_table').siracusaData.charCardMap };
  const files = new Set(read(path.join(data, 'assets/public-asset-index.json')).files);
  const claims = new Set();
  const artFiles = new Set();
  const ids = new Set();
  const entries = Object.entries(cast).map(([stem, row]) => {
    const name = row.name ?? stem.replace(/ \(NPC\)$/, '');
    const id = 'npc_' + name.replaceAll(' ', '_');
    const icon = row.icon ?? 'npc-icons/' + stem + '.webp';
    const profile = npcProfile(name, row, tables);
    const profileIcon = extras.has(profile?.sourceId) && icon === 'profile-portraits/' + profile.sourceId + '_1.webp';
    const enemyIcon = profile?.source === 'enemy' && profile.title === name && icon === 'enemies-icons/' + name + '.webp';
    if (!files.has(icon) || ids.has(id) || (row.icon && !profileIcon && !enemyIcon)) {
      throw Error('NPC identity does not match the asset index: ' + stem);
    }
    ids.add(id);
    const art = (row.art ?? []).map(file => {
      if (!isNpcPortrait(file, id, files)) throw Error('Unknown NPC portrait for ' + stem + ': ' + file);
      return file;
    });
    for (const file of alternate[stem] ?? []) art.push(otherArt(file));
    for (const file of art) {
      if (artFiles.has(file)) throw Error('Reused NPC artwork: ' + file);
      artFiles.add(file);
    }
    for (const [label, chapters] of Object.entries(row.roles ?? {})) {
      for (const chapter of chapters) {
        const key = JSON.stringify([chapter, label]);
        if (claims.has(key) || !/^[a-z0-9_-]+$/i.test(chapter)) throw Error('Ambiguous NPC speaker: ' + key);
        claims.add(key);
      }
    }
    for (const [label, actor] of Object.entries(row.focus ?? {})) {
      if (!row.roles?.[label] || !art.some(f => f.split(/[/$#.]/)[0] === actor)) throw Error('Missing NPC actor: ' + stem);
    }
    return { id, name, icon: '/' + icon.split('/').map(encodeURIComponent).join('/'), art, artSpoiler: row.artSpoiler,
      aliases: row.name ? [stem] : undefined, roles: row.roles, focus: row.focus, profile };
  });
  return { revision, artRevision, entries };
}
