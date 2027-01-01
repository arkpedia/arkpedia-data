"""English manga reader metadata from the Global viewer, keyed by the story map's IDs.

The viewer returns every chapter in one request per series. Keep its original page
order and reading direction. Never fetch, copy or stage the page images here.
"""
import json
import re
import sys
from datetime import datetime, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

COMIC_PAGE = 'https://www.arknights.global/comic'
DETAILS = 'https://www.arknights.global/api/resource/comic/details?index=1&size=999&name='
VIEWER = 'https://www.arknights.global/comic-detail?name='
IMAGE = re.compile(r'https://webusstatic\.yo-star\.com/'
                   r'(?:ark_us_web/mainsite/upload/comic|web-cms-(?:prod|test)/upload/content)/'
                   r'\d{4}/\d{2}/\d{2}/[\w-]+\.(?:jpe?g|png)', re.ASCII)


def comic_id(name):
    return 'manga-' + re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def comic_url(name, chapter=1):
    """The Global series page. Individual chapters open directly in the viewer instead."""
    return f'{COMIC_PAGE}?name={quote(name, safe="")}&chapter={chapter}'


def reader_series(comic, name, response, previous):
    """Use the viewer's chapter number, not the row index or a number in the title.

    The Lone Walker is returned newest first. Rhine Lab #1 is titled Episode 0,
    Blacksteel #4 is Episode 2.5, and both have numbered special episodes.
    """
    data = response['data']
    rows = data['rows']
    count = comic['chapters']
    if (response['code'] != 0 or type(count) is not int or not 1 <= count < 10000 or not isinstance(rows, list)
            or len(rows) != count or data['count'] != count or len(previous) > count):
        raise ValueError('incomplete chapter list')
    chapters = []
    for number, row in enumerate(sorted(rows, key=lambda r: r['chapter']), start=1):
        if type(row['chapter']) is not int or row['chapter'] != number or row['name'] != name:
            raise ValueError(f'unexpected series or chapter number at chapter {number}')
        title, read, pages = row['detailsName'], row['read'], row['detailsContent']
        if not isinstance(title, str) or not title.strip() or read not in ('left', 'right'):
            raise ValueError(f'invalid title or direction in chapter {number}')
        if (not isinstance(pages, list) or not 1 <= len(pages) < 10000
                or not all(isinstance(url, str) and IMAGE.fullmatch(url) for url in pages)
                or len(set(pages)) != len(pages)
                or (number <= len(previous) and len(pages) < len(previous[number - 1]['pages']))):
            raise ValueError(f'incomplete or invalid pages in chapter {number}')
        chapter = {'number': number, 'title': title, 'url': f'{VIEWER}{quote(name, safe="")}&chapter={number}',
                   'read': read, 'pages': pages}
        # Some CMS entries use a one-element list for the chapter thumbnail.
        thumbnail = row.get('detailsImage')
        if isinstance(thumbnail, list) and thumbnail:
            thumbnail = thumbnail[0]
        if isinstance(thumbnail, str) and IMAGE.fullmatch(thumbnail):
            chapter['thumbnail'] = thumbnail
        chapters.append(chapter)
    return {'id': comic['id'], 'title': comic['title'], 'url': comic_url(name), 'chapters': chapters}


def first_publication(rows):
    """The viewer republished older series in bulk on 2025-07-16.

    Only accept a first chapter whose own dated update agrees with its
    publication day. The catalogue's updated date describes the latest issue.
    """
    first = next(row for row in rows if row['chapter'] == 1)
    timestamps = [row.get('publishTime') for row in rows]
    if not all(type(value) is int and 10**12 <= value < 10**13
               for value in [*timestamps, first.get('update')]):
        return None
    if first['publishTime'] != min(timestamps):
        return None
    published = datetime.fromtimestamp(first['publishTime'] / 1000, timezone.utc).date()
    if published == datetime.fromtimestamp(first['update'] / 1000, timezone.utc).date():
        return published.isoformat()


def refresh_reader(comics, fetch, root, alerts):
    """Return shelf changes for complete series only. Leave any failed series at its last good version."""
    dest = Path(root) / 'data/story-manga.json'
    saved = json.loads(dest.read_text(encoding='utf-8')) if dest.exists() else {'version': 1, 'series': {}}
    if saved['version'] != 1:
        raise ValueError('unsupported story-manga version')
    series = saved['series'].copy()
    dates_file = dest.with_name('story-manga-dates.json')
    previous_dates = json.loads(dates_file.read_text(encoding='utf-8')) if dates_file.exists() else {}
    dates = previous_dates.copy()
    verified = {}
    for comic in comics:
        mid = comic['id']
        source = comic.get('latestUrl') or comic['url']
        try:
            # The displayed title and first link are editorial. The latest link uses the site's name.
            name = parse_qs(urlsplit(source).query)['name'][0]
            if comic_id(name) != mid or not re.fullmatch(r'manga-[a-z0-9-]{1,85}', mid):
                raise ValueError('the publisher series does not match the map ID')
            source = DETAILS + quote(name, safe='')
            response = json.loads(fetch(source, timeout=15))
            series[mid] = reader_series(comic, name, response, series.get(mid, {}).get('chapters', []))
            published = first_publication(response['data']['rows'])
            if published:
                dates[mid] = published
            verified[mid] = comic
        except (OSError, HTTPException, KeyError, TypeError, ValueError) as exc:
            print(f'  {mid}: {exc}', file=sys.stderr)
            alerts.append({'key': f'story-manga:{mid}', 'sourceRef': source,
                           'action': 'kept-previous' if mid in series else 'omitted-new',
                           'reason': 'The official comic chapter list or its pages could not be verified. '
                                     'The reader keeps any previously verified chapters.'})
    if series != saved['series']:
        record = {'version': 1, 'series': series}
        pending = dest.with_suffix('.json.tmp')
        pending.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        pending.replace(dest)
    if dates != previous_dates or not dates_file.exists():
        pending = dates_file.with_suffix('.json.tmp')
        pending.write_text(json.dumps(dates, indent=2, sort_keys=True) + '\n', encoding='utf-8')
        pending.replace(dates_file)
    chapters = [chapter for comic in series.values() for chapter in comic['chapters']]
    print(f'{len(series)} English manga series, {len(chapters)} chapters, '
          f'{sum(len(c["pages"]) for c in chapters)} page URLs -> data/story-manga.json')
    return verified
