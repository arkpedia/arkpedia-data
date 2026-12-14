// Match actual wiki.gg audio sources to the official game transcript and title.
// Filename numbering differs from voiceIndex, even for adjacent lines.
const ORIGIN = 'https://endfield.wiki.gg';
const LANGUAGES = ['EN', 'JP', 'KR', 'CN'];
const normalize = value => value.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function dialoguePage(operator) {
  const name = operator.name.replace(/ \((?:Male|Female)\)$/, '').replaceAll(' ', '_');
  if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new Error('unrecognized dialogue page name');
  return ORIGIN + '/wiki/' + name + '/Dialogue';
}

function ownerName(operator) {
  if (operator.id === 'chr_0002_endminm') return 'Endministrator_M';
  if (operator.id === 'chr_0003_endminf') return 'Endministrator_F';
  return operator.name.replaceAll(' ', '_');
}

function audioRows(operator, html) {
  const rows = new Map();
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cell = row.match(/<td\b[^>]*>\s*<div\b[^>]*>([\s\S]*?)<\/div>\s*<div\b[^>]*>([\s\S]*?)<\/div>\s*<\/td>/i);
    if (!cell) continue;
    const audio = {};
    for (const [, url] of row.matchAll(/<source\b[^>]*?\ssrc="([^"]+)"/gi)) {
      if (!url.startsWith(ORIGIN + '/images/')) continue;
      const file = url.slice((ORIGIN + '/images/').length);
      const match = file.match(/^([\w]+)-\d+(?:-[\w%-]+)?-(EN|JP|KR|CN)(?:-alt)?\.ogg\?[a-f0-9]+$/);
      if (!match || match[1] !== ownerName(operator) || /%(?:2e|2f|5c)|%(?![a-f\d]{2})/i.test(file)) continue;
      if (audio[match[2]]) throw new Error('ambiguous dialogue language');
      audio[match[2]] = file;
    }
    if (!Object.keys(audio).length) continue;
    const title = normalize(cell[1]);
    if (rows.has(title)) throw new Error('ambiguous dialogue title');
    rows.set(title, { text: normalize(cell[2]), audio });
  }
  return rows;
}

function matches(line, row) {
  if (normalize(line.text) === row.text) return true;
  // The wiki transcribes the male wording for both defeat lines. All four
  // female files were verified against the pinned AudioDialog durations.
  return line.id === 'chr_0003_endminf_combat_battle_defeat_01' &&
    normalize(line.text) === 'noneedtoworrywellregroupandsortthisout' &&
    row.text === 'noneedtoworrywellregroupandfigurethisout' &&
    LANGUAGES.every(lang => row.audio[lang]?.startsWith('Endministrator_F-063-' + lang + '.ogg?'));
}

export function attachDialogueAudio(profile, operator, html) {
  const rows = audioRows(operator, html);
  const used = new Set();
  const lines = profile.lines.map(line => {
    const row = rows.get(normalize(line.title));
    if (!row || !matches(line, row)) return line;
    for (const file of Object.values(row.audio)) {
      const path = file.split('?')[0];
      if (used.has(path)) throw new Error('duplicate voice file');
      used.add(path);
    }
    return { ...line, audio: row.audio };
  });
  if (!used.size) throw new Error('no matching dialogue');
  return { ...profile, lines, audioCredit: { source: dialoguePage(operator) } };
}
