"""Secondary English archive labels only. Never replace board logic or original text."""
import hashlib
import json
from import_ccb_archive import DATA, ARCHIVE, load, read, save

SOURCE = 'https://awedtan.ca/api/ccb'
FILE = DATA / 'ccb-map-labels.json'


def merge(archive, previous, snapshots):
    result = dict(previous)
    accepted = 0
    seasons = {s['id']: s for s in archive['seasons']}
    for snapshot in snapshots:
        value = snapshot['value']
        season = seasons.get(value['seasonId'])
        if not season:
            continue
        labels = {}
        for stage in season['maps']:
            row = value['stageDict'][stage['stage']]['excel']
            if (row['mapId'] != stage['id'] or row['stageId'] != stage['stage']
                    or not row['name'].strip() or not row['code'].strip()):
                raise ValueError(f"Unmatched English map {stage['id']}")
            labels[stage['id']] = dict(stage=stage['stage'], name=row['name'].strip(), area=row['code'].strip())
        # The archive endpoint is mutable. Retain the exact labels and their digest.
        digest = hashlib.sha256(json.dumps(labels, sort_keys=True).encode()).hexdigest()
        result[season['id']] = dict(source=SOURCE, labelsSha256=digest, maps=labels)
        accepted += 1
    if not accepted:
        raise ValueError('English archive contains no matching seasons')
    return dict(sorted(result.items()))


if __name__ == '__main__':
    save(FILE, merge(load(ARCHIVE), load(FILE), read(SOURCE)))
