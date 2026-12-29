// A debut and the first subsequent Standard pool are distinct. Read only
// affirmative, dated Global statements. The closing day of the matching
// debut corroborates the date (and supplies the year for short 11/21 dates).
const statement = /\bwill become available in (?:other )?\[?Standard Headhuntings?\]? after\s+/i;
const addition = 'Standard Addition Date';
const months = 'January February March April May June July August September October November December'.split(' ');

function entryDay(tail, end) {
  const match = /^(?:([A-Za-z]+) (\d{1,2}), (20\d\d)|([0-9]{1,2})\/(\d{1,2})),?\s+(04:00|03:59)(?: AM)?(?: \(UTC-7\))?(?:\.|$)/i.exec(tail);
  if (!match) return null;
  const month = match[4] || String(months.indexOf(match[1]) + 1);
  const day = [match[3] || end.slice(0, 4), month.padStart(2, '0'), (match[2] || match[5]).padStart(2, '0')].join('/');
  // The client includes the last 03:59 minute. The next pool opens at reset.
  return day === end ? day.replaceAll('/', '-') + 'T04:00:00-07:00' : null;
}

function listedNames(prefix, lines, index) {
  if (/the following operators\s*$/i.test(prefix)) {
    const names = [];
    for (const line of lines.slice(index + 1)) {
      const match = /^★{3,6}\s*[:：]\s*(.+)/.exec(line);
      if (!match) break;
      names.push(...match[1].split('/').map(name => name.trim()));
    }
    return names;
  }
  return prefix.replace(/^.*?\bends,\s*/i, '').replace(/^[\s◆-]*(?:Operators?\s+)?/i, '')
    .replace(/[\[\]]/g, '').trim().split(/,\s*(?:and\s+)?|\s+and\s+/i);
}

/** Mutate the supplied operator records only after checking all matching notices. */
export function reconcileBannerEligibility({ banners, posts, operators }) {
  const byName = new Map();
  for (const op of operators) byName.set(op.name, byName.has(op.name) ? null : op);
  const proposals = new Map(), held = new Set(), quarantine = [];
  let changed = false;
  for (const post of posts) {
    for (const [index, raw] of post.lines.entries()) {
      const line = raw.replace(/\s+/g, ' ').trim();
      if (!statement.test(line)) continue;
      const [prefix, tail] = line.split(statement);
      const names = listedNames(prefix, post.lines, index);
      const records = names.map(name => byName.get(name));
      const matches = banners.filter(b => {
        if (!b.global_date || b.global_date_estimated || b.globalLineupPending) return false;
        const [start, end] = b.global_date.split('–');
        if (!end || !entryDay(tail, end)) return false;
        const lineup = [...(b.six_stars ?? []), ...(b.five_stars ?? []), ...(b.four_stars ?? [])];
        return names.length && records.every(op => op && lineup.includes(op.name)
          && op.characterInfo?.['Release Date'] === start
          && (op.howToObtain == null || op.howToObtain['Standard Headhunting'] === 'Yes'
            || op.howToObtain[addition] && op.howToObtain['Kernel Headhunting'] === 'Yes'));
      });
      if (matches.length !== 1) {
        for (const op of records) held.add(op);
        quarantine.push({ key: 'standard-entry:' + post.id + ':' + index, sourceRef: post.url, action: 'kept-previous',
          reason: 'Standard entry notice does not match one confirmed debut and its closing date: ' + names.join(', ') });
        continue;
      }
      const date = entryDay(tail, matches[0].global_date.split('–')[1]);
      for (const op of records) {
        const dates = proposals.get(op) ?? new Map();
        dates.set(date, post.url);
        proposals.set(op, dates);
      }
    }
  }
  for (const [op, dates] of proposals) {
    if (held.has(op)) continue;
    const [[date, sourceRef]] = dates;
    const previous = op.howToObtain?.[addition];
    if (dates.size > 1 || previous && previous !== date) {
      quarantine.push({ key: 'operator:' + op.internalName, sourceRef, action: 'kept-previous',
        reason: op.name + ' has conflicting Standard entry dates: ' + [previous, ...dates.keys()].filter(Boolean).join(', ') });
    } else if (!previous) {
      // A new operator may have no acquisition metadata yet. The announcement
      // establishes Standard only. It says nothing about other methods.
      op.howToObtain ??= { 'Standard Headhunting': 'Yes' };
      op.howToObtain[addition] = date;
      changed = true;
    }
  }
  return { changed, quarantine };
}
