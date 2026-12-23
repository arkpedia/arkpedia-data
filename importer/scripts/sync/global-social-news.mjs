/** Only launch announcements can trigger a full refresh. Keep the dispatcher dependency-free. */
export const SOCIAL_FILE = 'data/global-social-news.json';
export const DAY = 86_400_000;
export const statusUrl = id => `https://x.com/ArknightsEN/status/${id}`;
export function isAnnouncement({ text }) {
  return /\b(?:Integrated Strategies|Reclamation Algorithm|Side Story|Story Collection|event|episode|Contingency Contract|Headhunting)\b/i.test(text)
    && /\b(?:will (?:soon )?(?:be |go )?(?:live|open|available|begin|start|launch)|opens? on|coming soon|event duration|event period)\b/i.test(text);
}

export const fold = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}|['’]/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function namesLaunch(heading, title) {
  const name = fold(title), words = fold(heading);
  if (name.length < 5 || !(' ' + words + ' ').includes(' ' + name + ' ')) return false;
  const rest = words.replace(name, '').trim();
  return !rest || (!/\b(?:shop|store|packs?|merchandise|outfits?|collection rerun|promotional|preview|trailer|rewards?|campaign|website|maintenance)\b/.test(rest)
    && /\b(?:integrated strategies|reclamation algorithm|side ?story|story collection|event|open|opens|launch|rerun|available)\b/.test(rest));
}

/** A numbered section may announce a permanent theme inside a different event's article. */
export function websiteFor(posts, { title, startAt }) {
  return posts.find(post => Math.abs(post.publishTime - Date.parse(startAt)) <= 31 * DAY
    && [post.title, ...post.lines.filter(line => /^\d{2}\s/.test(line)).map(line => line.slice(3))].some(line => namesLaunch(line, title)));
}

/** Materialize only existing event pages' news, never pack/reward or board rows. A later
 * website notice takes precedence even if X or its importer was unavailable this run. */
export function addSocialNews(rewards, events, posts, launches) {
  for (const launch of launches) {
    const { name, title, startAt, sources } = launch;
    if (!events.some(event => event.name === name && event.global?.startAt === startAt)
        || websiteFor(posts, launch)) continue;
    const entry = rewards[name] ??= { activity: null, groups: [] };
    const seen = new Set(entry.groups.filter(group => group.kind === 'news').map(group => group.source));
    const primary = sources.find(row => row.label === 'Official trailer') ?? sources[0];
    const displayed = launch.themeId ? [primary] : sources;
    for (const [i, { id, publishedAt, label, photos }] of displayed.entries()) {
      if (seen.has(statusUrl(id))) continue;
      seen.add(statusUrl(id));
      const heading = title + ' — ' + label + (displayed.length > 1 ? ' ' + (i + 1) : '');
      const art = launch.themeId ? [] : photos.map(({ url }) => ({ url, at: 1 }));
      entry.groups.push({ kind: 'news', title: heading, source: statusUrl(id), published: publishedAt,
        items: [], lines: [`Global launch on ${launch.when}.`], art });
    }
  }
}
