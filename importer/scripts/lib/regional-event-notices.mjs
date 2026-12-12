import fs from 'node:fs';

// Some campaigns have no client activity ID and use unrelated publisher titles.
export const reviewed = JSON.parse(fs.readFileSync(new URL('../../config/regional-event-notices.json', import.meta.url), 'utf8')).entries;

export function reviewedGlobalEvent(post) {
  return reviewed.find(row => row.server === 'en' && row.timingSource === post.url && row.title === post.title)?.event;
}
