"""Offline reader for a privately supplied Story illustration export.

Run with --source <private folder>/illustrations --app-cache <app>/.cache.
Optionally add --dependencies <pinned EN client cache> to resolve shared
textures and read property names. Never export or run shader programs.
The derived UI descriptors and numbered PNGs are for local playback only.
No official-server requests, public output paths, or changes to the export.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import shutil

from client_bundles import load

KEYS = ('act3mainss_01', 'act3mainss_02', 'act4mainss_01', 'act47side_01', 'act49side_01', 'act49side_02')
FX_CAB = 'CAB-4069f2380ca9d60b5fb743b320c66956'
UI_CAB = 'CAB-1b70e77fd118dea4a32415ac87839ac6'
# Coverage in storyPanelMaterials, storyPanelSampler, storyPanelTimeline
# and storyPanelEmitter. No native shader equivalence is implied.
NEUTRAL = {
    '_Stencil': 0, '_StencilComp': 8, '_StencilOp': 0, '_StencilReadMask': 255, '_StencilWriteMask': 255,
    '_ColorMask': 15, '_UseUIAlphaClip': 0, '_ZTest': 4, '_HG_UI_ANM_ON': 0, '_HGCustomVertexStream': 0,
}
NO_ADDITIONAL_MAP = {'_AdditionMapMoveType', '_AdditionRotateAnchorTime', '_AddtionPannerSpeed'}
SAMPLER_PROPERTIES = frozenset("""
_DisturbTex _DisturbMask _DisturbIntensity _DisturbModeCtrl _DirectionCtrl _DisturbUSpeed _DisturbVSpeed
_DisturbInfluenceDissolveUV _IntensityU _IntensityV _MainUSpeed _MainVSpeed
_BaseTex_Channel _BaseTex_SpeedU _BaseTex_SpeedV _ClampV
_Distortion _Distortion_Tex _Distortion_Dir _Distortion_IntensityU _Distortion_IntensityV
_Distortion_SpeedU _Distortion_SpeedV _Dissolve1_Distortion _Dissolve2_Distortion _RBChannelOffset _TransPower
""".split())
CANVAS_PROPERTIES = frozenset("""
_Dst _DstBlend _SrcBlend _TintColor _Color _MainColor _MainTex _ParticleTex _BaseTex
_MainIntensity _Intensity _Opacity _RgbCtrl _WeightTex _Amount _BorderWidth
_Dissolve _Dissolve_Speed _Mask _Mask_Tex _Mask_Invert
_Dissolve1_Tex _Dissolve1_Threshold _Dissolve1_Smoothness _Dissolve1_Invert
_Dissolve2_Tex _Dissolve2_Threshold _Dissolve2_Smoothness _Dissolve2_Invert
_DissolveTex _DissolveMask _DissolveMaskRotate _DissolveIntensity _DissolveSoftness
_DissolveSpeedU _DissolveSpeedV _DissolveUSpeed _DissolveVSpeed
_InHeight _InWidth _OutHeight _OutWidth _InSmooth _OutSmooth _Radius _InOutSwitch _DistortionAmount _Offset
""".split())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def source(directory, name):
    require(re.fullmatch(r'[\w.-]+', name) and not name.startswith('.'), 'Invalid source name')
    path = directory / name
    require(path.is_file() and not path.is_symlink(), f'Missing file {name}')
    return path


def read(directory, name):
    return json.loads(source(directory, name).read_text(encoding='utf-8-sig'))


def ref(p):
    # The export uses signed 64-bit path IDs. Resolve before JS sees them.
    return p['m_PathID'] if p['m_FileID'] == 0 else None


def vec(obj, axes='xy'):
    return [obj[k] for k in axes]


def safe(data):
    if isinstance(data, dict):
        return {k: str(v) if k == 'm_PathID' else safe(v) for k, v in data.items()}
    if isinstance(data, list):
        return [safe(v) for v in data]
    if isinstance(data, float) and not math.isfinite(data):
        return None
    return data


def external(reader, pointer):
    number = pointer['m_FileID']
    if not number or not pointer['m_PathID']:
        return None
    files = reader.assets_file.externals
    require(0 < number <= len(files), 'Invalid external reference')
    return files[number-1].path.split('/')[-1], pointer['m_PathID']


class Dependencies:
    """Only read two pinned local archives. A file reference never becomes a path."""
    def __init__(self, root=None):
        self.objects = {}
        self.images = {}
        self.shaders = {}
        self.assignments = 0
        self.material_images = set()
        self.sprites = {}
        self.sprite_assignments = 0
        self.missing_sprites = set()
        self.missing = set()
        self.unresolved_shaders = set()
        self.parameters = {}
        self.tracks = {}
        if root is None:
            return
        for path, digest, cab, kind in [
                ('arts/ui/[uc]fxcommon.ab', '92a20918d0506d9a8f0bfc4b7a6caba9', FX_CAB, 'Texture2D'),
                ('[uc]shaders.ab', '0ee923cc3c73d050f3667a13de15da0f', UI_CAB, 'Shader')]:
            file = root / path
            require(file.resolve().is_relative_to(root.resolve()) and not file.is_symlink(),
                    'Refusing linked dependency')
            raw = file.read_bytes()
            require(hashlib.md5(raw).hexdigest() == digest, f'Unexpected EN dependency {path}')
            for o in load(raw).objects:
                if (o.type.name == kind or cab == FX_CAB and o.type.name == 'Sprite') and o.assets_file.name == cab:
                    self.objects[(cab, o.path_id)] = o

    def texture(self, asset, *, binding=True):
        if asset[0] != FX_CAB or asset not in self.objects:
            self.missing.add(asset)
            return None
        if asset not in self.images:
            tex = self.objects[asset].read()
            self.images[asset] = tex.image, wrap(tex)
        if binding:
            self.material_images.add(asset)
            self.assignments += 1
        return self.images[asset]

    def sprite(self, asset):
        if asset[0] != FX_CAB or asset not in self.objects or self.objects[asset].type.name != 'Sprite':
            self.missing_sprites.add(asset)
            return None
        if asset not in self.sprites:
            tree = self.objects[asset].read_typetree()
            tex = ref(tree['m_RD']['texture'])
            require(tex and not tree['m_RD']['settingsRaw'] & 1, 'Unexpected packed sprite')
            self.sprites[asset] = (asset[0], tex), tree['m_Rect']
        self.sprite_assignments += 1
        return self.sprites[asset]

    def shader(self, asset):
        if not asset or asset[0] != UI_CAB or asset not in self.objects:
            if asset:
                self.unresolved_shaders.add(asset)
            return None
        if asset not in self.shaders:
            parsed = self.objects[asset].read_typetree()['m_ParsedForm']
            names = {p['m_Name'] for p in parsed['m_PropInfo']['m_Props']}
            self.shaders[asset] = (parsed['m_Name'], names)
        return self.shaders[asset]

    def observe(self, shader, floats, colors, bindings):
        groups = self.parameters.setdefault(shader, {name: set() for name in (
            'canvasApproximation', 'webGLApproximation', 'neutralDefaults', 'noAdditionalMap', 'notInterpreted')})
        for key in floats.keys() | colors.keys() | bindings.keys():
            if key in NEUTRAL and floats.get(key) == NEUTRAL[key]:
                group = 'neutralDefaults'
            elif key in NO_ADDITIONAL_MAP and not any('Addition' in k for k in bindings):
                group = 'noAdditionalMap'
            elif key in CANVAS_PROPERTIES:
                group = 'canvasApproximation'
            elif key in SAMPLER_PROPERTIES:
                group = 'webGLApproximation'
            else:
                group = 'notInterpreted'
            groups[group].add(key)

    def report(self):
        return {
            'sharedTextureCount': len(self.images),
            'sharedMaterialTextureCount': len(self.material_images),
            'sharedTextureAssignments': self.assignments,
            'sharedSpriteCount': len(self.sprites),
            'sharedSpriteAssignments': self.sprite_assignments,
            'unresolvedSprites': [f'{cab}/{i}' for cab, i in sorted(self.missing_sprites)],
            'unresolvedTextures': [f'{cab}/{i}' for cab, i in sorted(self.missing)],
            'unresolvedShaders': [f'{cab}/{i}' for cab, i in sorted(self.unresolved_shaders)],
            'inferredSemantics': ['UV disturbance amplitude and channel response', 'lens projection and colour separation',
                                  'shape feathering', 'mask blending and threshold curves', 'particle colour sampling'],
            'fallback': 'Canvas without WebGL2 keeps base graphics, wipes and a simplified lens.',
            'animationTracks': self.tracks,
            'parameterCoverage': {
                name: {k: sorted(fields) for k, fields in groups.items()}
                for name, groups in sorted(self.parameters.items())
            },
        }


def wrap(texture):
    return [texture.m_TextureSettings.m_WrapU, texture.m_TextureSettings.m_WrapV]


def material(tree, reader, textures, wrapping, files, deps):
    props = tree['m_SavedProperties']
    shader = deps.shader(external(reader, tree['m_Shader']))

    def declared(k):
        # SavedProperties retains old fields after a shader change.
        return not shader or k in shader[1]

    floats = {k: v for k, v in props['m_Floats'] if declared(k)}
    bindings = {}
    for k, env in props['m_TexEnvs']:
        pointer = env['m_Texture']
        shared = external(reader, pointer)
        asset = shared or ref(pointer)
        if shared:
            result = deps.texture(asset)
            if result and asset not in textures:
                textures[asset] = len(files)
                image, wrapping[asset] = result
                files.append(image)
        if asset in textures and declared(k):
            bindings[k] = {'tex': textures[asset], 'scale': vec(env['m_Scale']), 'offset': vec(env['m_Offset']),
                           'wrap': wrapping[asset], 'shared': bool(shared)}
    colors = {k: vec(c, 'rgba') for k, c in props['m_Colors'] if declared(k)}
    if shader:
        deps.observe(shader[0], floats, colors, bindings)
    return {
        'name': tree['m_Name'], 'keywords': tree.get('m_ValidKeywords', []),
        'shader': shader[0] if shader else None,
        'blend': [floats.get('_SrcBlend', 5), floats.get('_Dst', floats.get('_DstBlend', 10))],
        'floats': floats, 'colors': colors,
        'textures': bindings,
    }


def layer(transform, obj, parent):
    def xy(key, default):
        return vec(transform[key]) if key in transform else default

    pos = vec(transform['m_LocalPosition'], 'xyz')
    return {
        'name': obj['m_Name'], 'parent': parent, 'active': obj['m_IsActive'],
        'anchorMin': xy('m_AnchorMin', [.5, .5]), 'anchorMax': xy('m_AnchorMax', [.5, .5]),
        'sizeDelta': xy('m_SizeDelta', [0, 0]), 'pivot': xy('m_Pivot', [.5, .5]),
        'anchoredPosition': xy('m_AnchoredPosition', pos[:2]), 'z': pos[2],
        'scale': vec(transform['m_LocalScale'], 'xyz'), 'rot': vec(transform['m_LocalRotation'], 'xyzw'),
    }


def channels(curve, prop, node, axes):
    for axis in axes:
        def value(key):
            return key[axis] if axis else key

        keys = []
        for point in curve['curve']['m_Curve']:
            key = [point['time'], value(point['value']), value(point['inSlope']), value(point['outSlope'])]
            if prop == 'active':
                key[2:] = [None, None]
            elif point.get('weightedMode'):
                key.extend([point['weightedMode'], value(point['inWeight']), value(point['outWeight'])])
            keys.append(key)
        yield {'node': node, 'prop': prop + ('.' + axis if axis else ''), 'keys': keys}


def animation(data, owner, paths):
    tracks = []
    for field, prop, axes in [('m_ScaleCurves', 'localScale', 'xyz'), ('m_RotationCurves', 'rot', 'xyzw'),
                              ('m_PositionCurves', 'localPosition', 'xyz'), ('m_FloatCurves', '', [''])]:
        for curve in data.get(field, []):
            path = owner + '/' + curve['path'] if curve['path'] else owner
            name = prop or curve['attribute'].replace('m_Color.', 'color.').replace('m_AnchoredPosition.', 'anchoredPosition.')
            name = {'m_IsActive': 'active', 'm_Alpha': 'alpha'}.get(name, name).replace('m_LocalPosition.', 'localPosition.')
            tracks.extend(channels(curve, name, paths[path], axes))
    return {'name': data['m_Name'], 'play': data['m_WrapMode'], 'tracks': tracks,
            'length': max(track['keys'][-1][0] for track in tracks)}


def compile_scene(folder, dependencies=None):
    deps = dependencies or Dependencies()
    key = folder.name
    require(key in KEYS and not folder.is_symlink(), 'Unexpected illustration')
    meta = read(folder, 'timing.json')
    bundle = source(folder, key + '.ab').read_bytes()
    require(meta['folder'] == key and hashlib.md5(bundle).hexdigest() == meta['bundleMd5'], 'Mismatched bundle')
    objects = list(load(bundle).objects)
    readers = {o.path_id: o for o in objects}
    trees = {o.path_id: o.read_typetree() for o in objects
             if o.type.name in {'Material', 'MonoBehaviour', 'ParticleSystem', 'ParticleSystemRenderer'}}
    types = {o.path_id: o.type.name for o in objects}
    files, sizes, textures, wrapping = [], {}, {}, {}
    for o in objects:
        if o.type.name == 'Texture2D':
            texture = o.read()
            files.append(source(folder, texture.m_Name + '.png'))
            sizes[o.path_id] = (texture.m_Width, texture.m_Height)
            textures[o.path_id] = len(files) - 1
            wrapping[o.path_id] = wrap(texture)
    require(len(files) == len(meta['textures']), 'Texture inventory mismatch')
    materials = {o.path_id: material(trees[o.path_id], o, textures, wrapping, files, deps)
                 for o in objects if o.type.name == 'Material'}
    ui = {ref(system): {'scale': vec(tree['_scale3D'], 'xyz'), 'color': vec(tree['m_Color'], 'rgba'),
                        'enabled': True}
          for k, tree in trees.items() if types[k] == 'MonoBehaviour' and tree['m_Enabled']
          for system in tree.get('_particles', [])}

    def sprite_data(reader, pointer):
        shared = external(reader, pointer)
        if shared:
            sprite = deps.sprite(shared)
            if not sprite:
                return None
            tex, rect = sprite
            resolved = deps.texture(tex, binding=False)
            if not resolved:
                return None
            image, wrapping[tex] = resolved
            sizes[tex] = image.size
            if tex not in textures:
                textures[tex] = len(files)
                files.append(image)
        else:
            sprite = meta['sprites'][str(ref(pointer))]
            tex = ref(sprite['texture'])
            rect = sprite['rect']
        w, h = sizes[tex]
        x, y, sw, sh = vec(rect, ('x', 'y', 'width', 'height'))
        return {'tex': textures[tex], 'uv': [x/w, y/h, (x+sw)/w, (y+sh)/h], 'wrap': wrapping[tex]}

    def spine(data):
        skeleton = trees[ref(data['skeletonDataAsset'])]
        name = skeleton['m_Name'].removesuffix('_SkeletonData')
        atlas = source(folder, name + '.atlas').read_text(encoding='utf-8-sig')
        texture = files.index(source(folder, atlas.strip().splitlines()[0]))
        return {'json': read(folder, name + '.json'), 'atlas': atlas, 'tex': texture,
                'animation': data['startingAnimation'], 'loop': bool(data['startingLoop']),
                'timeScale': data['timeScale'], 'scale': skeleton['scale'] * 100}

    def components(node, obj):
        for component in obj['m_Component']:
            c = ref(component['component'])
            if types[c] == 'CanvasGroup':
                node['alpha'] = meta['canvasGroups'][str(c)]['m_Alpha']
            if c not in trees:
                continue
            data = trees[c]
            if types[c] == 'ParticleSystem':
                if c in ui:
                    node.setdefault('particles', {})['ui'] = ui[c]
                node.setdefault('particles', {})['system'] = {
                    k: v for k, v in data.items() if not k.endswith('Module') or v.get('enabled')}
            if types[c] == 'ParticleSystemRenderer':
                group = node.setdefault('particles', {})
                group['renderer'] = data
                group['material'] = materials.get(ref(data['m_Materials'][0]))
            if types[c] != 'MonoBehaviour' or not data['m_Enabled']:
                continue
            if 'skeletonDataAsset' in data:
                node['skeleton'] = spine(data)
            if 'm_Softness' in data:
                node['clip'] = {'padding': vec(data['m_Padding'], 'xyzw'), 'softness': vec(data['m_Softness'])}
            if '_floatProperty1' in data:
                node['properties'] = {k: v for k, v in data.items() if 'Property' in k}
            if 'm_Sprite' in data or 'm_Texture' in data:
                graphic = {'color': vec(data['m_Color'], 'rgba'), 'enabled': True,
                           'preserveAspect': bool(data.get('m_PreserveAspect')),
                           'material': materials.get(ref(data['m_Material']))}
                if 'm_Sprite' in data and data['m_Sprite']['m_PathID']:
                    graphic['sprite'] = sprite_data(readers[c], data['m_Sprite'])
                elif 'm_Texture' in data and ref(data['m_Texture']):
                    tex = ref(data['m_Texture'])
                    graphic['sprite'] = {'tex': textures[tex], 'uv': [0, 0, 1, 1], 'wrap': wrapping[tex]}
                node['graphic'] = graphic

    nodes, paths, game_paths = [], {}, {}
    transforms = {**meta['rectTransforms'], **meta['transforms']}

    def visit(tr, parent=None, base=''):
        game = ref(tr['m_GameObject'])
        obj = meta['gameObjects'][str(game)]
        node = layer(tr, obj, parent)
        path = base + '/' + obj['m_Name']
        i = len(nodes)
        nodes.append(node)
        paths.setdefault(path, i)
        game_paths[game] = path
        components(node, obj)
        for child in tr['m_Children']:
            visit(transforms[str(ref(child))], i, path)

    for tr in transforms.values():
        if not ref(tr['m_Father']):
            visit(tr)
    require(len(nodes) == len(transforms), 'Disconnected scene')

    clips, autoplay = [], []
    names = [c['animationName'] for entry in meta['entries'] for c in entry['entries']]
    clip_files = {c['path_id']: c for c in meta['animationClips']}
    for item in meta['animations']:
        state = item['data']
        path = game_paths[ref(state['m_GameObject'])]
        for reference in state['m_Animations']:
            clip = clip_files[ref(reference)]
            if state['m_PlayAutomatically'] and ref(reference) == ref(state['m_Animation']):
                autoplay.append({'clip': len(clips), 'node': paths[path]})
            clips.append(animation(read(folder, clip['file']), path, paths))
    entries = [[clip['name'] for clip in clips].index(name) for name in names]
    for clip in clips:
        for track in clip['tracks']:
            prop = track['prop']
            target = nodes[track['node']].get('properties', {}).get(prop.partition('.')[0])
            counts = deps.tracks.setdefault(prop, {'total': 0, 'disabledByBinding': 0})
            counts['total'] += 1
            if target and not target.get('enable'):
                counts['disabledByBinding'] += 1
    return safe({'version': 1, 'name': key, 'reference': [1280, 720], 'nodes': nodes, 'nativeExport': True,
                 'textures': [f'{key}[ui]/{i}.png' for i in range(len(files))],
                 'clips': clips, 'autoplay': autoplay, 'entries': entries}), files


def compile_all(source_dir, cache, dependencies=None):
    deps = Dependencies(dependencies)
    require(cache.name == '.cache' and cache.is_dir() and not cache.is_symlink(), 'Choose the local app .cache')
    for key in KEYS:
        data, files = compile_scene(source_dir / key, deps)
        output = cache / 'local-story' / 'illustrations' / key
        dest = output / (key + '[ui]')
        require(dest.resolve() == dest.absolute(), 'Refusing linked output')
        dest.mkdir(parents=True, exist_ok=True)
        for i, original in enumerate(files):
            target = dest / f'{i}.png'
            require(not target.is_symlink(), 'Refusing linked output')
            if isinstance(original, Path):
                shutil.copyfile(original, target)
            else:
                original.save(target, format='PNG')
        descriptor = output / (key + '[ui].json')
        require(not descriptor.is_symlink(), 'Refusing linked output')
        descriptor.write_text(json.dumps(data, allow_nan=False, separators=(',', ':')), encoding='utf-8')
        print(key, len(data['nodes']), 'nodes,', len(data['clips']), 'clips,', len(files), 'textures')
    report = cache / 'local-story' / 'illustration-materials.json'
    require(not report.is_symlink(), 'Refusing linked output')
    report.write_text(json.dumps(deps.report(), indent=2) + '\n', encoding='utf-8')
    print(len(deps.images), 'shared textures,', deps.assignments, 'bindings,', len(deps.missing),
          'unresolved texture IDs,', len(deps.shaders), 'UI property tables,',
          len(deps.unresolved_shaders), 'other or unresolved shader IDs')
    print(len(deps.sprites), 'shared sprites,', deps.sprite_assignments, 'assignments,',
          len(deps.missing_sprites), 'unresolved sprite IDs')
    print('Local material diagnostics:', report)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--app-cache', required=True, type=Path)
    parser.add_argument('--dependencies', type=Path)
    args = parser.parse_args()
    compile_all(args.source.resolve(), args.app_cache.absolute(), args.dependencies)
