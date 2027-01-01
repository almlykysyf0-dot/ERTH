"""Photo evidence at projected detail, matte edges and unobserved areas."""

import numpy as np
import trimesh

from server import fusion, surface3d


def test_dark_crown_uses_nearby_samples_and_preserves_white_markings():
    mesh = trimesh.creation.icosphere(subdivisions=5)
    x, y, z = mesh.vertices.T
    rows, cols = np.mgrid[-150:151, -150:151]
    mask = np.uint8(rows**2 + cols**2 <= 150**2)
    image = np.full((*mask.shape, 3), 255, np.uint8)
    image[mask != 0] = [18, 25, 30]
    image[130:171, 130:171] = 255
    prediction = np.full_like(mesh.vertices, 0.09)
    prediction[y > 0.82] = 0.97
    rgb, (_, _, region) = fusion.paint(mesh, prediction, [(image, mask)] * 4, 97)
    assert rgb[y > 0.82].max() < 0.18
    logo = (np.abs(x) < 0.1) & (np.abs(y) < 0.1) & (z > 0.95)
    assert np.all(region[logo] == 1) and rgb[logo].min() > 0.99


def test_fill_respects_disconnected_parts_and_colour_variation():
    sphere = trimesh.creation.icosphere(subdivisions=3)
    mesh = trimesh.util.concatenate([sphere, sphere.copy().apply_translation([0, 2.001, 0])])
    graph = trimesh.smoothing.laplacian_calculation(mesh).tocsr()
    y = mesh.vertices[:, 1]
    strength = np.float64(y < 0.72)
    measured = np.full_like(mesh.vertices, 0.9)
    predicted = np.full_like(mesh.vertices, 0.13)
    result = surface3d.srgb(surface3d.inferred_colour(graph, predicted, measured, strength, 97, 4))
    # Even though the black second piece is physically closer to the apex
    # than the last observed white ring, they have no shared edges.
    assert result[(y > 0.72) & (y <= 1)].min() > 0.9
    assert np.allclose(result[y > 1], predicted[y > 1])
    # Retain subtle inferred variation wherever the evidence is consistent.
    predicted[y <= 1] = 0.95 + 0.03 * mesh.vertices[y <= 1, 0, None]
    result = surface3d.srgb(surface3d.inferred_colour(graph, predicted, measured, strength, 97, 4))
    assert np.allclose(result, predicted)


def test_ridges_keep_front_texture_and_side_keeps_its_own_camera():
    mesh = trimesh.creation.icosphere(subdivisions=5)
    x, y, z = mesh.vertices.T
    ridge = (z > 0.8) & (np.abs(y) < 0.15)
    mesh.vertices[ridge, 2] += 0.045 * np.cos(45 * x[ridge])
    nz = mesh.vertex_normals[:, 2]
    mask = np.ones((240, 240), np.uint8)
    tones = [(20, 35, 100), (192, 50, 50), (50, 193, 94), (191, 50, 50)]
    views = [(np.full((*mask.shape, 3), tone, np.uint8), mask) for tone in tones]
    _, (_, _, region) = fusion.paint(mesh, np.full_like(mesh.vertices, 0.4), views, 145)
    detail = (z > 0.9) & (np.abs(y) < 0.1) & (np.abs(x) < 0.25) & (nz < 0.75) & (nz > 0.30)
    assert detail.sum() > 20 and np.mean(region[detail] == 1) > 0.90
    assert np.mean(region[x > 0.93] == 2) > 0.95


def test_extension_avoids_opaque_mixed_rim_but_keeps_a_white_stripe():
    mask = np.zeros((120, 140), np.uint8)
    mask[5:-5, 6:-6] = 1
    image = np.full((*mask.shape, 3), 255, np.uint8)
    image[mask != 0] = 25
    image[5, 6:-6] = 126
    image[6, 6:-6] = 82
    image[6, 11:19] = 255
    extended = surface3d.extend(image, mask)
    assert np.all(extended[:7, 65] == 25)
    assert np.all(extended[6, 11:19] == 255)
    assert np.all(image[6, 65] == 82)
