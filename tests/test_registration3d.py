"""Numerical checks for alignment, visibility and cross-view shape selection."""

import cv2 as cv
import numpy as np
import pytest
import trimesh

from server import detail3d, fusion, neural3d, registration3d


def bands(width, start, end):
    rgb = np.full((288, width, 3), 23, np.uint8)
    rgb[start:end] = [192, 126, 98]
    rgb[end:] = [84, 91, 99]
    mask = np.ones(rgb.shape[:2], np.uint8)
    mask[:20, :12] = 0
    rgb[mask == 0] = 255
    return rgb, mask


def test_crop_offset_correction_registers_colours_preserving_the_front():
    front = bands(160, 85, 180)
    right = bands(99, 95, 198)
    a, b = (registration3d.signature(view, 144) for view in (front, right))
    mapping = registration3d.row_map(a, b, False)
    assert mapping[0] == 0 and mapping[-1] == pytest.approx(143)
    assert np.min(np.diff(mapping)) > 0.6 and np.max(np.diff(mapping)) < 1.55
    fixed = registration3d.register([front, right, front, right])
    assert fixed[0] is front
    for rgb, mask in fixed[1::2]:

        def discrepancy(photo):
            return np.mean(np.abs(photo[:, 35].astype(int) - front[0][:, 35]))

        assert discrepancy(rgb) < discrepancy(right[0]) * 0.4
        assert np.all(rgb[mask > 0] <= 192)
    uniform = np.zeros_like(front[0]), front[1]
    assert registration3d.register([front, uniform])[1] is uniform


def test_refinement_improves_consensus_without_changing_order():
    y = np.repeat(np.linspace(0, 1, 128), 90)
    x = np.tile(np.linspace(0, 1, 90), 128)
    left = 0.23 * np.exp(-(((np.arange(128) - 53) / 20) ** 2))
    mask = np.uint8(np.linspace(0, 1, 220)[None, :] >= left[:, None])
    mask[:, -1] = 1
    fitted = registration3d.refine(x, y, [mask, mask]).reshape(128, 90)
    assert np.all(np.diff(fitted, axis=1) > 0)
    assert np.mean(abs(fitted[:, 0] - left)) < 0.4 * np.mean(left)
    assert fitted.min() == 0 and fitted.max() == 1


def test_flow_tracks_only_verified_features_and_preserves_edges():
    img = np.full((160, 140, 3), 130, np.uint8)
    cv.circle(img, (60, 80), 10, (235, 235, 235), -1)
    cv.circle(img, (60, 80), 5, (12, 12, 12), -1)
    moving = np.roll(img, (3, 4), axis=(0, 1))
    keep = np.ones(img.shape[:2], bool)
    flow = detail3d.correspondence(img, moving, keep)
    assert np.allclose(flow[80, 60], (4, 3), atol=1)
    assert np.all(flow[0] == 0) and np.all(flow[:, -1] == 0)
    assert detail3d.correspondence(img, img, keep) is None


def test_detail_preserves_bounds_normals_and_rear(monkeypatch):
    mesh = trimesh.creation.icosphere(subdivisions=5)
    org, normals, bounds = mesh.vertices.copy(), mesh.face_normals.copy(), mesh.bounds.copy()

    def shift(a, b, keep):
        f = np.zeros((*keep.shape, 2), np.float32)
        f[..., 0] = 2
        return cv.GaussianBlur(f * np.float32(keep[..., None]), (0, 0), 5)

    monkeypatch.setattr(detail3d, "correspondence", shift)
    detail3d.align_front(mesh, np.ones_like(org), bands(260, 85, 180))
    assert np.array_equal(mesh.bounds, bounds)
    assert np.allclose(mesh.vertices[org[:, 2] < -0.8], org[org[:, 2] < -0.8])
    assert np.max(abs(mesh.vertices - org)) > 0.004
    assert mesh.is_volume and np.all((mesh.face_normals * normals).sum(1) > 0.4)


def test_second_attempt_is_conditional_and_rejects_a_worse_front(monkeypatch):
    mesh = trimesh.creation.box()
    calls = []

    def candidate(views, n, side):
        calls.append(side)
        return mesh, None, 0, np.asarray(other if side else first)

    monkeypatch.setattr(fusion, "candidate", candidate)
    first, other = [0.05, 0.06], [0.01, 0.01]
    assert not fusion.choose_shape([], "fine")[1] and calls == [False]
    first = [0.10, 0.42]
    assert not fusion.choose_shape([], "balanced")[1] and calls == [False, False]
    assert fusion.choose_shape([], "fine")[1] and calls[-2:] == [False, True]
    other = [0.25, 0.01]
    assert not fusion.choose_shape([], "fine")[1]


@pytest.mark.parametrize("count", [2, 3, 4])
def test_side_seed_restores_camera_axes_and_handedness(count, monkeypatch):
    views = [bands(w, 90, 180) for w in [170, 89, 170, 89][:count]]
    mesh = trimesh.creation.icosphere(subdivisions=4)
    ids = [np.argmax(mesh.vertices[:, 0]), np.argmax(mesh.vertices[:, 2])]
    monkeypatch.setattr(neural3d, "encode", lambda *_: None)
    monkeypatch.setattr(neural3d, "session", lambda *_: None)
    monkeypatch.setattr(neural3d, "extract", lambda *_: (mesh, np.ones_like(mesh.vertices)))
    result, _, _, errors = fusion.candidate(views, 97, True)
    assert result.is_volume and result.is_watertight
    assert result.vertices[ids[0], 2] < 0 and result.vertices[ids[1], 0] > 0
    assert np.allclose(result.extents / result.extents[1], [170 / 288, 1, 89 / 288])
    assert len(errors) == count and np.all(np.isfinite(errors))
