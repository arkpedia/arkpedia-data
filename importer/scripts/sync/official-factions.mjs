// Historical Arkpedia labels, confirmed against the English team records and the
// members' nationId/groupId/teamId. The IDs, filters and icon paths stay unchanged.
const SITE_LABELS = {
  Aegir: 'egir',
  Blacksteel: 'blacksteel',
  "Chiave's Gang": 'chiave',
  'Elite Op': 'elite',
  Lungmen: 'lungmen',
  'Op A4': 'action4',
  'Op Reserve A1': 'reserve1',
  'Op Reserve A4': 'reserve4',
  'Op Reserve A6': 'reserve6',
  Sui: 'sui',
  'Ursus Student Self-Governing Group': 'student',
};

export function clientFactions(teams) {
  return Object.fromEntries(Object.values(teams ?? {}).flatMap(row => {
    const id = row?.powerId;
    const name = typeof row?.powerName === 'string' ? row.powerName.trim() : '';
    const code = typeof row?.powerCode === 'string' ? row.powerCode.trim() : '';
    return typeof id === 'string' && id && id !== 'none' && name ? [[id, { name, code }]] : [];
  }));
}

export function factionNames(english, clients) {
  const labels = new Map();
  function add(label, id) {
    if (!label) return;
    if (!labels.has(label)) labels.set(label, new Set());
    labels.get(label).add(id);
  }
  for (const [id, { name, code }] of Object.entries(english ?? {})) {
    add(name, id);
    add(code, id);
  }
  for (const [label, id] of Object.entries(SITE_LABELS)) if (Object.hasOwn(english ?? {}, id)) add(label, id);

  return Object.fromEntries([...labels].flatMap(([label, ids]) => {
    if (ids.size !== 1) return [];
    const [id] = ids;
    const names = Object.entries(clients).flatMap(([lang, factions]) => factions?.[id]?.name ? [[lang, factions[id].name]] : []);
    return names.length ? [[label, { id, ...Object.fromEntries(names) }]] : [];
  }));
}
