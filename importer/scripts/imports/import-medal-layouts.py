#!/usr/bin/env python3
"""Read medal arrangements and native sprite sizes from the Global or CN client.

The EN medal table contains membership but not layout. ui/medal/[uc]groupframe.ab
holds each set's _medalPosList and canvas size; spritepack/ui_medal_icons_*.ab
holds each icon's native crop size and offset. Reuse the profile theme importer's
CDN decoder, cache each bundle by md5, and retain yesterday's data on failure.
Artwork itself is published by arkpedia-image-assets/scripts/sync_profile_art.py.
"""
import importlib.util
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'data/medal-set-layouts.json'
spec = importlib.util.spec_from_file_location('namecard_styles', Path(__file__).with_name('import-namecard-styles.py'))
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)


def read_bundle(raw):
    env = client._client_bundles.load(raw)
    rows = []
    for obj in env.objects:
        if obj.type.name in ('GameObject', 'RectTransform', 'MonoBehaviour', 'Sprite'):
            rows.append({'id': obj.path_id, 'type': obj.type.name, 'data': obj.read_typetree()})
    return rows


def extract_layouts(rows):
    objects = {row['id']: row for row in rows}
    layouts = {}
    for row in rows:
        data = row['data']
        if '_groupId' not in data or '_medalPosList' not in data:
            continue
        game_object = objects[data['m_GameObject']['m_PathID']]['data']
        rect = next(objects[c['component']['m_PathID']]['data'] for c in game_object['m_Component']
                    if objects[c['component']['m_PathID']]['type'] == 'RectTransform')
        width, height = rect['m_SizeDelta']['x'], rect['m_SizeDelta']['y']
        positions = [{'id': item['medalId'], 'x': round(item['pos']['x'], 3), 'y': round(item['pos']['y'], 3)} for item in data['_medalPosList']]
        if not width > 0 or not height > 0 or not positions or len({p['id'] for p in positions}) != len(positions) or any(not math.isfinite(p[k]) or not 0 <= p[k] <= (width if k == 'x' else height) for p in positions for k in ('x', 'y')):
            raise ValueError(f"Invalid medal layout: {data['_groupId']}")
        layouts[data['_groupId']] = {'width': width, 'height': round(height, 3), 'positions': positions}
    if not layouts:
        raise ValueError('No medal set layouts in the client bundle')
    return layouts


def extract_sizes(rows):
    sizes = {}
    for row in rows:
        data = row['data']
        if row['type'] != 'Sprite' or not re.fullmatch(r'medal_[\w-]+', data['m_Name']):
            continue
        crop, offset, rect, pivot = data['m_RD']['textureRect'], data['m_RD']['textureRectOffset'], data['m_Rect'], data['m_Pivot']
        if any(not math.isfinite(value) for fields in (crop, offset, rect, pivot) for value in fields.values()) or not 0 < crop['width'] <= 1000 or not 0 < crop['height'] <= 1000:
            raise ValueError(f"Invalid medal sprite dimensions: {data['m_Name']}")
        sizes[data['m_Name']] = {'width': round(crop['width'], 3), 'height': round(crop['height'], 3),
            'x': round(offset['x'] + crop['width'] / 2 - rect['width'] * pivot['x'], 3),
            'y': round(offset['y'] + crop['height'] / 2 - rect['height'] * pivot['y'], 3)}
    if not sizes:
        raise ValueError('No medal sprites in the client bundle')
    return sizes


def import_layouts(source, output):
    previous = json.loads(output.read_text()) if output.exists() else {}
    bundles = dict(previous.get('bundles', {}))
    # By stable name: a client that hashes bundle names (CN since 2026-11-27) keeps the hash in the
    # download URL only (client_bundles.stable_name).
    stable = client._client_bundles.stable_name
    wanted = {name: md5 for name, md5 in source.files().items()
              if stable(name) == 'ui/medal/[uc]groupframe.ab' or re.fullmatch(r'spritepack/ui_medal_icons_\d+\.ab', stable(name))}
    if not any(name.startswith('ui/') for name in wanted) or not any(name.startswith('spritepack/') for name in wanted):
        raise ValueError(f'{source.region} client no longer lists the medal set or icon bundles')
    fetched = 0
    for name, md5 in wanted.items():
        if md5 and bundles.get(name, {}).get('md5') == md5:
            continue
        rows = read_bundle(source.bundle(name))
        field, values = ('layouts', extract_layouts(rows)) if name.startswith('ui/') else ('sizes', extract_sizes(rows))
        bundles[name] = {'md5': md5, field: values}
        fetched += 1
        print(f"Read {name}: {len(values)} {field}", flush=True)
    # Do not keep a removed pack's stale geometry. Background pins are seeded by the asset
    # publication and kept until the normal published asset index includes them.
    bundles = {name: bundles[name] for name in wanted}
    result = {'resVersion': source.version, 'bundles': bundles, 'backgrounds': previous.get('backgrounds', {})}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix('.tmp')
    temporary.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    temporary.replace(output)
    print(f'Medal geometry: {len(bundles)} bundles, {fetched} changed.')
    return 0


def main():
    if '--cn' in sys.argv:
        return import_layouts(client._client_bundles.Client('cn'), OUTPUT.with_name('medal-set-layouts-cn.json'))
    version = json.loads(client.get(f'{client.CDN}/version'))['resVersion']
    return import_layouts(client._client_bundles.Client('en', client.CDN, version, fetch=client.get), OUTPUT)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        print(f'Medal layout import failed; previous data retained: {error}', file=sys.stderr)
        sys.exit(1)
