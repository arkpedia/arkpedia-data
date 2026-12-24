#!/usr/bin/env python3
"""Compile the Global IS planner from the pinned EN checkout, stage records and enemy archive.

From importer/:
  ARKPEDIA_EN=/path/to/ArknightsGamedata/en python3 scripts/build/is-planner-stages.py

The checkout needs gamedata/excel/roguelike_topic_table.json and gamedata/levels/obt/roguelike.
Refresh source stages, is-nodes, enemies and simulator/raw/enemy_database first. This is an
automated refresh. Review floor and tier rules when new mechanics appear.
"""
import json
import os
import re
import subprocess
from collections import Counter
from pathlib import Path

DATA = Path(__file__).resolve().parents[3] / 'source/data'
EN = Path(os.environ.get('ARKPEDIA_EN', '.cache/upstream/en-gamedata/en')).resolve()
# A theme CN has run and Global has not comes from the CN tables the rest of the import uses
# (ARKPEDIA_CN, the folder holding gamedata/, as scripts/content/cn-tables.mjs settles it).
# Global wins wherever both have something: only themes missing from the EN table read CN.
CN = Path(os.environ.get('ARKPEDIA_CN', '.cache/upstream/cn-resource')).resolve()

# Enemy strength columns in https://arknights.wiki.gg/wiki/IS{2..6}#Difficulty_levels
# and the "敌人难度" tables in prts.wiki's five corresponding theme pages (Dec 2026).
# Percent per floor, never cumulative between grades. IS2 has no per-floor strength.
STRENGTH = {
    2: [0] * 16,
    3: [*range(16), 20, 25, 30],
    4: [0] * 5 + [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16],
    5: [0] * 5 + [1, 2, 3, 5, 6, 7, 8, 10, 13, 16, 20, 21, 22, 22],
    6: [0] * 4 + [1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 15, 18, 21, 25],
    # IS7 from prts.wiki 沉沦者的黑流树海 (游戏难度 table, 敌人难度 column, Dec 2026).
    7: [0] * 5 + [1, 2, 3, 5, 6, 7, 8, 10, 12, 16, 20, 25],
}
# English for the structural words of a CN-only theme: unofficial until Global names them.
# Stage, relic and rule text stays in the game's Chinese.
CN_TERMS = {
    7: {'difficulty': {'保密等级': 'Classified'}, 'confluence': 'Source Confluence', 'blind': 'What the Blind See'},
}
# Unlisted enemy HP and ATK multipliers of single grades, from the prts.wiki difficulty table
# notes ("仅限该难度"). The planner applies them on top of the per-floor strength.
GRADE_SCALE = {
    7: {0: (0.6, 0.7), 1: (0.8, 0.8), 3: (0.9, 0.9)},
}
ATTR = {'hp': 'maxHp', 'atk': 'atk', 'def': 'def', 'res': 'magicResistance',
        'attack_interval': 'baseAttackTime', 'move_speed': 'moveSpeed', 'aspd': 'attackSpeed',
        'weight': 'massLevel'}
RUNE_STATS = {'max_hp': 'hp', 'atk': 'atk', 'def': 'def', 'magic_resistance': 'res',
              'move_speed': 'move_speed', 'attack_speed': 'aspd'}
RANK = {'NORMAL': 'Normal', 'ELITE': 'Elite', 'BOSS': 'Boss'}


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def clean(text):
    # The CN table writes a line break as a backslash and an n; the EN table writes the newline.
    return re.sub(r'<(?:[@$][^>]*|/)>', '', (text or '').replace('\\n', '\n')).strip()


def enemy_rows(database):
    """enemy id -> rows. Kengxxiao's CN mirror, which the import reads, writes enemy_database as
    {enemies: [{Key, Value}]}; the other mirrors write {id: rows}."""
    if isinstance(database.get('enemies'), list):
        return {entry['Key']: entry['Value'] for entry in database['enemies'] if entry.get('Key')}
    return database


def difficulties(season, topic):
    rates = STRENGTH.get(season, [])
    result = []
    for row in topic['difficulties']:
        if row['modeDifficulty'] not in ('NORMAL', 'EASY'):
            continue
        grade = -1 if row['modeDifficulty'] == 'EASY' else row['grade']
        reviewed = max(0, grade) < len(rates)
        rate = rates[max(0, grade)] if reviewed else 0
        rules = row['ruleDescReplacements'] or [row]
        name = CN_TERMS.get(season, {}).get('difficulty', {}).get(row['name'], row['name'])
        row_out = dict(level=grade, name=name + (f' {grade}' if grade > 0 else ''),
                       effects=[clean(rules[-1]['ruleDesc'])], hpPerFloor=rate,
                       atkPerFloor=20 if season == 3 and grade > 16 else rate)
        if not reviewed:
            row_out['effects'].append('Enemy strength per floor and special difficulty modifiers are not modeled for this grade.')
        scale = GRADE_SCALE.get(season, {}).get(grade)
        if scale:
            row_out.update(hpScale=scale[0], atkScale=scale[1])
        result.append(row_out)
    grades = [r['level'] for r in result if r['level'] >= 0]
    if not grades or grades != list(range(len(grades))):
        raise ValueError(f'Review the difficulty scale for IS{season}')
    return result


def placement(season, stage, late_floors):
    """Normal stage IDs encode their zone. Boss and event indices are NOT floor numbers.
    Special pools follow the Floors and Nodes sections of the five English theme pages.
    """
    # Each theme gives its bosses and special nodes different floors. Do not project
    # an older theme's placements onto a new one before its rules are reviewed.
    if season not in STRENGTH:
        return 'Operation', ['Unassigned']
    _, group, index, *_ = stage['id'].split('_')
    if season == 7:
        return placement_7(group, index, stage, late_floors)
    if group == 'n':
        # Zones 6 and 7 of IS5/6 are alternate sixth floors.
        floor = str(min(int(index), 6))
        floors = [floor]
        if season == 3 and floor in ('5', '6'):
            floors.append('Indigo Cradle')
        if season == 4:
            floors.append('Bosky')
        if season == 5:
            floors.append('Fragment')
        return 'Operation', floors
    if group == 'b':
        boss = int(index)
        if season == 6 and boss == 8:
            return 'Wander into Wonderland', ['Remnant']
        if season == 3 and boss > 7:
            floor = 'Indigo Cradle'
        elif season == 4 and boss == 7:
            floor = 'Dust of Eternity'
        elif season == 5 and boss == 8:
            floor = 'Endless Rest'
        elif season == 5 and boss == 9:
            floor = 'Fragment'
        elif season == 6 and boss >= 9:
            floor = 'Laiqu Point'
        elif season == 2:
            floor = '3' if boss <= 5 else '5' if boss <= 7 else '6'
        else:
            floor = '3' if boss <= 3 else '5' if boss <= 5 else '6'
        return 'Dreadful Foe', [floor]
    if group == 'duel':
        return 'Face-Off', ['Face-Off', 'Fragment'] if season == 5 and index != 'b' else ['Face-Off']
    if group in ('fs', 'dv'):
        return 'Pathfinder', ['Pathfinder']
    if group == 'sv':
        return 'Turmoil', ['Remnant']
    if group in ('ev', 't'):
        if season == 5 and index == '7' and group == 't':
            return 'Dreadful Foe', ['Fragment']
        return 'Special operation', ['Encounter']
    raise ValueError(stage['id'])


def placement_7(group, index, stage, late_floors):
    """IS7 from prts.wiki 关卡一览/活动关卡 (沉沦者的黑流树海): five floors, two alternate sixth
    floors (O: 源流交汇处 with 畸症, i: 盲目者所见 with 熄日) and the Hunt (追猎) battles."""
    confluence, blind = late_floors
    if group == 'n':
        number = int(index)
        return 'Operation', [str(number) if number <= 5 else confluence if number == 6 else blind]
    if group == 'b':
        boss = int(index)
        floor = '3' if boss <= 3 else '5' if boss <= 5 else confluence if boss == 6 else blind
        return 'Dreadful Foe', [floor]
    if group == 'c':
        return 'Hunt', ['Hunt']
    if group == 'duel':
        return 'Face-Off', ['Face-Off']
    if group in ('t', 's'):
        return 'Special operation', ['Encounter']
    raise ValueError(stage['id'])


def resolve_enemy(key, refs, database, catalogue, english_first=False):
    ref = refs.get(key, {})
    eid = key.split('#')[0]
    number = ref.get('level', 0)
    layers = [r['enemyData'] for r in database.get(eid, []) if r['level'] <= number]
    if ref.get('overwrittenData'):
        layers.append(ref['overwrittenData'])

    def attr(name, default=None, stat=False):
        for layer in reversed(layers):
            values = (layer.get('attributes') or {}) if stat else layer
            record = values.get(name)
            if record and record.get('m_defined'):
                return record['m_value']
        return default

    # Local enemies can define their own stats and reuse another prefab. Only
    # reuse its illustration on an exact name match, never its stats or link.
    profile = catalogue.get(eid, {})
    rank = RANK.get(attr('levelType'), profile.get('rank', 'Normal'))
    base = {name: attr(raw, stat=True) for name, raw in ATTR.items()}
    # MASS_LEVEL defaults to zero (https://prts.wiki/w/数值范围). Apply only
    # after checking every inherited level and any stage-local override.
    if base['weight'] is None and layers:
        base['weight'] = 0
    if base['aspd'] is None and base['attack_interval'] is not None:
        base['aspd'] = 100
    if base['aspd'] and base['attack_interval'] is not None:
        base['attack_interval'] *= 100 / base['aspd']
    base.update(physicalTaken=100, artsTaken=100)
    # A CN-only theme's database names enemies in Chinese: keep the site's English name where it has one.
    names = [profile.get('name'), attr('name')] if english_first else [attr('name'), profile.get('name')]
    enemy = dict(id=key, name=next((n for n in names if n), key), rank=rank, base=base, level=number,
                 tags=attr('enemyTags') or [])
    for field in ('icon', 'slug'):
        if profile.get(field):
            enemy[field] = profile[field]
    if 'icon' not in enemy:
        prefab = catalogue.get(attr('prefabKey'), {})
        if prefab.get('icon') and prefab['name'] == enemy['name']:
            enemy['icon'] = prefab['icon']
        else:
            icons = {e['icon'] for e in catalogue.values() if e['name'] == enemy['name'] and e.get('icon')}
            if len(icons) == 1:
                enemy['icon'] = icons.pop()
    return enemy


def waves(level):
    for wave in level['waves']:
        for fragment in wave['fragments']:
            for action in fragment['actions']:
                if action['actionType'] == 'SPAWN' and action['key']:
                    yield action, False
    for branch in (level['branches'] or {}).values():
        for phase in branch['phases']:
            for action in phase['actions']:
                if action['actionType'] == 'SPAWN' and action['key']:
                    yield action, True


def spawn_rules(level, emergency):
    """The roster and the timed routes must use the same group and replacement runes."""
    groups, replacements = {}, {}
    masks = {'ALL', 'FOUR_STAR' if emergency else 'NORMAL'}
    for rune in level['runes'] or []:
        key = rune['key']
        values = {b['key']: b['valueStr'] for b in rune['blackboard'] or []}
        enabled = rune['difficultyMask'] in masks
        if key in ('level_hidden_group_enable', 'level_hidden_group_disable'):
            group = values['key']
            if enabled:
                groups[group] = key.endswith('_enable')
            elif key.endswith('_enable'):
                groups.setdefault(group, False)
        if enabled and key == 'level_enemy_replace':
            replacements[values['key']] = values['value']
    return groups, replacements


def options(level, groups, replacements):
    """Keep non-guaranteed options separate. Mutually exclusive branches and weighted
    picks are possibilities, not extra waves to sum. Counts are per trigger for those rows.
    """
    result = Counter()
    for action, branch in waves(level):
        key = replacements.get(action['key'], action['key'])
        group = action['hiddenGroup']
        if groups.get(group) is False:
            continue
        gate = group if group and group not in groups else ''
        random = action['randomSpawnGroupKey'] or action['randomSpawnGroupPackKey']
        condition = 'Branch' if branch else 'Random draw' if random else ''
        token = (key, gate, condition)
        count = action['count'] or 1
        if condition:
            result[token] = max(count, result[token])
        else:
            result[token] += count
    return result


def roster(level, modes, database, catalogue, english_first=False):
    refs = {r['id']: r for r in level['enemyDbRefs']}
    normal = options(level, *modes['normal'])
    hard = options(level, *modes['emergency']) if 'emergency' in modes else normal
    result = []
    for token in dict.fromkeys([*normal, *hard]):
        key, gate, condition = token
        enemy = resolve_enemy(key, refs, database, catalogue, english_first)
        if condition:
            enemy['condition'] = condition
        if gate:
            enemy['gate'] = gate
        if normal[token] == hard[token]:
            result.append(dict(enemy, count=normal[token]))
        else:
            if normal[token]:
                result.append(dict(enemy, count=normal[token], form='normal'))
            if hard[token]:
                result.append(dict(enemy, count=hard[token], form='emergency'))
    return result


def stat_runes(level):
    for rune in level['runes'] or []:
        if rune['key'] not in ('enemy_attribute_mul', 'ebuff_attribute', 'enemy_attribute_add', 'enemy_weight_add'):
            continue
        mode = {'FOUR_STAR': 'emergency', 'ALL': 'all', 'NORMAL': 'normal'}.get(rune['difficultyMask'])
        if mode is None:
            # IS7's SIX_STAR (one Hunt map, level_rogue6_c-7) is a form no stage of the table
            # opens, so the planner cannot show it. Leave its modifiers out rather than guess.
            if rune['difficultyMask'] != 'SIX_STAR':
                raise ValueError(f"Unknown difficulty mask {rune['difficultyMask']}")
            continue
        stats = {'value': 'weight'} if rune['key'] == 'enemy_weight_add' else RUNE_STATS
        values = {stats[b['key']]: b['value'] for b in rune['blackboard'] if b['key'] in stats}
        if not values:
            continue
        item = dict(mode=mode, type='add' if rune['key'].endswith('_add') else 'mul', values=values)
        for b in rune['blackboard']:
            if b['key'] == 'enemy' and b['valueStr']:
                item['targets'] = b['valueStr'].split('|')
        yield item


def level_paths(stage):
    return [path.lower() for path in [stage['levelId'], *(stage['levelReplaceIds'] or [])]]


def level_slug(stage, path):
    """The stage pipeline's file stem for an IS level: every IS code is shared, so the stem is
    the code plus the level id (names.mjs, stageSlugs). Used where no stage record exists yet."""
    code = re.sub(r'[^0-9A-Za-z-]+', '_', stage['code']).strip('_-').lower()
    return code + '_' + re.sub(r'[^0-9A-Za-z-]+', '_', 'level_' + path).strip('_-').lower()


def compile_book(season, topic, levels, nodes, database, catalogue, source=None):
    source = source or EN
    cn_only = source != EN
    # The EN stage link determines eligibility. Some special operations share
    # normal artwork, and a FOUR_STAR rune alone doesn't make a stage playable.
    emergencies = {(stage['linkedStageId'], path): stage for stage in topic['stages'].values()
                   if stage['difficulty'] == 'FOUR_STAR' for path in level_paths(stage)}
    # Halo's selector.tag needs the actual stage tags, including local enemies
    # missing from the enemy handbook. Keep only the IDs in the compiled book.
    sarkaz = {}
    grouped = {}
    late_floors = []
    if season == 7:
        zones = {} if cn_only else topic.get('zones', {})
        late_floors = [zones.get(zone, {}).get('name') or CN_TERMS[7][term]
                       for zone, term in [('zone_6', 'confluence'), ('zone_7', 'blind')]]
    tabs = [str(i) for i in range(1, 6 if season == 7 else 7)] + ['Encounter'] if season in STRENGTH else []
    for stage in topic['stages'].values():
        if stage['difficulty'] != 'NORMAL':
            continue
        kind, floors = placement(season, stage, late_floors)
        for key in floors:
            if key not in tabs:
                tabs.append(key)
        name = stage['name'].strip() or 'The End'
        record = grouped.setdefault((name, kind, tuple(floors)), dict(id=stage['id'], name=name,
                                                                         kind=kind, floors=floors, variants=[]))
        for path in level_paths(stage):
            # A CN-only theme may come before its stage records and map renders.
            slug = levels[path] if not cn_only else levels.get(path) or level_slug(stage, path)
            node = nodes[slug] if not cn_only else nodes.get(slug, {})
            level = load(source / 'gamedata/levels' / (path + '.json'))
            special = emergencies.pop((stage['id'], path), None)
            modes = {'normal': spawn_rules(level, False)}
            if special:
                modes['emergency'] = spawn_rules(level, True)
            number = len(record['variants']) + 1
            variant = dict(slug=slug, label='Original' if number == 1 else f'Variant {number}',
                           description=clean(stage['description']),
                           enemies=roster(level, modes, database, catalogue, cn_only))
            for enemy in variant['enemies']:
                tagged = 'sarkaz' in enemy.pop('tags')
                eid = enemy['id'].split('#')[0]
                if season == 5 and sarkaz.setdefault(eid, tagged) != tagged:
                    raise ValueError(f'IS5 Sarkaz status differs by stage for {eid}')
            for mode, (groups, replacements) in modes.items():
                if replacements:
                    variant.setdefault('replacements', {})[mode] = replacements
                enabled = sorted(group for group, active in groups.items() if active)
                if enabled:
                    variant.setdefault('enabledGroups', {})[mode] = enabled
            if slug not in levels.values():
                # No stage record yet (a CN-only theme): no map, playback or Stage details page.
                variant['noRecord'] = True
            if node.get('render'):
                variant['render'] = '/stages-images/' + node['render']
            if special:
                variant['emergency'] = clean(special['eliteDesc'])
                render = (node.get('emergency') or {}).get('render')
                if render:
                    variant['emergencyRender'] = '/stages-images/' + render
            rules = list(stat_runes(level))
            if rules:
                variant['runes'] = rules
            record['variants'].append(variant)
    if emergencies:
        raise ValueError(f'IS{season} emergency levels without a matching normal stage: {list(emergencies)}')
    book = dict(season=season, floors=tabs, difficulties=difficulties(season, topic), stages=list(grouped.values()))
    if season == 7:
        # Planner depth for floors without a number: the alternate sixth floors.
        book['lateFloors'] = late_floors
    if season == 5:
        book['enemyTagIds'] = {'sarkaz': sorted(eid for eid, tagged in sarkaz.items() if tagged)}
    return book


def main():
    lock = load(DATA / 'upstream.lock.json')['repositories']['ArknightsAssets/ArknightsGamedata']['commit']
    if subprocess.check_output(['git', '-C', EN, 'rev-parse', 'HEAD'], text=True).strip() != lock:
        raise ValueError(f'Expected EN checkout at {lock}')
    if load(DATA / 'simulator/upstream.json')['source']['commit'] != lock:
        raise ValueError('Refresh the pinned enemy database first')
    table = load(EN / 'gamedata/excel/roguelike_topic_table.json')
    catalogue = {e['id']: e for f in sorted((DATA / 'enemies').glob('*.json')) for e in load(f)['enemies']}
    nodes = load(DATA / 'is-nodes.json')
    database = load(DATA / 'simulator/raw/enemy_database.json')
    output = DATA / 'is-planner'
    output.mkdir(exist_ok=True)
    selected = json.loads(os.environ.get('ARKPEDIA_IS_THEMES', '[]'))
    clients = {'rogue_' + str(t['id'] - 1): 'cn' if t.get('cnOnly') else 'en' for t in selected}
    # A new topic may be waiting for published art. Check coverage for every
    # selected topic without letting unlisted topics block the others.
    levels = {}
    for file in sorted((DATA / 'stages').glob('*level_rogue*.json')):
        stage = load(file)
        if not clients or stage['content']['id'] in clients:
            levels[stage['id']] = file.stem
    books = [compile_book(int(k.split('_')[1]) + 1, v, levels, nodes, database, catalogue)
             for k, v in table['details'].items() if not clients or clients.get(k) == 'en']
    # Hunt levels are also Encounter operations after IS7's Global promotion.
    included = [slug for book in books for slug in {v['slug'] for s in book['stages'] for v in s['variants']}]
    # Themes only CN has: compiled from CN levels, with the CN enemy database for enemies Global lacks.
    cn_table = load(CN / 'gamedata/excel/roguelike_topic_table.json')
    # Per enemy and level, Global wins; a level only CN has (a form new in the theme) is kept.
    cn_database = {}
    for eid, rows in enemy_rows(load(CN / 'gamedata/levels/enemydata/enemy_database.json')).items():
        known = {row['level'] for row in database.get(eid, [])}
        cn_database[eid] = sorted([*database.get(eid, []), *(row for row in rows if row['level'] not in known)],
                                  key=lambda row: row['level'])
    for eid, rows in database.items():
        cn_database.setdefault(eid, rows)
    for key, topic in cn_table['details'].items():
        if clients.get(key, 'en' if key in table['details'] else 'cn') != 'cn':
            continue
        book = compile_book(int(key.split('_')[1]) + 1, topic, levels, nodes, cn_database, catalogue, CN)
        books.append(book)
        # Distinct: IS7 plays four Hunt layouts (c-5, c-6, c-7, c-9) as Encounter special
        # operations too, so a level can be two of its planner stages.
        included += sorted({v['slug'] for s in book['stages'] for v in s['variants'] if v['slug'] in set(levels.values())})
    if Counter(included) != Counter(levels.values()):
        raise ValueError('Expected every level, including replacements, exactly once')
    for book in books:
        path = output / f"stages-{book['season']}.json"
        print(path.name, len(book['stages']), 'stages', sum(len(s['variants']) for s in book['stages']), 'variants')
        path.write_text(json.dumps(book, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
