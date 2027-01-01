import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const bytes = readFileSync(new URL('../../story-reader-terms.json', import.meta.url));
const { version, revision, terms, tables } = JSON.parse(bytes);

test('curated definitions have a stable source, unambiguous aliases and no character entries', () => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '65b5709ec93f630a4699662941063560280b5771192d8f234254677b8d3691c0');
  assert.equal(version, 1);
  assert.equal(revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(terms.length, 39);
  assert.equal(new Set(terms.map(row => row.id)).size, terms.length);
  assert.equal(new Set(terms.map(row => row.source).filter(key => key.startsWith('en/tip_table/'))).size, 8);
  for (const { id, description, source } of terms) {
    assert.match(id, /^[a-z]+(?:-[a-z]+)?$/);
    assert.match(source, /^(?:(?:en|cn)\/tip_table\/worldtip\w+|en\/handbook_info_table\/(?:char|npc)_\w+\/\d+)$/);
    assert.ok(description.length < 120 && !/[<>\n]/.test(description));
  }
  for (const locale of ['en','jp','kr','cn','tw']) {
    const names = new Set();
    for (const { aliases } of terms) {
      assert.ok(aliases[locale].length);
      for (const name of aliases[locale]) {
        assert.ok(name && name.trim() === name && !names.has(name), name);
        names.add(name);
      }
    }
  }
});

// Optional local mirror of <locale>/gamedata/excel. A handbook address
// selects a paragraph for fact-checking. No profile prose is imported.
test('each cited table and passage resolves at the checked source revision', {
  skip:!process.env.STORY_TERMS_SOURCE,
}, () => {
  const corpus = {};
  for (const [table, languages] of Object.entries(tables)) {
    for (const [language, expected] of Object.entries(languages)) {
      const file = readFileSync(join(process.env.STORY_TERMS_SOURCE, language, 'gamedata/excel', table + '.json'));
      assert.equal(createHash('sha1').update('blob ' + file.length + '\0').update(file).digest('hex'), expected);
      corpus[language + '/' + table] = JSON.parse(file);
    }
  }
  for (const { source, id, aliases } of terms) {
    const [locale, table, key, index] = source.split('/');
    const data = corpus[locale + '/' + table];
    if (table === 'tip_table') {
      const fact = data.worldViewTips.find(row => row.backgroundPicId === key);
      assert.ok(fact?.description);
      // The CN table gives this existing art ID a different subject.
      if (id === 'lungmen' || id === 'yan') assert.equal(fact.title, id === 'yan' ? '炎国' : 'Lungmen');
    } else {
      const text = data.handbookDict[key].storyTextAudio[index].stories[0].storyText;
      assert.ok(aliases.en.some(name => text.includes(name)), id + ' must appear in its cited paragraph');
    }
  }
});
