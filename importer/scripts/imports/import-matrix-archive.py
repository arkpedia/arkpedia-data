"""Normalize the Holographic Combat Matrix (CN 全息作战矩阵, client name recalRune) from the pinned CN game table.

Usage: python3 scripts/imports/import-matrix-archive.py --table /path/to/crisis_v2_table.json
The table is zh_CN/gamedata/excel/crisis_v2_table.json of Kengxxiao/ArknightsGameData at COMMIT. Its
`recalRuneData` is kept verbatim in data/ccb/raw/recal-rune-data.json, so a rerun needs no network, and the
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
# Official English, read off the Global client on 2026-12-01 (no public English table carries recalRuneData yet).
# Stage id -> [name, origin, origin type, criterion series]. Batches Global has not run keep the Chinese only.
ENGLISH = {
    'level_recalrune_01-01': ['Death of a Patriot', 'The Birth of Tragedy', 'Main Theme', 'Criterion – Undying'],
    'level_recalrune_01-02': ['Special Operations Drill', 'Tactical Drill', 'Supplies', 'Criterion – En Masse'],
    'level_recalrune_01-03': ['Operation Inferno-1', 'Necessary Solutions', 'Main Theme', 'Criterion – Sweeping Bombardment'],
    'level_recalrune_01-04': ['Operation Anemoi-2', 'Stormwatch', 'Main Theme', 'Criterion – Flames'],
}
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

def compile_archive(data):
    batches = []
    for season in sorted(data['seasons'].values(), key=lambda row: row['sortId']):
        stages = []
        for stage in season['stages'].values():
            indicators = []
            for rune in sorted(stage['runes'].values(), key=lambda row: row['sortId']):
                packed = rune['packedRune']
                indicators.append(dict(id=rune['runeId'], score=rune['score'], essential=bool(rune['essential']), exclusion=rune['exclusiveGroupId'], family=packed['mutexGroupKey'],
                                       icon=rune['runeIcon'], description=clean(packed['description']), effects=[effect(row) for row in packed['runes']]))
            en = ENGLISH.get(stage['stageId'])
            stages.append(dict(id=stage['stageId'], level=stage['levelId'], code=stage['levelCode'], name=en[0] if en else None, originalName=stage['levelName'].lstrip('#'),
                               origin=en[1] if en else None, originalOrigin=stage['sourceName'], originType=en[2] if en else None, originalOriginType=stage['sourceType'],
                               description=clean(stage['levelDesc']), series=en[3] if en else None, originalSeries=stage['fixedRuneSeriesName'], logo=stage['logoId'], pic=stage['mainPicId'],
                               medalScore=stage['juniorMedalScore'], platedScore=stage['seniorMedalScore'], indicators=indicators))
        batches.append(dict(id=season['seasonId'], number=season['sortId'], startTs=season['startTs'], pic=season['picId'], stages=stages))
    return dict(schema=1, source=SOURCE, locale='zh_CN', note='CN game table; indicator texts are the original Chinese. Not a Global schedule.', unlock=data['constData']['unlockLevelIds'], batches=batches)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--table', type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2] / 'data/ccb'
    raw = root / 'raw/recal-rune-data.json'
    if args.table:
        data = json.loads(args.table.read_text())['recalRuneData']
        raw.parent.mkdir(parents=True, exist_ok=True)
        raw.write_text(json.dumps(dict(source=SOURCE, commit=COMMIT, recalRuneData=data), ensure_ascii=False, separators=(',', ':')) + '\n')
    else:
        pinned = json.loads(raw.read_text())
        if pinned['commit'] != COMMIT: raise SystemExit(f'{raw} is from {pinned["commit"]}, not {COMMIT}')
        data = pinned['recalRuneData']
    output = root / 'matrix.json'
    text = json.dumps(compile_archive(data), ensure_ascii=False, separators=(',', ':')) + '\n'
    output.write_text(text)
    print(output, hashlib.sha256(text.encode()).hexdigest()[:16])
