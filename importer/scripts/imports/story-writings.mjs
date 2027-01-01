/** Offline text-only companion. Run
 * node importer/scripts/imports/story-writings.mjs <ArknightsGamedata checkout> [regional Git object store]
 * using the same immutable revision as the English reader. Do not change
 * the script catalogue, episode IDs, choice paths or progress. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { exploration, soloActions } from './story-writings-events.mjs';

const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const storyPackage = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
const root = new URL('../../', import.meta.url);
const locales = ['en', 'jp', 'kr', 'cn', 'tw'];
const values = Object.values;
const sorted = (obj, key = 'sortId') => values(obj).sort((a, b) => a[key] - b[key]);
const copy = (...parts) => parts.flat().filter(part => typeof part === 'string' && part.trim())
  .map(part => part.replace(/<\/?(?:color(?:=#[\da-f]+)?|i|b)>|<@[\w.]+>|<\/>/gi, '').replace(/\\n|\r\n?/g, '\n').trim())
  .join('\n\n') || undefined;

function source(repo, objects, lang) {
  const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], {
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, maxBuffer: 90 * 1024 * 1024,
  });
  const read = file => {
    const oid = git(repo, 'rev-parse', '--verify', revision + ':' + lang + '/gamedata/' + file).toString().trim();
    assert.match(oid, /^[0-9a-f]{40}$/);
    return git(lang === 'en' ? repo : objects, 'cat-file', 'blob', oid).toString('utf8');
  };
  return { table: name => JSON.parse(read('excel/' + name + '.json')), read };
}

// Explicit archive references, not audio files. Match the entire character
// and voice pair and preserve each node's own clip order.
export function transcript(clips, words, position) {
  return copy(sorted(clips, position).map(({ charId, voiceId }) => {
    const line = words[charId + '_' + voiceId];
    assert(line?.voiceText && line.charId === charId && line.voiceId === voiceId, charId + '/' + voiceId);
    return line.voiceText;
  }));
}

function episodes({ activity, words, en, stage, mentioned }) {
  const archive = activity.missionArchives.mission_archive_main_14;
  const english = en.missionArchives.mission_archive_main_14;
  const recordings = archive.nodes.map(node => {
    const reference = english.nodes.find(entry => entry.nodeId === node.nodeId);
    return { id: node.nodeId, title: node.title, condition: copy(node.unlockDesc),
      after: mentioned('main_14', reference.unlockDesc), text: transcript(node.clips, words, 'index') };
  });
  const hidden = activity.fifthAnnivExploreData;
  const stages = sorted(hidden.exploreStageData, 'stageNum');
  const main14 = {
    recordings,
    hidden: [{ id: archive.topicId, text: transcript(archive.hiddenClips, words, 'index') }],
    squads: values(hidden.exploreGroupData).map(row => ({ id: row.id, title: row.name, text: copy(row.desc) })),
    fronts: stages.filter(row => row.name).map(row => ({
      id: row.id, title: row.name, text: copy(row.desc), failure: copy(row.stageFailureDescription),
    })),
    objectives: stages.flatMap(area => values(hidden.exploreTargetData)
      .filter(row => row.linkStageId === area.id).map(row => ({
        id: row.id, title: row.name, subtitle: row.endName || undefined, after: stage(row.lockedLevelId),
        text: copy(row.desc), success: copy(row.successDesc),
      }))),
    incidents: values(hidden.exploreEventData).map(event => ({
      id: event.id, title: event.name, subtitle: event.typeName, text: copy(event.desc),
      options: event.choiceIds.map(id => {
        const choice = hidden.exploreChoiceData[id];
        assert.equal(choice.eventId, event.id);
        return { id, title: choice.name, text: copy(choice.desc),
          success: copy(choice.successDesc), failure: copy(choice.failureDesc) };
      }),
    })),
    dispatches: stages.flatMap(area => sorted(hidden.broadcastData, 'eventCount')
      .filter(row => row.stageId === area.id).map(row => ({ id: row.id, title: area.name || undefined, text: copy(row.content) }))),
  };
  const terminal = activity.anniv7thData;
  const main17 = {
    clues: sorted(terminal.clueGroupData).flatMap(group => sorted(terminal.clueData)
      .filter(row => row.clueGroupId === group.clueGroupId).map(row => ({
        id: row.clueId, title: row.clueName, subtitle: [group.clueGroupName, row.clueOwner].filter(Boolean).join(' · '),
        text: copy(row.clueDesc), condition: copy(row.unlockDesc),
        after: mentioned('main_17', en.anniv7thData.clueData[row.clueId].unlockDesc),
      }))),
    terminal: terminal.displayNodeData.map(({ nodeType, displayData }) => ({
      id: nodeType, text: transcript(displayData, words, 'sortId'),
    })),
  };
  return { main_14: main14, main_17: main17 };
}

function kazimierz({ act, meta, stage }) {
  const maria = sorted(act('act13d5').newsInfoList, 'newsSortId').map(news => ({
    id: news.newsId, title: news.newsTitle, subtitle: news.styleInfo.typeName,
    after: stage(news.preposedStage), text: copy(news.newsText),
  }));
  const nl = act('act13side');
  const resources = meta.actArchiveResData;
  const archive = meta.actArchiveData.components.act13side;
  const timeline = sorted(archive.timeline.timelineList, 'timelineSortId');
  function prestige(id) {
    const lock = nl.archiveItemUnlockData[id];
    const org = nl.orgDataMap[lock.param1];
    assert(lock.unlockCondition === 'PRESTIGE' && org.prestigeList.some(row => row.rank === lock.param2));
    return { prestige: org.orgName + ' · ' + lock.param2 };
  }
  const news = timeline.flatMap(date => (date.newsIdList ?? []).map(id => {
    const row = resources.news[id];
    assert.equal(archive.news.news[id].newsId, row.id);
    return { id, title: row.desc, subtitle: [date.timelineDes, row.newsAuthor || row.newsFormat.typeName].filter(Boolean).join(' · '),
      text: copy(row.newsText), ...prestige(id) };
  }));
  const diaries = timeline.flatMap(date => (date.storyIdList ?? []).map(id => {
    const row = resources.stories[id];
    assert.equal(archive.story.stories[id].storyId, row.id);
    return { id, title: row.desc, subtitle: row.date, text: copy(row.text), ...prestige(id) };
  }));
  const commissions = values(nl.orgDataMap).flatMap(org => sorted(org.orgSectionList)
    .flatMap(section => section.groupData.missionList.map(id => {
      const job = nl.longTermMissionDataMap[id];
      assert.equal(job.groupId, section.groupData.groupId);
      return { id, title: job.missionName, subtitle: section.sectionName, text: copy(job.finishedDesc) };
    })));
  const representatives = values(nl.orgDataMap).flatMap(org => org.principalIdList.map(id => {
    const row = nl.principalDataMap[id];
    return { id, title: row.principalName, subtitle: org.orgName, text: copy(row.principalDescList) };
  }));
  return { act13d5: { news: maria }, act13side: { news, diaries, commissions, representatives } };
}

function columbia({ act, meta, stage, enAct }) {
  const lt = act('act25side');
  const reports = sorted(meta.actArchiveData.components.act25side.story.stories, 'storySortId').map(({ storyId }) => {
    const report = meta.actArchiveResData.stories[storyId];
    const unlock = lt.archiveItemData[storyId];
    const job = lt.areaMissionData[unlock.itemUnlockParam];
    assert(unlock.itemUnlockType === 'MISSION' && job.archiveItems.includes(storyId));
    const code = stage(job.stageId);
    // A mission can suggest a stage while actually requiring any five clears.
    // Never turn its jump destination into a specific reading prerequisite.
    const mentions = enAct('act25side').areaMissionData[job.id].desc.includes(code);
    return { id: storyId, title: report.desc, subtitle: lt.areaInfoData[job.areaId].areaName,
      text: copy(report.text), condition: copy(job.desc), after: mentions ? code : undefined };
  });
  const facilities = sorted(lt.areaInfoData).map(area => ({
    id: area.areaId, title: area.areaName, text: copy(area.areaInitialDesc), outcome: copy(area.areaEndingDesc),
    condition: copy(lt.areaMissionData[area.finalId].desc),
  }));
  return { reports, facilities };
}

function laterano({ act, meta, stage, read }) {
  const mt = act('act42side');
  const clients = sorted(mt.trustorData);
  const orders = clients.flatMap(client => client.taskList.map(id => {
    const row = mt.taskData[id];
    assert.equal(row.trustorId, client.trustorId);
    return { id, title: row.taskName, subtitle: client.trustorName, text: copy(row.taskContent),
      outcome: copy(row.afterTaskContent), condition: copy(row.taskDesc), after: stage(row.stageId) };
  }));
  const firearms = clients.map(client => {
    const row = mt.gunData[client.gunId];
    return { id: row.gunId, title: row.gunName, subtitle: client.trustorName, text: copy(row.gunContent) };
  });
  const workshop = sorted(meta.actArchiveData.components.act42side.challengeBook.stories).map(({ storyId, sortId }) => {
    assert.equal(mt.fileData[storyId].sortId, sortId);
    const row = meta.actArchiveResData.challengeBooks[storyId];
    assert.match(row.textId, /^Activities\/act42side\/mark\/mark[1-5]$/i);
    return { id: storyId, title: row.storyName, text: copy(read('story/' + row.textId.toLowerCase() + '.txt')) };
  });
  return { orders, firearms, workshop };
}

export function buildWritings(repo, objects = repo) {
  assert(repo, 'Pass a local ArknightsGamedata checkout');
  const base = source(repo, objects, 'en');
  const en = base.table('activity_table');
  const stageData = base.table('stage_table').stages;
  const reviews = base.table('story_review_table');
  const partList = JSON.parse(fs.readFileSync(new URL('story-catalogue-supplement.json', root)));
  assert.equal(partList.revision, revision);
  const routes = partList.entries.find(entry => entry.id === 'act21side').sections;
  const activityFor = (table, id) => table.activity[table.basicInfo[id].type][id];
  const helpers = {
    en, enAct: id => activityFor(en, id), reviews, routes, sorted, copy,
    stage(id) {
      if (!id) return;
      const code = stageData[id]?.code;
      assert(code, 'No stage code for ' + id);
      return code;
    },
    mentioned(id, condition) {
      // Use an explicit stage in the English unlock condition only if the
      // same code exists in this story review. Do not invent a stage number.
      const words = condition?.match(/\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b/g) ?? [];
      const matches = words.filter(code => reviews[id].infoUnlockDatas.some(row => row.storyCode === code));
      return matches.length === 1 ? matches[0] : undefined;
    },
  };
  return locales.map(language => {
    const { table, read } = source(repo, objects, language);
    const activity = language === 'en' ? en : table('activity_table');
    const context = { ...helpers, read, activity, act: id => activityFor(activity, id),
      meta: table('story_review_meta_table'), words: table('charword_table').charExtraWords };
    const chapters = { ...kazimierz(context), act17side: exploration(context), act21side: soloActions(context),
      act25side: columbia(context), act42side: laterano(context), ...episodes(context) };
    return { version: 1, revision, package: storyPackage, language, chapters };
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const output = new URL('story-writings/', root);
  const results = buildWritings(process.argv[2], process.argv[3]);
  fs.mkdirSync(output, { recursive: true });
  for (const result of results) {
    const body = JSON.stringify(result) + '\n';
    fs.writeFileSync(new URL(result.language + '.json', output), body);
    console.log(result.language, Buffer.byteLength(body));
  }
}
