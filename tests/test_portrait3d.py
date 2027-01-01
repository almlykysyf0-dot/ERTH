import numpy as np
import trimesh

from server import portrait3d


def test_crown_cleanup_affects_both_opaque_texels_and_unseen_colour():
    # Opaque grey matte inside an otherwise dark region. Four already
    # isolated views carry identical damage, so camera voting alone fails.
    rgb = np.full((420, 270, 3), [36, 30, 33], np.uint8)
    rgb[:30] = 235
    rgb[29:58, 115:119] = 195
    rgb[130:, 85:170] = [208, 151, 121]
    rgb[158:170, 100:110] = 255
    mask = np.ones(rgb.shape[:2], np.uint8)
    views = [(rgb, mask)] * 4
    region = portrait3d.locate(rgb, mask, 18)
    repaired, anchor = portrait3d.fix_views(views, region)
    assert all(photo[:60].max() < 52 for photo, _ in repaired)
    assert np.array_equal(repaired[0][0][100:], rgb[100:])
    mesh = trimesh.creation.icosphere(subdivisions=4)
    repaired = portrait3d.fix_unseen(mesh, np.full_like(mesh.vertices, 0.94), region, anchor)
    assert repaired[mesh.vertices[:, 1] > 0.87].max() < 0.18
    assert np.allclose(repaired[mesh.vertices[:, 1] < 0], 0.94)
    assert rgb[0, 0, 0] == 235


def test_auto_requires_evidence_and_preserves_white_or_bright_detail():
    mask = np.ones((200, 160), np.uint8)
    rgb = np.full((200, 160, 3), 220, np.uint8)
    region = portrait3d.Region(0.5, 0.4, 0.28, 0.3, 0.14, False)
    assert portrait3d.fix_views([(rgb, mask)] * 4, region)[1] is None
    assert portrait3d.locate(rgb, mask, -1) is None
    rgb[:30] = 24
    rgb[10:15, 60:70] = 255
    result, _ = portrait3d.fix_views([(rgb, mask)] * 4, region)
    assert np.all(result[0][0][10:15, 60:70] == 255)


def test_single_view_dark_crown_follows_edge_only_and_preserves_transparent_margin():
    rgb = np.full((300, 220, 3), 39, np.uint8)
    mask = np.ones(rgb.shape[:2], np.uint8)
    mask[:, :12] = 0
    rgb[:14] = 215
    rgb[21:24, 122:134] = 210
    rgb[80:110] = 197
    region = portrait3d.Region(0.5, 0.34, 0.28, 0.3, 0.15, False)
    views, anchor = portrait3d.fix_views([(rgb, mask)], region)
    result = views[0][0]
    assert anchor is not None
    assert result[:12, 12:].max() < 48
    assert np.array_equal(rgb[:, :12], result[:, :12])
    assert np.array_equal(rgb[20:], result[20:])


def test_portrait_preference_keeps_the_rear_separate():
    mesh = trimesh.creation.icosphere(subdivisions=3)
    region = portrait3d.Region(0.5, 0.5, 0.29, 0.3, 0.16, True)
    u, v = (mesh.vertices[:, 0] + 1) / 2, (1 - mesh.vertices[:, 1]) / 2
    weights = portrait3d.face_weights(mesh, u, v, region)
    assert weights.max() > 0.98 and weights[mesh.vertices[:, 2] < 0].max() == 0
