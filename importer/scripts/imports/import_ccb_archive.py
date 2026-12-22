"""Refresh Battleplan titles and CN boards independently, by immutable client IDs.

The board conversion is adapted from the data repo's 6d03e6bb offline importer.
The client tables provide season titles, not English board or map descriptions.
"""
import argparse
import json
import os
import re
import subprocess
from pathlib import Path

DATA = Path('data')
TITLES = DATA / 'ccb-titles.json'
ARCHIVE = DATA / 'ccb-archive.json'
BOARD = 'pfyy/OpenBachelorS'
YOSTAR = 'PuppiizSunniiz/ArknightsGameData_YoStar'

GROUPS = {'恶敌': 'Hostile Forces', '衰退': 'Deterioration', '缺失': 'Deprivation', '光刃': 'Arclight', '合金': 'Alloy', '钢甲': 'Steel Armor', '重压': 'Pressure', '约束': 'Restrictions', '险地': 'Hazardous Terrain', '应变': 'Adaptation', '枯朽之影': 'Withered Shadow', '沼泽行军': 'Marsh March', '野草': 'Wild Grass', '猖獗': 'Rampage', '要塞': 'Fortress', '溟海之蚀': 'Nethersea Corrosion', '裂礁狂热': 'Reefbreaker', '源石风暴': 'Originium Storm', '魂灵': 'Souls', '招灾': 'Calamity', '尖刀': 'Blade', '金戈寒兵': 'Cold Steel', '过热激光': 'Overheated Laser', '引痕蔓生': 'Spreading Traces'}
# Retain previous English labels when a secondary snapshot omits a season.
KNOWN = {"灰烬泽地": ["Ashen Wetland", "Victoria"], "设防关隘": ["Fortified Pass", "Yan"], "联邦监狱": ["Federal Prison", "Columbia"], "翻修中沙滩": ["Beach Repair", "Bolívar"], "13区废墟": ["Area 13 Ruins", "Chernobog"], "不朽厅堂": ["Immortal Hall", "Iberia"], "月落环巷": ["Moonfall Alley", "Leithanien"], "枯苇泥淖": ["Dryreed Morass", "Victoria"], "实验基地封锁区": ["Research Base Quarantine Zone", "Columbia"], "浸血焦土": ["Blood-Soaked Earth", "Victoria"], "蚀裂冰湖": ["Fissure Glacier", "Kjerag"], "落尘狭路": ["Path of Dust", "Leithanien"], "滞空焦点": ["Suspended Focus", "Columbia"], "熔炉检修口": ["Furnace Maintenance Access", "Kazdel"], "巫诅骸地": ["Cursed Bonefield", "Victoria"]}
# Editorial translations where no English server snapshot is archived. The original
# name remains alongside it; these are not represented as official localizations.
MAPS = {'墨染书阁': 'Ink-Stained Archive', '阴郁影棚': 'Gloomy Film Set', '血刺坑道': 'Bloodthorn Tunnels', '灰烬泽地': 'Ashen Wetland', '实验基地': 'Experimental Base', '联邦监狱': 'Federal Prison', '滞空焦点': 'Suspended Focus', '熔炉检修口': 'Furnace Maintenance Access', '巫诅骸地': 'Cursed Bonefield'}
AREAS = {'大炎': 'Yan', '谢拉格': 'Kjerag', '莱塔尼亚': 'Leithanien', '乌萨斯': 'Ursus', '哥伦比亚': 'Columbia', '维多利亚': 'Victoria', '卡兹戴尔': 'Kazdel', '炎': 'Yan', '伊比利亚': 'Iberia', '萨尔贡': 'Sargon', '雷姆必拓': 'Rim Billiton'}

def clean(text):
    return re.sub(r'<@[^>]+>|</>|<color=[^>]+>|</color>', '', text or '').replace('\\n', '\n')

def compact_effect(effect):
    return dict(key=effect['key'], selector={k: v for k, v in effect['selector'].items() if v}, blackboard=[dict(key=row['key'], **({'valueStr': row['valueStr']} if row.get('valueStr') is not None else {'value': row.get('value', 0)})) for row in effect['blackboard']])

def compile_season(raw, number):
    maps = []
    for map_id, stage in raw['mapStageDataMap'].items():
        detail = raw['mapDetailDataMap'][map_id]
        groups = []
        # Rotational maps use an ungrouped node tree, not the main map's packs.
        # Preserve the full tree instead of treating absent packs as no criteria.
        packs = detail['bagDataMap'] or {'__rotation': {'slotPackName': 'Test criteria', 'sortId': 0}}
        for group_id, group in sorted(packs.items(), key=lambda pair: pair[1]['sortId']):
            pos = detail['bagViewData']['bagPosMap'][group_id] if detail['bagViewData'] else {'pos': {'x': 390, 'y': 0}, 'size': {'x': 600}}
            contracts = []
            for node_id, node in detail['nodeDataMap'].items():
                rune = detail['runeDataMap'].get(node['runeId'])
                if not rune or node['slotPackId'] != (None if group_id == '__rotation' else group_id): continue
                point = detail['nodeViewData']['nodePosMap'][node_id]
                point = point.get('position', point.get('pos', point))
                adjacent = [other for other in node['adjacentNodeList'] if other in detail['nodeDataMap'] and detail['nodeDataMap'][other]['runeId']]
                contracts.append(dict(id=node_id, runeId=rune['runeId'], name=clean(rune['runeName']), description=clean(rune['packedRune']['description']), score=rune['score'], icon=rune['runeIcon'], group=rune['runeGroupId'], exclusion=node.get('mutualExclusionGroup'), effects=[compact_effect(effect) for effect in rune['packedRune']['runes']], x=point['x'], y=-point['y'], adjacent=adjacent))
            groups.append(dict(id=group_id, name=GROUPS.get(group['slotPackName'], group['slotPackName']), originalName=group['slotPackName'], bonus=group.get('rewardScore', 0), x=pos['pos']['x'], y=-pos['pos']['y'], width=pos['size']['x'], contracts=contracts))
        maps.append(dict(id=map_id, stage=stage['stageId'], name=KNOWN.get(stage['name'].strip(), (None,))[0] or MAPS.get(stage['name'].strip(), stage['name'].strip()), originalName=stage['name'].strip(), area=KNOWN.get(stage['name'].strip(), (None, None))[1] or AREAS.get(stage['code'], stage['code']), pic=stage['picId'], logo=stage['logoPicId'], main=stage['stageType'] == 'PERMANENT', groups=groups))
    if sum(m['main'] for m in maps) != 1 or set(raw['mapDetailDataMap']) != {m['id'] for m in maps}:
        raise ValueError('Incomplete Battleplan maps')
    for m in maps:
        rows = [r for group in m['groups'] for r in group['contracts']]
        expected = {k for k, v in raw['mapDetailDataMap'][m['id']]['nodeDataMap'].items() if (v['runeId'] or '').strip()}
        if not expected or expected != {r['id'] for r in rows} or len(rows) != len(expected):
            raise ValueError(f"Incomplete board {m['id']}")
    return dict(id=raw['seasonId'], number=number, maps=maps)


def read(url):
    return json.loads(subprocess.check_output(['curl', '-fsSL', '--retry', '3', '--max-time', '90', url]))


def load(path):
    return json.loads(path.read_text()) if path.exists() else {}


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')


def names(tables, previous):
    result = {}
    for lang, table in tables.items():
        seasons = table['seasonInfoDataMap']
        if not seasons:
            raise ValueError(f'Empty {lang} season table')
        for key, row in seasons.items():
            if key != row['seasonId'] or not row['name'].strip():
                raise ValueError(f'Invalid {lang} Battleplan title')
            result.setdefault(key, {})[lang] = row['name'].strip()
    for key, translations in previous.items():
        if not result.get(key, {}).keys() >= translations.keys():
            raise ValueError(f'Lost Battleplan title for {key}')
    return dict(sorted(result.items()))


def boards(titles, ref, previous, fetch=read):
    out = []
    prior = {s['id']: s for s in previous.get('seasons', [])}
    for key in sorted(titles):
        match = re.fullmatch(r'crisis_v2_season_(\d+)_1', key)
        if not match:
            raise ValueError(f'Unexpected season ID {key}')
        raw = fetch(f'https://raw.githubusercontent.com/{BOARD}/{ref}/data/crisisV2/{key}.json')
        if raw['seasonId'] != key:
            raise ValueError(f'Wrong board for {key}')
        season = compile_season(raw, int(match[1]))
        old = prior.get(key, {})
        # The public archive is a server snapshot. Refuse a truncated replacement.
        counts = lambda s: {m['id']: sum(len(g['contracts']) for g in m['groups']) for m in s.get('maps', [])}
        current = counts(season)
        if any(current.get(k, 0) < n for k, n in counts(old).items()):
            raise ValueError(f'Lost maps or contracts for {key}')
        out.append(season)
    if not out or prior.keys() - titles.keys():
        raise ValueError('Lost Battleplan season')
    out.sort(key=lambda s: s['number'])
    if previous.get('seasons') == out:
        return previous
    return dict(schema=1, source=f'https://github.com/{BOARD}/tree/{ref}/data/crisisV2', locale='zh_CN',
                note='CN snapshots with editorial English map and group labels. Regional titles are in ccb-titles.json.', seasons=out)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('step', choices=['titles', 'boards'])
    step = parser.parse_args().step
    lock = load(DATA / 'upstream.lock.json')
    def pin(repo):
        variable = 'ARKPEDIA_PIN_' + re.sub('[^A-Z0-9]+', '_', repo.upper())
        ref = os.environ.get(variable) or lock['repositories'][repo]['commit']
        if not re.fullmatch('[0-9a-f]{40}', ref):
            raise ValueError(f'Unpinned {repo}')
        return ref
    if step == 'titles':
        pin(YOSTAR)
        os.environ.setdefault('ARKPEDIA_CN_TABLES', json.dumps(lock['cnTables']))
        cn = subprocess.check_output(['node', 'scripts/content/pin-upstream.mjs', 'cn-table-url',
                                      'excel/crisis_v2_table.json'], text=True).strip()
        tables = {'zh-CN': read(cn)}
        for lang, folder in [('en', 'en_US'), ('ja', 'ja_JP'), ('ko', 'ko_KR')]:
            path = f'{folder}/gamedata/excel/crisis_v2_table.json'
            url = subprocess.check_output(['node', 'scripts/content/pin-upstream.mjs', 'raw-url', YOSTAR, path],
                                          text=True).strip()
            tables[lang] = read(url)
        save(TITLES, names(tables, load(TITLES)))
    else:
        save(ARCHIVE, boards(load(TITLES), pin(BOARD), load(ARCHIVE)))


if __name__ == '__main__':
    main()
