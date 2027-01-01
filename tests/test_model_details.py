"""Offline checks for registration and the machine-readable texture boundary."""

import cv2 as cv
import numpy as np
import trimesh

from server import depth, fusion, neural3d, surface3d


def test_fit_front_preserves_volume_and_calibrates_aspect():
    mesh = trimesh.creation.icosphere(subdivisions=4)
    rows, columns = np.mgrid[-100:100, -85:85]
    mask = ((rows / 100) ** 2 + (columns / 85) ** 2 < 1).astype(np.uint8)
    before = np.array(mesh.faces)
    neural3d.fit_front(mesh, mask)
    assert mesh.is_volume and np.array_equal(mesh.faces, before)
    assert abs(mesh.extents[0] / mesh.extents[1] - 0.85) < 0.0001
    assert abs(mesh.extents[2] / mesh.extents[1] - 1) < 0.0001


def test_exposure_matches_only_consistent_cameras():
    front = np.full((24, 24, 3), 140, np.uint8)
    side = np.full_like(front, 116)
    back = np.full_like(front, [176, 91, 26])
    photos = [front, side, back]
    samples = [p.reshape(-1, 3) / 255.0 for p in photos]
    scores = np.ones((3, 24 * 24)) * 0.5
    projected, light = surface3d.match_lighting(photos, samples, scores)
    assert np.all(projected[0] == front) and np.all(projected[2] == back)
    assert abs(int(projected[1][0, 0, 0]) - 140) < 10
    assert np.allclose(light[1], surface3d.linear(projected[1].reshape(-1, 3) / 255.0))
    scores[1] = 0
    separated, _ = surface3d.match_lighting(photos, samples, scores)
    assert np.array_equal(separated[1], side)


def test_uv_seam_has_same_linear_colour_at_shared_vertex():
    indices = np.array([[0, 1, 2], [2, 1, 3]])
    marked = np.array([True, False])
    photo = np.array([[[16, 15, 14], [128, 185, 105]], [[179, 76, 82], [77, 120, 192]]], np.uint8)
    tex = np.array([[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]])
    colour = np.full((4, 3), 0.3)
    factor = surface3d.seam_colours(indices, marked, photo, tex, colour)
    pixels = surface3d.linear(surface3d.sample(photo, *tex[1:3].T))
    assert np.allclose(pixels * factor[1:3], colour[1:3])
    assert np.all((colour >= 0) & (colour <= 1))
    assert np.all(factor[0] == 1)


def test_studio_crop_removes_connected_jpeg_halo_but_keeps_legs_and_highlights(monkeypatch):
    # A bright, low-contrast fringe attached to the armchair must not drive
    # TripoSR, the bounding box, or the projected colours of occluded surfaces.
    shape = np.zeros((232, 296), np.uint8)
    shape[30:185, 38:259] = 1
    shape[185:216, 44:46] = 1
    shape[185:216, 247:249] = 1
    shape[74:91, 61:83] = 0
    prior = cv.dilate(shape, np.ones((9, 9), np.uint8))
    prior[74:91, 61:83] = 0
    source = np.full((*shape.shape, 4), 255, np.uint8)
    source[prior != 0, :3] = (251, 245, 246)
    source[shape != 0, :3] = (137, 32, 49)
    source[185:216, :, :3][shape[185:216] != 0] = (71, 39, 12)
    source[109:118, 143:151, :3] = 255
    monkeypatch.setattr(depth, "segment", lambda *_, **_kw: prior * 255)
    rgb, mask = depth.crop(source, "pro")
    assert np.array_equal(mask, shape[30:216, 38:259])
    tex = surface3d.extend(rgb, mask)
    assert np.all(tex[80, 108] == 255)
    assert (tex[-1, 6] == [71, 39, 12]).all()
    assert (tex[-1, -11] == [71, 39, 12]).all()
    assert tex[0].max() < 150
    assert (tex[50, 30] == [137, 32, 49]).all()


def test_cropped_texture_does_not_extend_mixed_outer_row():
    rgb = np.full((32, 60, 3), [125, 23, 35], dtype=np.uint8)
    rgb[0] = (195, 153, 164)
    mask = np.ones(rgb.shape[:2], np.uint8)
    assert (surface3d.extend(rgb, mask)[0] == [125, 23, 35]).all()
    # Explicit transparency is authoritative, even on a white product.
    rgba = np.full((64, 92, 4), 255, dtype=np.uint8)
    rgba[:, :, 3] = 0
    rgba[16:48, 16:76, :3] = rgb
    rgba[16:48, 16:76, 3] = 255
    result, silhouette = depth.crop(rgba, "pro")
    assert np.array_equal(result, rgb) and silhouette.all()


def test_multi_view_smoothing_preserves_narrow_supports_and_extents():
    mesh = trimesh.creation.icosphere(subdivisions=4)
    rng = np.random.default_rng(17)
    mesh.vertices *= rng.uniform(0.994, 1.006, (len(mesh.vertices), 1))
    mask = np.ones((128, 160), dtype=np.uint8)
    mask[96:, 9:-9] = 0
    before = mesh.vertices.copy()
    bounds = mesh.bounds.copy()
    normals = mesh.face_normals.copy()
    roughness = np.median(mesh.face_adjacency_angles)
    support = fusion.unit(-before[:, 1]) > 0.78
    fusion.polish(mesh, [mask, mask])
    assert np.array_equal(before[support], mesh.vertices[support])
    assert np.array_equal(bounds, mesh.bounds)
    assert np.all(np.sum(normals * mesh.face_normals, axis=1) > 0)
    assert mesh.is_volume and np.median(mesh.face_adjacency_angles) < roughness
