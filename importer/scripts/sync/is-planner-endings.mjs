// Route notes reviewed against Terra Wiki's Endings sections (links in the output).
// IDs rather than list positions: Sami has an additional Deep Investigation record.
const routes = {
  ro_ending_1: [
    'Pass on the Worn-out Puppet, Abrupt Realization and Act 1.',
    'Defeat Lucian in The Point of No Return on 5F.',
  ],
  ro_ending_2: [
    'First finish Crimson Finale on Formal Investigation.',
    'In Reprieve? spend 1 Hope to investigate and take the Worn-out Puppet.',
    'Optional • In Crazy Puppets protect it three times for 3 Life Points. Take Useless Scissors and ask for a name in Reprieve to stop the boss regenerating.',
    'Avoid Abrupt Realization and Act 1. Clear All I Ask of You on 5F.',
  ],
  ro_ending_3: [
    'First finish Ridiculous Comedy on Formal Investigation.',
    'Before the 3F boss, accept the outfit in Attending a Banquet. Pick Stand-in Actor from the boss rewards.',
    'In A Gathering of Followers enter through the doors for Abrupt Realization. Skip Act 1.',
    'Clear 5F and finish Twisted Every Way on 6F.',
  ],
  ro_ending_4: [
    'Finish a Formal Investigation run after Expansion II.',
    'By 3F, eavesdrop in Don’t Disturb Them and win Bound by Self for Dance of the Condemned.',
    'From 4F, inspect the writing in Revenge Story and win Observation for Act 1. Avoid Abrupt Realization.',
    'After 5F, clear New Chapter on 6F.',
  ],
  ro2_ending_1: [
    'Follow the ordinary route to 5F and win Curse of Cognition.',
  ],
  ro2_ending_2: [
    'First finish Precious Days on Surging Waves.',
    'In Delusions of Lunacy spend 2 Hope on Rage, or roll 2+ when calling out, to get Breath of the Tide.',
    'Keep the Tide-Hunt Knight alive through 4F. Regressed Rocinante means the route failed.',
    'Optional • Breaking free in The Knight Persists cuts the DEF of both the ally and boss by 80%.',
    'Defeat the Last Knight in Fate’s Favored Child on 5F.',
  ],
  ro2_ending_3: [
    'First finish Age of the Silence on Surging Waves.',
    'Dive in The Beginning to get Bishop’s Research. Preserve at least 20 Light.',
    'Search the garden in Caerula Animus to open 6F. Paean offers an optional Last Refrain.',
    'After 5F, clear Destiny of We Many.',
  ],
  ro2_ending_4: [
    'Finish a Surging Waves run after Expansion II.',
    'In The Beginning ask about Caerula to get Caerula Memory. Stopping the process in Caerula Ritual can restore 30 Light.',
    'In Sublimation take the available reward. At 90+ Light it is Determination, at 50–89 Vigil, and at 0–49 Hesitation.',
    'Clear Glory of Humanity on 6F.',
  ],
  ro3_ending_1: [
    'At Crossing Sami’s Arm proceed without the helmet. Avoid opening a further floor.',
    'Clear Lofty Silverfrost on 5F. At Braving Nature 12+ you may get Ice-Cold Image instead.',
  ],
  ro3_ending_2: [
    'First finish To Talk with the Mountains.',
    'At Lost and Found take 4 Collapse for Scar and Void. Declare them together before Crossing Sami’s Arm on an eligible node away from bosses.',
    'Search the camp in Shattered Omen for Treescar Helm. Wear it at Crossing Sami’s Arm.',
    'Clear Sami’s Entropy on 5F or its harder variant Hollow Visage.',
  ],
  ro3_ending_3: [
    'First finish Winterfall.',
    'Ask Valarqvin at Scout for Routeweave Net. On the next floor take the bottom path through an Emergency Operation.',
    'Hold the flower in Pessimist’s Cage for Boundless Gift, then clear 5F.',
    'Finish Gardener on 6F or its harder variant Sentinel.',
  ],
  ro3_ending_4: [
    'Finish a run after Expansion II. Find Horizon Invitation, often available for 1 Ingot at the trader.',
    'Show it in Change outside the Secluded Passage. Clear Illusions in the Sand to get Dimensional Fluid.',
    'In Dust of Eternity, prepare for Reconstruction. Amma’s Affection bypasses costs. Otherwise reserve 3 Index, 50 Ingots and 20 Hope or accept trade-offs.',
    'Clear Sands of Time or the harder Enter Eternity.',
  ],
  ro4_ending_1: [
    'Avoid Time and Light, Anasa’s Karma and the Endless Key.',
    'Choose Owwie! in Final Page on 5F. Clear Emergency Lecture or Cognitive Correction.',
  ],
  ro4_ending_2: [
    'First finish The End? Skip the keys to later floors.',
    'In Coronation have the two rulers crown one another. Combine Pure-White Petals with Wordless Deed at False to Truth for Pledge of Babel.',
    'Optional • Choosing Amiya in Courtyard of the Departed grants Ten Rings to weaken the shadows.',
    'Name the kings in Final Page on 5F and clear Court Visit or The Court of Souls.',
  ],
  ro4_ending_3: [
    'First finish The End? Avoid Anasa’s Karma and the Endless Key.',
    'Take the square box at Lost and Found for Prophet Horn. Save 2 Plans to fill the gap in Truth to Be Told.',
    'In the Bizarre Fragment, pull the trigger in The Dissident’s Sound for Time and Light. Survive Victory Rewind.',
    'After 5F, finish Holy City in Radiant Zenith.',
  ],
  ro4_ending_4: [
    'Finish a run after Expansion I. Avoid Time and Light and the Endless Key.',
    'At Lost and Found choose the lotus petal and give up all Ingots for Petal.',
    'Spend 2 Plans at Face-Off to use the petal. In The Boat Home defeat Padmasana of Rebirth for Anasa’s Karma.',
    'After 5F, clear The Dharma Sermon.',
  ],
  ro4_ending_5: [
    'Finish a run after Expansion II. Accept the vision in Omen in the Void for Prophetic Image.',
    'Kill Finale Cadence for Despair. At False to Truth each Plan can advance it to Salvation, then Stasis.',
    'Forge the Endless Key in All or Nothing using any of these three. Each carries a different penalty.',
    'After 5F or 6F, win Fate’s Finale in Endless Rest.',
  ],
  ro5_ending_1: [
    'Avoid Inkless Scroll, Cloud & Paint and Little Moji.',
    'Begin the ordinary rite at Memorial Hall Entrance and win The Suppression of Sui on 5F.',
  ],
  ro5_ending_2: [
    'First finish Orderly Placation. Skip the items that extend the route past 5F.',
    'In Sui’s Remnant Consciousness, visit Butterfly of Elm. Paying 30 Ingots guarantees Ink of the Hidden Butterfly. Sending her back with all your Ingots can fail.',
    'Damage the Body of Sui across battles until it reaches half HP. Secure Carved Inkstick Remnant before Memorial Hall Entrance.',
    'Offer the inkstick there and clear Words Past Like Smoke.',
  ],
  ro5_ending_3: [
    'First finish Scroll of Scars. Avoid Inkless Scroll and Little Moji.',
    'Bring at least five Candleguests to A Game of Weiqi in Sui’s Remnant Consciousness. Overturn and take the board for Unflinching Masterplan.',
    'At Pathfinder burn the board and clear Clarity for Cloud & Paint.',
    'After 5F, take only Candleguests into The Sui Strategist at Shimo Tomb.',
  ],
  ro5_ending_4: [
    'Finish a run after Expansion I. Avoid Little Moji.',
    'Spend 5 Life Points for Unsealed Case at the first Trade in Sui’s Remnant Consciousness.',
    'Request a carrier at Scout. Send an operator into the scroll to get Inkless Scroll. Send more at later Scouts to build your final team.',
    'Survive the harder 5F fight. Only operators sent into the scroll return for The Last Hunt at Mingmie Peak.',
  ],
  ro5_ending_5: [
    'Finish a run after Expansion II. At a Tavern in Sui’s Remnant Consciousness spend 5 Life Points on Memory Scope.',
    'Inspect the instrument at Wander into Wonderland. Clear Recorded Memory for Little Moji.',
    'At Laiqu Point choose Shuo’s form in Strategizing for Defining the World or follow the shadow for a variant of Stasis. Win the final battle.',
  ],
  // Original CN walkthroughs from prts.wiki (Dec 2026). Keep these strings unchanged:
  // existing checklists store the full original step text as their key.
  ro6_ending_1: [
    'Carry neither 【怦然信标】 nor 【祭日之契】 through 5F.',
    'Win 【永无安宁】 on 5F, or its Hunt version 【痛苦将息】.',
  ],
  ro6_ending_2: [
    'First finish 【强制重启】.',
    'Get a 【沙盘】: α from the informant event on 2F–4F (deployment cost +2), or β from a 2F–3F shop for 1 Ingot (deployment cost +3). With both, the right node on 5F is marked.',
    'On 5F find 【窥视箱中】 among the three Fate nodes and choose 【保护证据，查缴那些机器！】. The node becomes the boss and cannot be left, so prepare first.',
    'Without 【怦然信标】 or 【祭日之契】, win 【混沌源阶理论】.',
  ],
  ro6_ending_3: [
    'First finish 【强制重启】.',
    'On 2F–4F at 【先行一步】 choose 【尝试探索树的源头】 and send an operator. They return with 2 Hope and 【怦然信标】 (operator HP −40%, enemy HP +20%).',
    'Optional • Before the last floor, collect 【击坠“神明”】, 【焚毁“文明”】 and 【湮没“光明”】 at the marked nodes, then submit them at the Fate node beside the start of Source Confluence to weaken the boss.',
    'Clear 5F, then win 【畸症】 on Source Confluence.',
  ],
  ro6_ending_4: [
    'Finish a run after Expansion I.',
    'On 1F or 2F at 【险路尽头】 choose 【帮助倒下的探险家同伴】 and pay 10 Ingots for 【谒日之祈】.',
    'From 3F reach the separate 【熄日余径】 area with a crafted item. Keep the Explorer alive, then press the red button at its Fate node and protect them for 4 minutes in 【灰坑】 for 【祭日之契】.',
    'Clear 5F, then win 【熄日】 on What the Blind See.',
  ],
};

// Global supplies names, never the route logic. Resolve the references on every
// import. Short descriptions cover missing records without inventing game labels.
function globalIS7Routes(details) {
  const relic = n => details.items?.['rogue_6_relic_final_' + n];
  const item = (n, fallback) => relic(n)?.name || fallback;
  const stage = (id, fallback) => details.stages?.['ro6_' + id]?.name || fallback;
  const scene = (id, fallback) => details.choiceScenes?.['scene_ro6_' + id + '_enter']?.title || fallback;
  const choice = (id, fallback) => {
    const title = details.choices?.['choice_ro6_' + id]?.title;
    return title ? '“' + title + '”' : fallback;
  };
  const node = (id, fallback) => details.nodeTypeData?.[id]?.name || fallback;
  const prophecy = node('STORY', 'story');
  const first = 'Complete ' + (details.endings.ro6_ending_1?.name || 'the first ending') + ' first.';
  const beacon = item(3, 'the Scout route relic');
  const avoid = details.endings.ro6_ending_4
    ? [beacon, item(8, 'the fourth ending’s relic')].join(' or ') : beacon;
  const zone = details.zones?.zone_6?.name || 'the extra floor';
  // Link only the RELIC rows that buildRuns includes in run.artifacts. The
  // picker owns their labels, effects and icons. Route advice is per step.
  const link = (n, how, kind) => {
    const row = relic(n);
    return row?.type === 'RELIC' ? { id: row.id, how, ...(kind && { kind }) } : null;
  };
  const scout = `At ${scene('scout', 'the tree encounter')} on Floors 2–4, choose ${choice('scout_3', 'the option to investigate the tree’s origin')} and send an operator.`;
  const escort = `Protect the explorer for 4 minutes in ${stage('s_1', 'the escort battle')} after pressing the red button.`;
  const excluded = [link(3, scout, 'avoid')];
  if (details.endings.ro6_ending_4) excluded.push(link(8, escort, 'avoid'));
  const stepItems = {
    ro6_ending_1: [excluded, []],
    ro6_ending_2: [[], [
      link(1, `At ${scene('bomb1', 'the informant event')} on Floors 2–4, choose ${choice('bomb1_1', 'the first option')}.`),
      link(2, `Buy it for 1 Ingot at a ${node('BATTLE_SHOP', 'shop')} on Floor 2 or 3.`),
    ], [], excluded],
    ro6_ending_3: [[], [link(3, scout)], [
      link(4, `At ${scene('chimera2', 'the marked encounter')}, choose ${choice('chimera2_1', 'the option to give up your Ingots')} to spend all your Ingots.`, 'optional'),
      link(6, `At ${scene('sacrifice2', 'the marked encounter')}, choose ${choice('sacrifice2_20', 'the option to restore civilization')} and give up 2 random Natives. Choose ${choice('sacrifice2_21', 'the option to await the results')}.`, 'optional'),
      link(5, `Collect it at the marked node before the final floor. Hand it in at ${scene('end3', 'the ritual')} to reduce the boss’s damage.`, 'optional'),
    ], []],
    ro6_ending_4: [[], [link(7, `At ${node('FINAL', 'the exit node')} on Floor 1 or 2, pay 10 Ingots to help the explorer.`)], [link(8, escort)], []],
  };
  const steps = {
    ro6_ending_1: [
      `Reach the end of Floor 5 without picking up ${avoid}.`,
      `Clear ${stage('b_4', 'the default boss stage')} or its alternate version, ${stage('b_4_b', 'the alternate boss stage')}.`,
    ],
    ro6_ending_2: [
      first,
      `Get ${item(1, 'the first model')} (+2 DP cost) by choosing ${choice('bomb1_1', 'the first option')} at ${scene('bomb1', 'the informant event')} on Floors 2–4, or buy ${item(2, 'the second model')} (+3 DP cost) for 1 Ingot on Floors 2–3. Having both marks the correct node on Floor 5.`,
      `Find ${scene('end2', 'the machine encounter')} among the three ${prophecy} nodes on Floor 5. Prepare for the boss fight before you choose ${choice('end2_1', 'the option to seize the machines')} because you cannot leave afterward.`,
      `Clear ${stage('b_5', 'the second boss stage')} without ${avoid}.`,
    ],
    ro6_ending_3: [
      first,
      `On Floors 2–4, visit a ${node('EXPEDITION', 'scouting')} node. At ${scene('scout', 'the tree encounter')}, choose ${choice('scout_3', 'the option to investigate the tree’s origin')} and send an operator. They return with 2 Hope and ${beacon} (allied HP −40%, enemy HP +20%).`,
      `Optional • Collect ${item(4, 'the first weakening relic')}, ${item(6, 'the second weakening relic')} and ${item(5, 'the third weakening relic')} at the marked nodes before the last floor. Hand them in at the ${prophecy} node near the start of ${zone} to weaken the boss.`,
      `Clear Floor 5, then beat ${stage('b_6', 'the boss')} on ${zone}.`,
    ],
    ro6_ending_4: [
      'Finish a run after Expansion I.',
      `On Floor 1 or 2 at ${node('FINAL', 'the exit node')}, choose ${choice('final1_8', 'the option to help the fallen explorer')} and pay 10 Ingots for ${item(7, 'the explorer’s relic')}.`,
      `From Floor 3, use a crafted item to enter the separate area. Keep the explorer alive, then press the red button at its ${prophecy} node. Protect the explorer for 4 minutes in ${stage('s_1', 'the escort battle')} to get ${item(8, 'the fourth ending’s relic')}.`,
      `Clear Floor 5, then beat ${stage('b_7', 'the boss')} on ${details.zones?.zone_7?.name || 'the extra floor'}.`,
    ],
  };
  return Object.fromEntries(Object.entries(steps).map(([id, text]) => [
    id, { steps: text, stepItems: stepItems[id].map(items => items.filter(Boolean)) },
  ]));
}

export function endingGuide(season, details, { files, cnOnly = false } = {}) {
  const localized = season === 7 && !cnOnly ? globalIS7Routes(details) : {};
  return Object.values(details.endings).map(({ id, name, bgId }) => {
    if (id === 'ro3_ending_c') return {
      id, name: name + ' · Deep Investigation',
      steps: ['Finish a Deep Investigation mission. This result is separate from the four normal routes.'],
      source: 'https://arknights.wiki.gg/wiki/Expeditioner%27s_Joklumarkar/Deep_Investigation',
    };
    // The table names the ending, but does not describe how to reach it.
    const file = season >= 7 && bgId && 'content-art/integrated-strategies/cg/' + bgId + '.webp';
    const art = file && files?.has(file) ? { art: '/' + file } : {};
    if (!routes[id]) return { id, name, steps: [], source: '', ...art };
    // A theme only CN has is documented on prts.wiki first.
    const source = season === 7 ? 'https://prts.wiki/w/沉沦者的黑流树海#结局' : 'https://arknights.wiki.gg/wiki/IS' + season + '#Endings';
    const steps = localized[id]?.steps ?? routes[id];
    if (steps.length !== routes[id].length || (localized[id] && localized[id].stepItems.length !== steps.length)) throw Error('Mismatched checklist keys for ' + id);
    return { id, name, steps, source, ...(localized[id] && { stepKeys: routes[id], stepItems: localized[id].stepItems }),
      ...art };
  }).sort((a, b) => a.id.localeCompare(b.id));
}
