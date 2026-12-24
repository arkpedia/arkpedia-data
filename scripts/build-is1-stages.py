"""Compile historical, top-row-first IS1 maps and 2021 enemy stats. See docs/catalogue.md."""
import hashlib
import json
import runpy
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
planner = runpy.run_path(str(root / 'importer/scripts/build/is-planner-stages.py'))
load = planner['load']
data = root / 'source/data'
archive = load(data / 'is-planner/is1-archive.json')
table_file, folder = map(Path, sys.argv[1:])
assert hashlib.sha256(table_file.read_bytes()).hexdigest() == archive['sourceSha256']
table = load(table_file)
files = [folder / 'enemy_database.json', *(folder / (Path(stage['levelId']).name + '.json')
                                          for stage in archive['stages'])]
digest = hashlib.sha256()
for path in sorted(files):
    digest.update(path.read_bytes())
assert digest.hexdigest() == '1f0fcef87dc8eaa69f82007b77231c0d350f2eae5cdf8069a1c967796aef379f'
database = planner['enemy_rows'](load(files[0]))
# Only profile links, icons and rank come from the handbook. Stats use the historical database.
catalogue = {e['id']: e for f in sorted((data / 'enemies').glob('*.json')) for e in load(f)['enemies']}


def placement(stage):
    # PRTS 刻俄柏的灰蕈迷境, 关卡一览. Duck Lord and special battles have no fixed floor.
    if stage['code'] == 'ISW-NO':
        return 'Operation', stage['id'].split('_')[2]
    if stage['code'] == 'ISW-DF':
        return 'Dreadful Foe', '333556'[int(stage['id'][-1]) - 1]
    return 'Special operation', 'Encounter'


def compile_stage(stage, level):
    # 2021 uses numeric enums and has no random spawn packs.
    for wave in level['waves']:
        for fragment in wave['fragments']:
            for action in fragment['actions']:
                if action['actionType'] == 0:
                    action['actionType'] = 'SPAWN'
                    action['randomSpawnGroupPackKey'] = None
    # Both branch sets trigger traps, never enemies.
    assert all(a['actionType'] != 0 for branch in (level['branches'] or {}).values()
               for phase in branch['phases'] for a in phase['actions'])
    for rune in level['runes'] or []:
        rune['difficultyMask'] = {1: 'NORMAL', 2: 'FOUR_STAR'}[rune['difficultyMask']]
    modes = {'normal': planner['spawn_rules'](level, False)}
    if stage['emergency']:
        modes['emergency'] = planner['spawn_rules'](level, True)
    enemies = planner['roster'](level, modes, database, catalogue)
    for enemy in enemies:
        del enemy['tags']
        assert enemy['base']['hp'] and enemy['name'] != enemy['id'], enemy
        if enemy['id'] in table['constTable']['bossIds']:
            enemy['rank'] = 'Boss'
    grid = level['mapData']
    kinds = {}

    def tile_id(tile):
        kind = dict(k=tile['tileKey'], high=bool(tile['heightType']),
                    build=['none', 'melee', 'ranged', 'any'][tile['buildableType']],
                    walk=bool(tile['passableMask'] & 1), fly=bool(tile['passableMask'] & 2))
        # Avoid Dangerous Roads has both high and low tile_defup cells.
        key = kind['k'] + ('_high' if kind['k'] == 'tile_defup' and kind['high'] else '')
        assert kinds.setdefault(key, kind) == kind
        return key

    tiles = [[tile_id(grid['tiles'][index]) for index in row] for row in grid['map']]
    assert len(tiles) == grid['height'] and all(len(row) == grid['width'] for row in tiles)
    sid = 'is1_' + stage['id']
    variant = dict(slug=sid, label='Original', noRecord=True, description=stage['description'],
                   enemies=enemies, map=tiles, tileKinds=kinds)
    if stage['emergency']:
        variant['emergency'] = stage['emergency']['description']
    if rules := list(planner['stat_runes'](level)):
        variant['runes'] = rules
    if swaps := {mode: swaps for mode, (_, swaps) in modes.items() if swaps}:
        variant['replacements'] = swaps
    kind, floor = placement(stage)
    return dict(id=sid, name=stage['name'], kind=kind, floors=[floor], variants=[variant])


book = dict(season=1, floors=['1', '2', '3', '4', '5', '6', 'Encounter'],
            difficulties=[dict(level=m['sortId'] - 1, name=m['name'], effects=[m['difficultyDesc'], m['ruleDesc']],
                               hpPerFloor=0, atkPerFloor=0) for m in table['modes'].values()],
            stages=[compile_stage(stage, load(path)) for stage, path in zip(archive['stages'], files[1:])])
print(json.dumps(book, ensure_ascii=False, separators=(',', ':')))
