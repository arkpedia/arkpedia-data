import { timoSandboxRows } from './timo-library.mjs';

// Relaunch Anchor's anonymous parts follow the English archive order
// at 40b8daff. A reordered table needs review before assigning bookmarks.
// Nested UI, training and battle scripts have no numbered reader sections.
const id = 'sandbox_2';
const keys = ['entry', 'ending_1', 'ending_2', 'ending_3', 'ending_4', 'xb2smy', 'xb2amy']
  .map(suffix => `Obt/SandboxPerm/${id}/${id}_${suffix}`);

export function importNativeSandbox({ library, sandbox, stories, readEpisode, previous, now, hold }) {
  const topic = sandbox?.basicInfo?.[id];
  const start = topic?.topicStartTime;
  const before = previous(id);
  const incomplete = reason => {
    if (before !== undefined) throw Error(`Incomplete published English chapter: ${id}. ${reason}`);
    hold(id, reason);
  };
  if (!Number.isSafeInteger(start) || start <= 0 || !(start * 1000 <= now)) {
    if (before !== undefined) throw Error('Invalid published English opening date: ' + id);
    return;
  }
  const entries = library.entries.filter(entry => entry.id === id);
  const slots = library.chapters[id];
  if (topic.topicId !== id || !topic.topicName || entries.length !== 1 ||
      entries[0].category !== 'sandbox' || entries[0].title !== topic.topicName ||
      entries[0].url !== `https://arknights.timo.beer/story.html#sandbox&${id}&0`) {
    return incomplete('The English sandbox topic and external catalogue no longer match.');
  }
  const archive = Object.keys(stories ?? {}).filter(key => /^obt\/sandboxperm\/sandbox_2\/[^/]+$/i.test(key));
  if (archive.length !== keys.length || archive.some((key, i) => key !== keys[i])) {
    return incomplete('The English sandbox archive has missing, extra or reordered scripts.');
  }
  for (const key of archive) {
    const story = stories[key];
    if (story?.id !== key || story.disabled !== false || story.videoResource !== false ||
        story.trigger?.type !== 'CUSTOM_OPERATION') return incomplete('Check the English sandbox story metadata for ' + key + '.');
  }
  const rows = timoSandboxRows(id, archive);
  // The existing catalogue owns the URLs and indices. A changed label,
  // moved path or extra slot requires review before replacing that mapping.
  if (slots?.length !== rows.length || rows.some(({ storyName }, i) => {
    const slot = slots[i];
    return slot?.length !== 4 || slot[0] !== i || slot[1] !== '' || slot[2] !== storyName || slot[3] !== '';
  })) return incomplete('The sandbox catalogue bookmarks have changed.');
  const matches = (section, i) => section?.path === rows[i].storyTxt && section.title === rows[i].storyName &&
    section.code === '' && section.tag === '';
  if (before !== undefined && (!Array.isArray(before) || before.length !== rows.length || !before.every(matches))) {
    return incomplete('The published scripts no longer match the sandbox bookmarks.');
  }
  const sections = rows.map(readEpisode);
  const missing = sections.findIndex((section, i) => !matches(section, i) || !section.text?.trim());
  if (missing !== -1) return incomplete('Missing or invalid English sandbox script ' + rows[missing].storyTxt + '.');
  return { id, sections };
}
