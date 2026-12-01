"""Normalize the Holographic Combat Matrix (CN 全息作战矩阵, client name recalRune) from the pinned CN game table.

Usage: python3 scripts/imports/import-matrix-archive.py --table /path/to/crisis_v2_table.json --english /path/to/en/crisis_v2_table.json
The table is zh_CN/gamedata/excel/crisis_v2_table.json of Kengxxiao/ArknightsGameData at COMMIT. Its
`recalRuneData` is kept verbatim in data/ccb/raw/recal-rune-data.json (the English table's in
recal-rune-data-en.json), so a rerun needs no network, and the
normalized archive is written to data/ccb/matrix.json. No account access; nothing is fetched here.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path

COMMIT = '08ba2aea0e8dba88eff0ec0d2c87e24b4db626f8'
SOURCE = f'https://github.com/Kengxxiao/ArknightsGameData/blob/{COMMIT}/zh_CN/gamedata/excel/crisis_v2_table.json'
PROFESSIONS = {'WARRIOR': 1, 'SNIPER': 2, 'TANK': 4, 'MEDIC': 8, 'SUPPORT': 16, 'CASTER': 32, 'SPECIAL': 64, 'TOKEN': 128, 'TRAP': 256, 'PIONEER': 512}
BUILDABLE = {'MELEE': 1, 'RANGED': 2}
HEIGHT = {'LOWLAND': 1, 'HIGHLAND': 2}
# Official English: en_US/gamedata/excel/crisis_v2_table.json of PuppiizSunniiz/ArknightsGameData_YoStar at EN_COMMIT.
# Its recalRuneData holds only the batches Global has run; the others keep the Chinese only.
EN_COMMIT = '5b7944cbd40f134dd8cdfaaa12de6c0a2a1a4050'
EN_SOURCE = f'https://github.com/PuppiizSunniiz/ArknightsGameData_YoStar/blob/{EN_COMMIT}/en_US/gamedata/excel/crisis_v2_table.json'
MASKS = {'professionMask': PROFESSIONS, 'buildableMask': BUILDABLE, 'heightTypeMask': HEIGHT}

def clean(text):
    return re.sub(r'<@[^>]+>|</>|<color=[^>]+>|</color>', '', text or '').replace('\\n', '\n').replace('\r\n', '\n')

def mask(key, value):
    """The table writes a mask as a number or as names joined by '|'; the helper reads numbers."""
    if isinstance(value, int): return value
    names = [name.strip() for name in str(value).split('|')]
    if any(name not in MASKS[key] for name in names): raise ValueError(f'Unknown {key}: {value}')
    return sum(MASKS[key][name] for name in names)

def selector(row):
    out = {}
    for key, value in row.items():
        # 'NONE' and 'ALL' are the table's defaults: no restriction.
        if value in (None, 'NONE', 'ALL', 0, [], ''): continue
        out[key] = mask(key, value) if key in MASKS else value
    return out

def effect(row):
    return dict(key=row['key'], selector=selector(row['selector']), blackboard=[dict(key=b['key'], **({'valueStr': b['valueStr']} if b.get('valueStr') is not None else {'value': b.get('value', 0)})) for b in row['blackboard']])

def compile_archive(data, english=None):
    """`english` is the English table's recalRuneData, or None. A stage or indicator it lacks stays Chinese."""
    batches = []
    for season in sorted(data['seasons'].values(), key=lambda row: row['sortId']):
        en_season = ((english or {}).get('seasons') or {}).get(season['seasonId'], {})
        stages = []
        for key, stage in season['stages'].items():
            en = (en_season.get('stages') or {}).get(key)
            if en and (en['stageId'] != stage['stageId'] or set(en['runes']) != set(stage['runes'])): raise ValueError(f"English table differs for {stage['stageId']}")
            indicators = []
            for rune in sorted(stage['runes'].values(), key=lambda row: row['sortId']):
                packed = rune['packedRune']
                text = clean(en['runes'][rune['runeId']]['packedRune']['description']) if en else None
                indicators.append(dict(id=rune['runeId'], score=rune['score'], essential=bool(rune['essential']), exclusion=rune['exclusiveGroupId'], family=packed['mutexGroupKey'],
                                       icon=rune['runeIcon'], description=text, originalDescription=clean(packed['description']), effects=[effect(row) for row in packed['runes']]))
            stages.append(dict(id=stage['stageId'], level=stage['levelId'], code=stage['levelCode'], name=en['levelName'].lstrip('#') if en else None, originalName=stage['levelName'].lstrip('#'),
                               origin=en['sourceName'] if en else None, originalOrigin=stage['sourceName'], originType=en['sourceType'] if en else None, originalOriginType=stage['sourceType'],
                               description=clean(en['levelDesc']) if en else None, originalDescription=clean(stage['levelDesc']),
                               series=en['fixedRuneSeriesName'] if en else None, originalSeries=stage['fixedRuneSeriesName'], logo=stage['logoId'], pic=stage['mainPicId'],
                               medalScore=stage['juniorMedalScore'], platedScore=stage['seniorMedalScore'], indicators=indicators))
        batches.append(dict(id=season['seasonId'], number=season['sortId'], startTs=season['startTs'], pic=season['picId'], official=bool(en_season), stages=stages))
    return dict(schema=1, source=SOURCE, englishSource=EN_SOURCE, locale='zh_CN', note='CN game table with the official English of the batches Global has run. Not a Global schedule.', unlock=data['constData']['unlockLevelIds'], batches=batches)

def pinned(raw, table, commit, source):
    """The table's recalRuneData: written to `raw` when a table is given, read from it otherwise."""
    if table:
        data = json.loads(table.read_text()).get('recalRuneData')
        if data is None: raise SystemExit(f'{table} has no recalRuneData')
        raw.parent.mkdir(parents=True, exist_ok=True)
        raw.write_text(json.dumps(dict(source=source, commit=commit, recalRuneData=data), ensure_ascii=False, separators=(',', ':')) + '\n')
        return data
    kept = json.loads(raw.read_text())
    if kept['commit'] != commit: raise SystemExit(f'{raw} is from {kept["commit"]}, not {commit}')
    return kept['recalRuneData']

if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--table', type=Path); parser.add_argument('--english', type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2] / 'data/ccb'
    data = pinned(root / 'raw/recal-rune-data.json', args.table, COMMIT, SOURCE)
    english = pinned(root / 'raw/recal-rune-data-en.json', args.english, EN_COMMIT, EN_SOURCE)
    output = root / 'matrix.json'
    text = json.dumps(compile_archive(data, english), ensure_ascii=False, separators=(',', ':')) + '\n'
    output.write_text(text)
    print(output, hashlib.sha256(text.encode()).hexdigest()[:16])
