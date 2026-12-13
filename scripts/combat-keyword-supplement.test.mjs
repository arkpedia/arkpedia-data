import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const { version, terms, sources } = read('source/data/combat-keyword-supplement.json');
const byId = Object.fromEntries(terms.map(row => [row.term, row]));

test('new IDs and aliases are unambiguous and preserve official English where available', () => {
  assert.equal(version, 1);
  const keywords = read('source/data/combat-keywords.json');
  const official = read('source/data/game-terms.json').terms;
  const ids = new Set(keywords.map(k => k.term));
  const spellings = new Set(keywords.map(k => k.text.toLowerCase()));
  for (const row of terms) {
    for (const id of [row.term, row.enemyTerm].filter(Boolean)) {
      assert.ok(!ids.has(id), id);
      ids.add(id);
    }
    assert.equal(row.text, row.name);
    for (const spelling of [row.name, ...row.aliases]) {
      assert.ok(spelling.trim() && !spellings.has(spelling.toLowerCase()), spelling);
      spellings.add(spelling.toLowerCase());
    }
    assert.equal(row.official, !!official[row.term], row.term);
    if (row.official) {
      assert.equal(row.name, official[row.term].en);
      assert.equal(row.definition, official[row.term].note);
    }
  }
  assert.equal(byId['ba.sees'].definition, read('source/data/base-skill-glossary.json').terms.find(t => t.term === 'cc.tag.sees').definition);
  assert.equal(byId['ba.dt.rampage'].enemyTerm, 'ba.dt.rampage2');
  const [enemy, ally] = byId['ba.dt.rampage'].definition.split('\n');
  assert.match(enemy, /^Against enemies: .*1000.*2000.*\+20 ASPD.*Elemental damage.*2110.*15s cooldown/);
  assert.match(ally, /^On allies: .*1000.*\+50 ASPD.*15s.*100 True damage.*50.*600/);
  assert.match(byId['ba.groundbind'].definition, /halved.*greater than 3/);
  assert.match(byId['ba.nightmare'].definition, /40%.*cannot be reapplied/);
});

// Use the English effects as compiled, never title, mission or profile text.
test('every scope selects an actual effect and quoted synergies have an exact source', () => {
  const direct = {}, quotes = {}, effects = new Map();
  const pages = readdirSync('release/pages/operators').filter(f => f.endsWith('.json'))
    .map(f => read('release/pages/operators/' + f).props).filter(p => p.operator);
  for (const row of terms) {
    const escaped = [row.name, ...row.aliases].map(s => s.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'));
    const pattern = new RegExp('(?:^|\\W)(?:' + escaped.join('|') + ')(?!\\w)', 'i');
    const matches = s => s && pattern.test(s);
    const eligible = new Set();
    for (const [id, sections] of Object.entries(row.scopes)) {
      const { operator: op, summons } = pages.find(p => p.operator.internalName === id);
      const descriptions = {
        traits: typeof op.trait === 'string' ? [op.trait] : Object.values(op.trait ?? {}),
        skills: op.skills.skillList.flatMap(skill => skill.levels.map(l => l.description)),
        talents: op.talents.flatMap(t => t.rows.map(r => r.description)),
        modules: op.modules.flatMap(m => m.stages.map(s => s.effectText)),
        summons: (summons ?? []).map(s => s.description),
      };
      for (const section of sections) {
        const hits = descriptions[section].filter(matches);
        assert.ok(hits.length, [row.term, id, section].join(' '));
        direct[row.term] = (direct[row.term] ?? 0) + hits.length;
        for (const text of hits) eligible.add(text);
      }
    }
    effects.set(row.term, eligible);
    for (const page of pages) for (const group of page.autoSynergyGroups ?? []) {
      for (const entry of group.entries.slice(0, 10)) for (const { sourceText } of entry.badges) {
        if (!matches(sourceText)) continue;
        assert.ok(eligible.has(sourceText), entry.operatorName);
        quotes[row.term] = (quotes[row.term] ?? 0) + 1;
      }
    }
  }
  assert.deepEqual(direct, {
    'ba.magicarcane': 14, 'ba.groundbind': 10, 'ba.airprotect': 16, 'ba.nightmare': 10,
    'ba.triggereffect': 69, 'ba.dt.rampage': 26, 'ba.sees': 6,
  });
  assert.deepEqual(quotes, { 'ba.triggereffect': 61, 'ba.magicarcane': 61, 'ba.sees': 4 });
  for (const text of effects.get('ba.nightmare')) assert.match(text, /Morpheus/);
  for (const text of effects.get('ba.airprotect')) assert.match(text, /Anti-Air Sanctuary/);
});

// Optional offline provenance check. See docs/operator-translations.md for the mirror layout.
if (process.env.ARKPEDIA_COMBAT_TABLES) test('pinned client marks each selected operator and section with the exact ID', () => {
  const data = {};
  for (const [lang, pin] of Object.entries(sources)) {
    data[lang] = {};
    for (const [file, hash] of Object.entries(pin.sha256)) {
      const bytes = readFileSync(process.env.ARKPEDIA_COMBAT_TABLES + '/' + lang + '/' + file);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
      data[lang][file] = JSON.parse(bytes);
    }
  }
  const cn = data.cn['gamedata_const.json'].termDescriptionDict;
  const en = data.en['gamedata_const.json'].termDescriptionDict;
  const effects = data.cn['skill_table.json'];
  for (const rank of effects.skchr_caledo_1.levels) assert.match(rank.description, /<\$ba\.dt\.rampage2>/);
  for (const rank of effects.skchr_caledo_2.levels) assert.match(rank.description, /<\$ba\.dt\.rampage>.*<\$ba\.dt\.rampage2>/s);
  for (const { term, sourceName, name, definition, official, scopes, enemyTerm } of terms) {
    assert.equal(cn[term].termName, sourceName);
    if (enemyTerm) assert.ok(cn[enemyTerm]?.description);
    assert.equal(official, !!en[term]);
    if (official) {
      assert.equal(en[term].termName, name);
      assert.equal(en[term].description, definition);
    }
    if (term === 'ba.magicarcane') {
      const module = data.en['battle_equip_table.json'].uniequip_003_yato2;
      assert.ok(JSON.stringify(module).includes('<$' + term + '>'));
    }
    for (const [id, sections] of Object.entries(scopes)) {
      const op = data.cn['character_table.json'][id];
      const tags = {
        traits: [op.description, op.trait], talents: op.talents,
        skills: Object.values(op.skills ?? {}).map(s => effects[s.skillId]),
        modules: Object.entries(data.cn['battle_equip_table.json']).filter(([key]) => key.endsWith('_' + id.split('_')[2])),
      };
      for (const section of sections) assert.ok(JSON.stringify(tags[section]).includes('<$' + term + '>'), id + ' ' + section);
    }
  }
});
