"""No checked-in game files. Set STORY_PRIVATE_ILLUSTRATIONS for an offline integration run."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'imports'))
from story_local_illustrations import Dependencies, KEYS, channels, compile_scene, ref, safe, source


class PrivateStoryTest(unittest.TestCase):
    def test_signed_asset_ids_and_export_boundaries(self):
        big = -9223372036854775807
        self.assertEqual(ref({'m_FileID': 0, 'm_PathID': big}), big)
        self.assertIsNone(ref({'m_FileID': 1, 'm_PathID': big}))
        self.assertEqual(safe({'m_PathID': big})['m_PathID'], str(big))
        with self.assertRaises(ValueError):
            source(Path('.'), '../export.png')

    def test_stepped_keys_and_curves(self):
        keys = [{'time': 0, 'value': 1, 'inSlope': float('inf'), 'outSlope': 0}]
        curve = {'curve': {'m_Curve': keys}}
        track = next(channels(curve, 'active', 1, ['']))
        self.assertEqual(track['keys'], [[0, 1, None, None]])
        self.assertEqual(safe(next(channels(curve, 'alpha', 1, [''])))['keys'], [[0, 1, None, 0]])

    def test_refuse_unpinned_local_dependency(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / 'arts/ui/[uc]fxcommon.ab'
            path.parent.mkdir(parents=True)
            path.write_bytes(b'not an EN asset')
            with self.assertRaisesRegex(ValueError, 'Unexpected EN dependency'):
                Dependencies(root)

    @unittest.skipUnless(os.getenv('STORY_PRIVATE_ILLUSTRATIONS') and os.getenv('STORY_PRIVATE_DEPENDENCIES'),
                         'private local export and shared data')
    def test_referenced_ui_textures_and_property_tables(self):
        deps = Dependencies(Path(os.environ['STORY_PRIVATE_DEPENDENCIES']))
        for key in KEYS:
            scene, pngs = compile_scene(Path(os.environ['STORY_PRIVATE_ILLUSTRATIONS']) / key, deps)
            self.assertEqual(len(scene['textures']), len(pngs))
            if key == 'act3mainss_01':
                darken = next(n for n in scene['nodes'] if n['name'] == 'darken')['graphic']
                self.assertIsNone(darken['sprite'])
                self.assertAlmostEqual(darken['color'][3], 178/255, places=5)
            if key == 'act3mainss_02':
                for name in ('skylight2', 'trans_toplight'):
                    layer = next(n for n in scene['nodes'] if n['name'] == name)
                    self.assertIsNotNone(layer['graphic']['sprite'])
            for node in scene['nodes']:
                graphic = node.get('graphic') or node.get('particles') or {}
                mat = graphic.get('material') or {}
                for binding in mat.get('textures', {}).values():
                    if binding['shared']:
                        self.assertGreater(pngs[binding['tex']].width, 0)
                if mat.get('name') == 'pice_bg_01':
                    self.assertEqual(mat['shader'], 'Torappu/UI/UI-Fx-Common')
                    self.assertEqual(mat['textures']['_Dissolve1_Tex']['wrap'], [1, 1])
                    self.assertNotIn('_DstBlend', mat['floats'])
                    self.assertEqual(mat['blend'][1], 10)
                if mat.get('name') == 'wave_show':
                    self.assertEqual(mat['blend'][1], 1)
        self.assertEqual((len(deps.material_images), deps.assignments, len(deps.shaders)), (31, 139, 6))
        self.assertEqual((len(deps.sprites), deps.sprite_assignments), (9,18))
        self.assertFalse(deps.missing or deps.unresolved_shaders)
        coverage = deps.report()['parameterCoverage']['Torappu/UI/UI-Fx-Common']
        self.assertIn('_Dissolve1_Tex', coverage['canvasApproximation'])
        self.assertIn('_Distortion_Tex', coverage['webGLApproximation'])
        self.assertIn('_StencilComp', coverage['neutralDefaults'])
        self.assertFalse(any(g['notInterpreted'] for g in deps.report()['parameterCoverage'].values()))
        self.assertEqual(sum(v['total'] for v in deps.tracks.values()), 545)
        self.assertEqual(deps.tracks['_vector4Property1.value.y']['disabledByBinding'], 4)

    def test_nondefault_stencil_is_not_mislabeled_neutral(self):
        deps = Dependencies()
        deps.observe('test', {'_StencilComp': 8, '_Stencil': 1}, {}, {})
        coverage = deps.report()['parameterCoverage']['test']
        self.assertEqual(coverage['neutralDefaults'], ['_StencilComp'])
        self.assertEqual(coverage['notInterpreted'], ['_Stencil'])

    @unittest.skipUnless(os.getenv('STORY_PRIVATE_ILLUSTRATIONS'), 'private local export')
    def test_local_export(self):
        totals = [0] * 6
        for key in KEYS:
            scene, pngs = compile_scene(Path(os.environ['STORY_PRIVATE_ILLUSTRATIONS']) / key)
            json.dumps(scene, allow_nan=False)
            tracks = [t for clip in scene['clips'] for t in clip['tracks']]
            nodes = scene['nodes']
            counts = [len(nodes), len(scene['clips']), len(tracks), len(pngs),
                      sum('skeleton' in n for n in nodes), sum('particles' in n for n in nodes)]
            totals = [a + b for a, b in zip(totals, counts)]
            if key == 'act4mainss_01':
                self.assertEqual(len(scene['entries']), 2)
                self.assertEqual(len(scene['autoplay']), 1)
                self.assertIn('_vector4Property1.value.y', [t['prop'] for t in tracks])
        self.assertEqual(totals, [308, 11, 545, 97, 4, 77])


if __name__ == '__main__':
    unittest.main()
