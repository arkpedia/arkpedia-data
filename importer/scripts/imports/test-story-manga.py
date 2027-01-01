"""Offline regression checks for the Global manga reader metadata."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock
from urllib.parse import parse_qs, urlsplit

sys.dont_write_bytecode = True
from story_manga import DETAILS, IMAGE, comic_id, comic_url, refresh_reader  # noqa: E402

NAME = "What's Next?"
COMIC = {'id': comic_id(NAME), 'title': 'A reviewed title', 'url': comic_url(NAME),
         'section': 'Rhine Lab', 'onBoard': 'M01', 'chapters': 2}
CDN = 'https://webusstatic.yo-star.com/web-cms-prod/upload/content/2026/03/25/'


def response(name=NAME):
    # As on the real site, chapter numbers need not be in order or match their titles.
    rows = [{'name': name, 'chapter': 2, 'detailsName': 'Episode 2.5', 'read': 'left',
             'detailsContent': [CDN + 'last.png'], 'detailsImage': [CDN + 'last-cover.jpg']},
            {'name': name, 'chapter': 1, 'detailsName': 'Episode 0', 'read': 'right',
             'detailsContent': [CDN + 'z.png', CDN + 'a.jpeg'], 'detailsImage': CDN + 'cover.png'}]
    return {'code': 0, 'data': {'count': 2, 'rows': rows}}


class MangaTests(unittest.TestCase):
    def test_first_publication_rejects_migration_timestamps_and_keeps_known_dates_on_outage(self):
        body = response()
        second, first = body['data']['rows']
        first.update(publishTime=1773891862251, update=1773888164379)
        second.update(publishTime=1774410300692)
        dates = self.dest.with_name('story-manga-dates.json')
        refresh_reader([COMIC], Mock(return_value=json.dumps(body)), self.root, [])
        self.assertEqual(json.loads(dates.read_text()), {COMIC['id']: '2026-03-19'})
        refresh_reader([COMIC], Mock(side_effect=TimeoutError()), self.root, [])
        self.assertEqual(json.loads(dates.read_text()), {COMIC['id']: '2026-03-19'})
        dates.unlink()
        first.update(publishTime=1752654882798, update=1739782200000)
        refresh_reader([COMIC], Mock(return_value=json.dumps(body)), self.root, [])
        self.assertEqual(json.loads(dates.read_text()), {})

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.dest = self.root/'data/story-manga.json'
        self.dest.parent.mkdir()

    def import_good(self):
        fetch = Mock(return_value=json.dumps(response()))
        alerts = []
        refresh_reader([COMIC], fetch, self.root, alerts)
        self.assertEqual(alerts, [])
        # A single metadata request, no requests for the artwork itself.
        fetch.assert_called_once_with(DETAILS + 'What%27s%20Next%3F', timeout=15)
        return json.loads(self.dest.read_text())

    def test_preserves_identity_reading_direction_and_viewer_page_order(self):
        saved = self.import_good()
        self.assertEqual(saved['version'], 1)
        series = saved['series'][COMIC['id']]
        self.assertEqual(series['title'], COMIC['title'])
        self.assertNotIn('onBoard', series)  # Placement remains on the original map record.
        first, second = series['chapters']
        self.assertEqual((first['number'], first['title'], first['read']), (1, 'Episode 0', 'right'))
        self.assertEqual((second['number'], second['title'], second['read']), (2, 'Episode 2.5', 'left'))
        self.assertEqual(first['pages'], [CDN + 'z.png', CDN + 'a.jpeg'])
        self.assertEqual(first['thumbnail'], CDN + 'cover.png')
        self.assertEqual(second['thumbnail'], CDN + 'last-cover.jpg')
        self.assertEqual(second['url'], 'https://www.arknights.global/comic-detail?name=What%27s%20Next%3F&chapter=2')

    def test_holds_incomplete_duplicate_or_untrusted_chapters(self):
        self.import_good()
        before = self.dest.read_bytes()
        for change in ({'chapter': 1}, {'chapter': 3}, {'name': 'Another series'}, {'read': 'down'},
                       {'detailsName': ''}, {'detailsContent': []}, {'detailsContent': [CDN + 'z.png'] * 2},
                       {'detailsContent': ['https://webusstatic.yo-star.com.example/test.png']},
                       {'detailsContent': [CDN + 'invalid.svg']}):
            with self.subTest(change=change):
                broken = response()
                broken['data']['rows'][0].update(change)
                self.assert_held(broken, before)
        shortened = response()
        shortened['data']['rows'][1]['detailsContent'].pop()
        self.assert_held(shortened, before)
        missing = response()
        missing['data']['rows'].pop()
        self.assert_held(missing, before)
        self.assert_held({'code': 500}, before)

    def assert_held(self, broken, before):
        alerts = []
        refresh_reader([COMIC], Mock(return_value=json.dumps(broken)), self.root, alerts)
        self.assertEqual([a['key'] for a in alerts], ['story-manga:' + COMIC['id']])
        self.assertEqual(self.dest.read_bytes(), before)

    def test_one_outage_keeps_prior_chapters_and_allows_other_series_to_refresh(self):
        before = self.import_good()
        new = {**COMIC, 'id': comic_id('New'), 'title': 'New', 'url': comic_url('New')}
        alerts = []
        fetch = Mock(side_effect=[TimeoutError('offline'), json.dumps(response('New'))])
        refresh_reader([COMIC, new], fetch, self.root, alerts)
        saved = json.loads(self.dest.read_text())
        self.assertEqual(saved['series'][COMIC['id']], before['series'][COMIC['id']])
        self.assertIn(new['id'], saved['series'])
        self.assertEqual([a['key'] for a in alerts], ['story-manga:' + COMIC['id']])

    def test_checked_in_reader_covers_map_including_its_on_board_picture(self):
        data = Path(__file__).resolve().parents[2]/'data'
        story = json.loads((data/'story-map.json').read_text())
        reader = json.loads((data/'story-manga.json').read_text())['series']
        self.assertEqual(set(reader), {comic['id'] for comic in story['manga']})
        for comic in story['manga']:
            series = reader[comic['id']]
            self.assertEqual(series['id'], comic['id'])
            self.assertEqual(len(series['chapters']), comic['chapters'])
            name = parse_qs(urlsplit(series['url']).query)['name'][0]
            self.assertEqual(comic_id(name), comic['id'])
            if comic.get('onBoard'):
                picture = next(e for e in story['elements'] if e.get('id') == comic['onBoard'])
                self.assertEqual(picture['link']['url'], comic['url'])
            for n, chapter in enumerate(series['chapters'], 1):
                self.assertEqual(chapter['number'], n)
                self.assertEqual(parse_qs(urlsplit(chapter['url']).query), {'name': [name], 'chapter': [str(n)]})
                self.assertIn(chapter['read'], ('left', 'right'))
                self.assertTrue(chapter['pages'])
                self.assertTrue(all(IMAGE.fullmatch(url) for url in chapter['pages']))


if __name__ == '__main__':
    unittest.main()
