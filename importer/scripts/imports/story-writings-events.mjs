import assert from 'node:assert/strict';

// A reader hint may follow an unambiguous mainline edge back to an actual
// story/battle. A detached or multiply sourced node gets no inferred hint.
export function precedingStage(steps, direct) {
  const previous = new Map();
  for (const { focusNodeId, nodeId } of steps) {
    if (focusNodeId) previous.set(focusNodeId, previous.has(focusNodeId) ? null : nodeId);
  }
  return start => {
    const seen = new Set();
    let id = start;
    while (id && !seen.has(id)) {
      seen.add(id);
      if (direct.has(id)) return direct.get(id);
      id = previous.get(id);
    }
  };
}

export function exploration({ act, meta, stage, reviews, copy, sorted }) {
  const sn = act('act17side');
  const archive = meta.actArchiveData.components.act17side;
  const resources = meta.actArchiveResData;
  const direct = new Map();
  for (const node of Object.values(sn.storyNodeDataMap)) {
    const scripts = reviews.act17side.infoUnlockDatas.filter(row => row.storyTxt === node.storyId);
    assert.equal(scripts.length, 1, node.storyId);
    direct.set(node.nodeId, scripts[0].storyCode);
  }
  for (const node of Object.values(sn.battleNodeDataMap)) direct.set(node.nodeId, stage(node.stageId));
  const after = precedingStage(Object.values(sn.mainlineDataMap), direct);
  const place = node => sn.placeDataMap[node.placeId].placeDesc;
  function owner(id, type, chapter) {
    const lock = sn.archiveItemUnlockDataMap[id];
    assert(lock?.itemId === id && lock.itemType === type && lock.unlockCondition === 'NODE', id);
    if (chapter) assert.equal(lock.chapterId, chapter, id);
    return sn.nodeInfoDataMap[lock.nodeId];
  }
  const logs = Object.entries(archive.log).sort(([, a], [, b]) => +a.displayId - +b.displayId)
    .flatMap(([chapter, book]) => book.logs.map(id => {
      const node = owner(id, 'LOG', chapter);
      const log = resources.logs[id];
      assert.equal(log.logId, id);
      return { id, title: sn.storyNodeDataMap[node.nodeId]?.storyName ?? place(node),
        subtitle: book.displayId + ' · ' + book.chapterName, text: copy(log.logDesc), after: after(node.nodeId) };
    }));
  const landmarks = sorted(archive.landmark, 'landmarkSortId').map(({ landmarkId: id }) => {
    const node = owner(id, 'LANDMARK');
    const entry = resources.landmarks[id];
    return { id, title: entry.landmarkName, subtitle: place(node), text: copy(entry.landmarkDesc), after: after(node.nodeId) };
  });
  // Preserve the distinct texts seen on an initial visit, after an event
  // and for optional alternatives. No outcome is chosen on the user's behalf.
  const event = id => {
    const row = sn.eventDataMap[id];
    assert.equal(row.eventId, id);
    return copy(row.eventDesList);
  };
  const encounters = sorted(sn.nodeInfoDataMap).flatMap(node => {
    const id = node.nodeId;
    const base = { id, title: place(node), after: after(id) };
    const encounter = sn.eventNodeDataMap[id];
    if (encounter) return [{ ...base, text: event(encounter.eventId), outcome: event(encounter.endEventId) }];
    const choice = sn.choiceNodeDataMap[id];
    if (choice) return [{ ...base, text: copy(choice.choiceDesList),
      options: choice.optionList.map(option => ({ id: option.eventId, title: option.des, text: event(option.eventId) })) }];
    const find = sn.treasureNodeDataMap[id] ?? sn.techNodeDataMap[id];
    if (find) return [{ ...base, text: copy(find.treasureDesList ?? find.techDesList), outcome: event(find.endEventId) }];
    const landmark = sn.landmarkNodeDataMap[id];
    if (landmark) return [{ ...base, text: copy(landmark.landmarkDesList) }];
    const story = sn.storyNodeDataMap[id];
    return story ? [{ ...base, text: copy(story.storyDesList) }] : [];
  });
  // Four additional *_lock records in the table have no attached place.
  // A similar-looking ID does not establish an association.
  const notices = Object.values(sn.placeDataMap).filter(row => row.lockEventId).map(row => ({
    id: row.lockEventId, title: row.placeDesc, text: event(row.lockEventId),
  }));
  return { logs, landmarks, encounters, notices };
}

// The native supplement contains 90 scripted tasks and 18 distinct
// continuations. Link by the full script address and keep the original
// sparse section index. Option edges can converge on a shared destination.
export function actionLinks(data, routes) {
  const index = new Map(routes.map(row => [row.path, row.index]));
  assert.equal(index.size, routes.length);
  const options = Object.values(data.optionInfoMap);
  const linked = new Set();
  function visit(raw, caption, list) {
    const path = raw.toLowerCase();
    if (linked.has(path)) return;
    const part = index.get(path);
    assert(Number.isSafeInteger(part), 'Unknown solo action ' + path);
    linked.add(path);
    list.push({ part, path, caption });
    for (const option of options) {
      if (option.optionScript.toLowerCase() !== path || !option.optionGoToScript || option.isLeaveOption) continue;
      visit(option.optionGoToScript, option.optionDesc, list);
    }
  }
  return {
    ring(row) {
      const list = [];
      for (const taskId of row.taskIdList) {
        const task = data.taskInfoMap[taskId];
        assert.equal(task.taskRingId, row.taskRingId);
        if (task.taskType === 'BATTLE') continue;
        assert.equal(task.taskType, 'AVG');
        visit(data.avgTaskMap[taskId].taskAvg, data.pointDataMap[task.placeId].pointName, list);
      }
      return list;
    },
    complete() { assert.equal(linked.size, routes.length, 'Detached solo actions'); },
  };
}

export function soloActions({ activity, en, copy, sorted, stage, routes, mentioned }) {
  const data = activity.siracusaData;
  const cards = sorted(data.charCardMap, 'sortIndex');
  const conditions = row => ({ condition: copy(row.gainDesc),
    after: mentioned('act21side', en.siracusaData.charCardMap[row.charCardId].gainDesc) });
  const profiles = cards.map(row => ({
    id: row.charCardId, title: row.charCardName, subtitle: row.charCardTitle, ...conditions(row),
    text: copy(row.charCardDesc), outcome: copy(row.fullCompleteDes),
  }));
  const actions = actionLinks(data, routes);
  const solos = cards.flatMap(row => row.taskRingList.map(id => {
    const ring = data.taskRingMap[id];
    assert.equal(ring.charCardId, row.charCardId);
    const links = actions.ring(ring);
    return { id, title: row.charCardName + ' · ' + ring.sortIndex, text: copy(ring.ringText),
      ...conditions(row), links: links.length ? links : undefined };
  }));
  actions.complete();
  const locations = Object.values(data.areaDataMap).flatMap(area => area.pointList.map(id => {
    const point = data.pointDataMap[id];
    assert.equal(point.areaId, area.areaId);
    return { id, title: point.pointName, subtitle: area.areaName, text: copy(point.pointDesc),
      after: area.unlockType === 'STAGE_UNLOCK' ? stage(area.unlockStage) : undefined };
  }));
  const possessions = Object.values(data.itemInfoMap).map(row => ({
    id: row.itemId, title: row.itemName, subtitle: row.itemItalyName, text: copy(row.itemDesc),
  }));
  const evidence = Object.values(data.itemCardInfoMap).map(row => ({
    id: row.cardId, title: row.cardName, text: copy(row.cardDesc),
  }));
  const reviews = sorted(data.operaInfoMap).flatMap(opera => Object.values(data.operaCommentInfoMap)
    .filter(row => row.referenceOperaId === opera.operaId)
    .sort((a, b) => a.columnIndex - b.columnIndex || a.columnSortId - b.columnSortId)
    .map(row => ({ id: row.commentId, title: row.commentTitle, subtitle: opera.operaName + ' · ' + row.score,
      text: copy(row.commentContent) })));
  return { profiles, solos, locations, possessions, evidence, reviews };
}
