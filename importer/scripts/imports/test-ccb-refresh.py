import unittest
from import_ccb_archive import boards, names
from import_ccb_maps import merge


class Refresh(unittest.TestCase):
    def test_global_promotes_by_id_and_does_not_erase_a_translation(self):
        key = 'crisis_v2_season_6_1'
        def table(title):
            return {'seasonInfoDataMap': {key: {'seasonId': key, 'name': title}}}
        cn = {'zh-CN': table('作战')}
        old = names(cn, {})
        updated = names({**cn, 'en': table('Battleplan Example')}, old)
        self.assertEqual(updated[key], {'zh-CN': '作战', 'en': 'Battleplan Example'})
        with self.assertRaises(ValueError):
            names(cn, updated)

    def test_discover_board_keep_unknown_effect_and_refuse_a_truncated_snapshot(self):
        key = 'crisis_v2_season_6_1'
        detail = dict(bagDataMap={}, bagViewData=None, nodeViewData=dict(nodePosMap={'a': dict(x=1, y=2)}),
                      nodeDataMap={'a': dict(runeId='r', slotPackId=None, adjacentNodeList=[])},
                      runeDataMap={'r': dict(runeId='r', runeName='名', score=10, runeIcon='g_test', runeGroupId='g',
                                             packedRune=dict(description='原文', runes=[
                                                 dict(key='future', selector={'unknown': 3}, blackboard=[])]))})
        raw = dict(seasonId=key, mapStageDataMap={'site': dict(stageId='level', stageType='PERMANENT',
                   name='原名', code='炎', picId='pic', logoPicId='logo')}, mapDetailDataMap={'site': detail})
        first = boards({key: {}}, '1' * 40, {}, lambda _: raw)
        season = first['seasons'][0]
        self.assertEqual(season['number'], 6)
        site = season['maps'][0]
        self.assertEqual(site['originalName'], '原名')
        self.assertEqual(site['groups'][0]['contracts'][0]['effects'][0]['selector'], {'unknown': 3})
        response = dict(value=dict(seasonId=key, stageDict={'level': dict(excel=dict(
            stageId='level', mapId='site', name='Library', code='Yan'))}))
        labels = merge(first, {}, [response])
        self.assertEqual(labels[key]['maps']['site']['name'], 'Library')
        self.assertEqual(site['name'], '原名')
        response['value']['stageDict']['level']['excel']['mapId'] = 'other'
        with self.assertRaises(ValueError):
            merge(first, labels, [response])
        detail['runeDataMap'].clear()
        with self.assertRaises(ValueError):
            boards({key: {}}, '2' * 40, first, lambda _: raw)


if __name__ == '__main__':
    unittest.main()
