import hashlib
import io
import json
import os
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEST = tempfile.TemporaryDirectory()
os.environ.update(
    ERTH_DATA=TEST.name,
    ERTH_ENV="test",
    ERTH_ORIGIN="",
    SMTP_HOST="",
    DATABASE_URL="sqlite:///" + TEST.name + "/test.db",
)
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from server import jobs
from server.api import app
from server.db import Db, User, engine

H = {"X-ERTH": "1"}
creds = dict(email="one@example.test", password="not-a-real-password#8", name="حساب فحص")


@pytest.fixture(scope="module")
def client():
    with TestClient(app, headers=H) as c:
        yield c
    engine.dispose()


def ok(res):
    assert res.is_success, res.text[:500]
    return res.json()


def wait(c, job):
    for _ in range(300):
        j = ok(c.get("/api/job/" + job["id"]))
        if j["state"] not in ("running", "queued"):
            return j
        time.sleep(0.25)
    pytest.fail("Job timeout")


def test_signup(client):
    c = client
    assert c.get("/api/library").status_code == 401
    assert (
        c.post(
            "/api/auth/register", json=creds, headers={"Origin": "https://elsewhere.test"}
        ).status_code
        == 403
    )
    assert ok(c.post("/api/auth/guest"))["role"] == "guest"
    assert ok(c.post("/api/auth/register", json=creds))["role"] == "user"
    assert c.get("/api/admin").status_code == 403
    ok(c.post("/api/auth/logout"))
    assert c.post("/api/auth/login", json={**creds, "password": "wrong-password"}).status_code == 401
    assert ok(c.post("/api/auth/login", json=creds))["email"] == creds["email"]
    assert "HttpOnly" in c.post("/api/auth/login", json=creds).headers["set-cookie"]
    assert len(ok(c.get("/api/account"))["sessions"]) == 1
    assert c.post("/api/auth/forgot", json={"email": creds["email"]}).status_code == 503


def test_format_and_limits(client, monkeypatch):
    assert client.post("/api/upload", files={"file": ("bad.png", b"wrong")}).status_code == 422
    assert client.post("/api/upload", files={"file": ("bad.svg", b"wrong")}).status_code == 415
    monkeypatch.setattr(jobs, "LIMIT", 20)
    assert client.post("/api/upload", files={"file": ("x.jpg", b"x" * 100)}).status_code == 413
    monkeypatch.setattr(jobs, "LIMIT", 500000)
    monkeypatch.setattr(jobs, "QUOTA", 1)
    assert client.post("/api/sample/document").status_code == 413


@pytest.mark.parametrize(
    "kind,steps,fmt",
    [
        ("image", [{"op": "restore", "value": 50}, {"op": "crop", "value": 70}, {"op": "gray"}], "jpg"),
        (
            "audio",
            [{"op": "high", "value": 90}, {"op": "denoise", "value": 10}, {"op": "normalize"}],
            "mp3",
        ),
        (
            "video",
            [
                {"op": "fps", "value": 15},
                {"op": "trim", "value": 0, "end": 2},
                {"op": "compress", "value": 22},
            ],
            "mp4",
        ),
        ("video", [{"op": "frame", "value": 1}], "mp4"),
        ("model", [{"op": "simplenormals"}], "glb"),
        ("document", [{"op": "ocr"}], "pdf"),
    ],
)
def test_media(client, kind, steps, fmt):
    c = client
    a = ok(c.post("/api/sample/" + kind))
    key = a["id"]
    j = wait(c, ok(c.post("/api/process/" + key, json={"steps": steps, "fmt": fmt})))
    assert j["state"] == "done", j
    v = next(v for v in ok(c.get("/api/asset/" + key))["versions"] if v["id"] == j["result"])
    file = c.get("/api/file/" + key + "?v=" + v["id"])
    assert file.is_success and hashlib.sha256(file.content).hexdigest() == v["sha"]
    assert hashlib.sha256(c.get("/api/file/" + key).content).hexdigest() == a["sha"]
    assert ok(c.post("/api/asset/" + key + "/verify"))["ok"]
    print(kind, v["ext"], v["size"], v["report"]["ms"], v["text"][:180])
    if kind == "audio":
        assert len(v["report"]["fft"]) == 64
    if kind == "document":
        assert "ERTH" in v["text"] and "الذاكرة" in v["text"]
        assert ok(c.get("/api/library?q=الذاكرة"))["total"] >= 1
    if kind == "image":
        assert v["report"]["width"] < a["info"]["width"]


def test_privacy_share_and_export(client):
    c = client
    sample = ROOT / "web/public/media/gate.jpg"
    a = ok(c.post("/api/upload", files={"file": ("../../gate.jpg", sample.read_bytes())}))
    key = a["id"]
    assert ok(c.post("/api/upload", files={"file": ("again.jpg", sample.read_bytes())}))["duplicate"]
    ok(c.patch("/api/asset/" + key, json={"place": "صنعاء", "notes": "private note", "favorite": True}))
    assert ok(c.get("/api/library?q=صنعاء&favorite=true"))["total"] == 1
    r = ok(c.post("/api/records", json={"name": "ألبومي", "kind": "album", "items": [key]}))
    s = ok(c.post("/api/share", json={"record": r["id"], "hours": 2}))
    other = TestClient(app, headers=H)
    ok(other.post("/api/auth/guest"))
    assert other.get("/api/file/" + key).status_code == 404
    assert other.get("/api/asset/" + key).status_code == 404
    assert other.post("/api/process/" + key, json={"steps": [], "fmt": "png"}).status_code == 404
    assert other.get("/api/library?q=صنعاء").json()["total"] == 0
    assert "private note" not in other.get("/api/view?t=" + s["key"]).text
    assert other.get("/api/view/" + key + "?t=" + s["key"]).content == sample.read_bytes()
    ok(c.delete("/api/share/" + s["id"]))
    assert other.get("/api/view?t=" + s["key"]).status_code == 404
    assert c.post("/api/pdf", json={"items": [key]}).content.startswith(b"%PDF")
    archive = zipfile.ZipFile(io.BytesIO(c.get("/api/backup").content))
    assert archive.read(key + "/original.jpg") == sample.read_bytes()
    assert json.loads(archive.read("erth.json"))["records"][0]["id"] == r["id"]
    ok(c.patch("/api/asset/" + key, json={"trash": True}))
    assert ok(c.get("/api/library?trash=true"))["total"] == 1
    ok(c.patch("/api/asset/" + key, json={"trash": False}))
    assert ok(c.get("/api/library?trash=true"))["total"] == 0


def test_queue_and_presets(client):
    c = client
    a = ok(c.post("/api/sample/image"))
    rec = ok(
        c.post(
            "/api/records",
            json={
                "kind": "workflow",
                "name": "رمادي",
                "items": [a["id"]],
                "details": {"steps": [{"op": "gray"}]},
            },
        )
    )
    assert (
        next(r for r in ok(c.get("/api/records")) if r["id"] == rec["id"])["details"]["steps"][0]["op"]
        == "gray"
    )
    assert (
        c.post(
            "/api/process/" + a["id"], json={"steps": [{"op": "volume", "value": 2}], "fmt": "png"}
        ).status_code
        == 422
    )
    ids = [
        ok(c.post("/api/process/" + a["id"], json={"steps": [{"op": "gray"}], "fmt": "png"}))
        for _ in range(3)
    ]
    ok(c.delete("/api/job/" + ids[-1]["id"]))
    assert wait(c, ids[-1])["state"] == "cancelled"
    assert all(wait(c, j)["state"] == "done" for j in ids[:2])
    assert ok(c.post("/api/assist/" + a["id"], json={"question": "إزالة الخدوش"}))["ops"]


def test_photo_mask_and_pixels(client):
    import numpy as np
    from PIL import Image

    a = ok(client.post("/api/sample/product"))
    path = "/api/photo/" + a["id"] + "/render"

    def read(payload):
        raw = client.post(path, json=payload)
        assert raw.status_code == 200, raw.text[:90]
        return np.asarray(Image.open(io.BytesIO(raw.content)).convert("RGBA"))

    base = read({})
    for cut in ("solid", "auto", "grab", "ai"):
        result = read({"cut": cut})
        assert result[0, 0, 3] == 0 and result[len(base) // 2, base.shape[1] // 2, 3] == 255
        transparent = (result[:, :, 3] == 0).mean()
        print("mask", cut, round(transparent * 100, 2))
        assert 0.4 < transparent < 0.9
    modified = read({"red": 30, "blue": -23, "light": -10})
    assert np.array_equal(modified[:, :, 0], (base[:, :, 0].astype("int16") + 30).clip(0, 255) - 10)
    assert np.array_equal(modified[:, :, 2], (base[:, :, 2].astype("int16") - 33).clip(0, 255))
    assert not np.array_equal(read({"smooth": 14, "sharp": 90, "median": 2, "blur": 1}), base)
    assert client.post(path, json={"sharp": 3000}).status_code == 422
    other = TestClient(app, headers=H)
    ok(other.post("/api/auth/guest"))
    assert other.post(path, json={}).status_code == 404


@pytest.mark.parametrize("fmt", ["jpg", "png", "webp", "bmp", "tiff", "pdf"])
def test_photo_versions(client, fmt):
    from PIL import Image

    a = ok(client.post("/api/sample/product"))
    key = a["id"]
    layer = dict(
        uid="A",
        kind="photo",
        asset=key,
        name="Product",
        nw=a["info"]["width"],
        nh=a["info"]["height"],
        x=30,
        y=20,
        w=48,
        h=40,
        flipX=True,
        flipY=False,
        rotation=30,
        opacity=70,
        hidden=False,
        blend="multiply",
        shadow=0,
        fx={"cut": "auto"},
        text="",
        color="#ffffff",
        weight=600,
        marks=[],
    )
    design = dict(w=60, h=40, layers=[layer], color="#ffddaa", back="none")
    data = io.BytesIO()
    Image.new("RGBA", (60, 40), (220, 30, 40, 0)).save(data, "PNG")

    def submit():
        return client.post(
            "/api/photo/" + key + "/save",
            data=dict(fmt=fmt, quality="92", design=json.dumps(design)),
            files={"file": ("canvas.png", data.getvalue(), "image/png")},
        )

    v = ok(submit())
    assert v["report"]["design"] == design
    output = client.get("/api/file/" + key + "?v=" + v["id"]).content
    assert hashlib.sha256(output).hexdigest() == v["sha"]
    if fmt == "pdf":
        assert output.startswith(b"%PDF")
    else:
        im = Image.open(io.BytesIO(output))
        assert im.size == (60, 40)
        if fmt in ["jpg", "bmp"]:
            assert im.convert("RGB").getpixel((0, 0)) == (255, 255, 255)
        else:
            assert im.convert("RGBA").getpixel((0, 0))[-1] == 0
    assert ok(client.post("/api/asset/" + key + "/verify"))["ok"]
    design["w"] = 62
    assert submit().status_code == 422
    design["w"] = 60
    layer["asset"] = "a" * 32
    assert submit().status_code == 404


def test_album_movie(client):
    from server import media

    ids = [ok(client.post("/api/sample/" + k))["id"] for k in ["image", "audio", "product"]]
    r = client.post("/api/slideshow", json={"items": ids})
    assert r.status_code == 200 and r.content[4:8] == b"ftyp"
    path = Path(TEST.name) / "album.mp4"
    path.write_bytes(r.content)
    info, _ = media.probe(path)
    print("album", info)
    assert info["width"] == 1280 and abs(info["duration"] - 6) < 0.1 and info.get("rate")
    assert client.post("/api/slideshow", json={"items": [ids[1]]}).status_code == 400


def test_disk_pressure_and_unavailable_processing(client, monkeypatch):
    from types import SimpleNamespace

    from server import api

    with monkeypatch.context() as m:
        m.setattr(api.shutil, "disk_usage", lambda path: SimpleNamespace(free=42))
        assert client.post("/api/sample/image").status_code == 507
    asset = ok(client.post("/api/sample/audio"))
    with monkeypatch.context() as m:
        m.setattr(api.shutil, "which", lambda name: None)
        assert not ok(client.get("/api/health"))["ffmpeg"]
        assert not ok(client.get("/api/health"))["ocr"]
    with monkeypatch.context() as m:
        m.setenv("WHISPER_PATH", "")
        response = client.post(
            "/api/process/" + asset["id"], json={"steps": [{"op": "speech"}], "fmt": "wav"}
        )
        assert response.status_code == 503 and response.json()["detail"] == "speech"


def test_image_paths_and_export_validation(client):
    from PIL import Image

    from server import media, photo

    path = Path(TEST.name) / "probe.png"
    Image.new("RGBA", (64, 32), (15, 110, 220, 100)).save(path)
    im = photo.render(path, photo.Adjust())
    assert im.getpixel((0, 0)) == (15, 110, 220, 100)
    for name in photo.Adjust.model_fields["filter"].annotation.__args__:
        assert photo.render(path, photo.Adjust(filter=name)).size == (64, 32)
    original = media.rgb(im.convert("RGB"))
    for name in ("shift", "shear", "perspective", "mirror", "flip"):
        assert media.apply(original, {"op": name, "value": 15}).shape == original.shape
    a = ok(client.post("/api/sample/product"))
    assert (
        client.post(
            "/api/photo/" + a["id"] + "/save",
            data={"fmt": "svg", "design": "{}"},
            files={"file": ("probe.png", path.read_bytes())},
        ).status_code
        == 422
    )


def test_style_previews_and_restoration(client):
    from PIL import Image

    a = ok(client.post("/api/sample/product"))
    prefix = "/api/photo/" + a["id"]
    styles = [{}, {"recovery": "classic", "strength": 0}, {"filter": "amber"}]
    styles += [
        {"recovery": key} for key in ("classic", "faded", "dim", "silk", "dust", "detail", "paper")
    ]
    raw = client.post(prefix + "/previews", json={"styles": styles})
    assert raw.status_code == 200 and raw.headers["content-type"] == "image/png"
    strip = Image.open(io.BytesIO(raw.content))
    assert strip.size == (208 * len(styles), 208)
    parts = [strip.crop((i * 208, 0, (i + 1) * 208, 208)).tobytes() for i in range(len(styles))]
    assert parts[0] == parts[1]
    assert len(set(parts)) == len(parts) - 1
    assert client.post(prefix + "/previews", json={"styles": [{}] * 25}).status_code == 422
    other = TestClient(app, headers=H)
    ok(other.post("/api/auth/guest"))
    assert other.post(prefix + "/previews", json={"styles": styles}).status_code == 404


def test_private_filter_and_backdrop(client):
    key = ok(client.post("/api/sample/product"))["id"]
    saved = {"name": "غروب", "kind": "filter", "details": {"filter": "amber", "red": 11, "cut": "auto"}}
    preset = ok(client.post("/api/records", json=saved))
    assert preset["details"]["red"] == 11 and "cut" not in preset["details"]
    link = "/api/records/" + preset["id"]
    assert ok(client.put(link, json={**saved, "name": "شروق"}))["name"] == "شروق"
    back = {"kind": "backdrop", "name": "استوديو", "items": [key]}
    assert ok(client.post("/api/records", json=back))["items"] == [key]
    other = TestClient(app, headers=H)
    ok(other.post("/api/auth/guest"))
    assert other.post("/api/records", json=back).status_code == 404
    assert other.delete(link).status_code == 404
    ok(client.delete(link))


def test_trace_transparent_art_and_limits(client):
    import xml.etree.ElementTree as ET

    from PIL import Image, ImageDraw

    key = ok(client.post("/api/sample/product"))["id"]
    url = "/api/photo/" + key + "/trace"
    art = Image.new("RGBA", (128, 96))
    brush = ImageDraw.Draw(art)
    brush.rectangle((4, 4, 122, 90), fill="#684211")
    brush.rectangle((24, 24, 90, 70), fill=(0, 0, 0, 0))
    brush.rectangle((6, 6, 14, 78), fill="#fcba22")
    from server import photo

    transparent = Path(TEST.name) / "transparent.png"
    art.save(transparent)
    assert photo.render(transparent, photo.Adjust(cut="auto")).tobytes() == art.tobytes()
    buf = io.BytesIO()
    art.save(buf, "PNG")
    files = {"file": ("art.png", buf.getvalue(), "image/png")}
    res = client.post(url, files=files, data={"options": '{"colors": 2}'})
    assert res.status_code == 200 and res.headers["content-type"] == "image/svg+xml"
    svg = ET.fromstring(res.content)
    assert (svg.get("width"), svg.get("height")) == ("128", "96")
    assert svg.get("fill-rule") == "evenodd"
    assert all(node.tag.split("}")[-1] in ("svg", "g", "path") for node in svg.iter())
    assert any(path.get("d").count("Z") == 2 for path in svg.findall(".//{*}path"))
    assert client.post(url, files=files, data={"options": '{"colors":100}'}).status_code == 422


def png_data(a):
    from PIL import Image

    buf = io.BytesIO()
    Image.fromarray(a).save(buf, "PNG")
    return buf.getvalue()


def test_view_fusion_and_stereo(client):
    import cv2 as cv
    import numpy as np
    import trimesh

    def make(w, c):
        im = np.zeros((250, 250, 4), np.uint8)
        cv.ellipse(im, (125, 125), (w, 106), 0, 0, 360, (*c, 255), -1)
        return png_data(im)

    def send(items, method="hull"):
        return client.post(
            "/api/photo/depth",
            data=dict(method=method),
            files=[("files", (f"shot{i}.png", a, "image/png")) for i, a in enumerate(items)],
        )

    front = make(82, (200, 80, 60))
    side = make(40, (120, 80, 50))
    wide = make(74, (100, 60, 120))
    back = make(81, (160, 40, 120))
    left = make(75, (95, 40, 85))

    def mesh(items):
        r = send(items)
        assert r.status_code == 200, r.content[:128]
        obj = trimesh.load(io.BytesIO(r.content), file_type="glb", force="mesh")
        assert obj.is_volume and obj.is_watertight
        return obj

    a = mesh([front, side])
    b = mesh([front, wide, back, left])
    assert a.extents[2] * 1.65 < b.extents[2]
    assert send([front, front]).json()["detail"] == "duplicateview"
    assert send([front, side], "stereo").status_code == 422
    noise = np.random.default_rng(44).integers(0, 255, (288, 480), dtype=np.uint8)
    right = np.roll(noise, -14, axis=1)
    pair = [png_data(n) for n in (noise, right)]
    result = ok(send(pair, "stereo"))
    assert abs(result["disparity"] - 14) < 0.3 and result["coverage"] > 55
    assert send(pair[::-1], "stereo").status_code == 422


def test_click_mask_recipes_and_fill(client):
    import numpy as np
    from PIL import Image

    a = np.full((300, 500, 3), 248, np.uint8)
    a[65:220, 50:180] = [200, 36, 18]
    a[65:220, 300:430] = [17, 140, 220]
    key = ok(client.post("/api/upload", files={"file": ("two.png", png_data(a), "image/png")}))["id"]
    url = f"/api/photo/{key}/"

    def render(fx):
        res = client.post(url + "render", json=fx)
        assert res.is_success
        return np.array(Image.open(io.BytesIO(res.content)))

    mask = render(dict(cut="object", seed=[0.22, 0.45]))
    assert mask[120, 110, 3] == 255 and mask[120, 370, 3] == 0
    filled = render(dict(cut="remove", seed=[0.22, 0.45]))
    assert filled[120, 110, 2] > 200 and filled[120, 370, 0] < 30
    for kind in ("document", "old"):
        result = ok(client.post(url + "suggest?kind=" + kind))
        assert result["settings"]["recovery"] != "none"
        assert not np.array_equal(render(result["settings"])[:, :, :3], a)
    assert client.post(url + "render", json={"cut": "object", "seed": [5, 0]}).status_code == 422


def test_svg_gradient_and_exact():
    import numpy as np
    from PIL import Image

    from server import vectors

    im = np.zeros((300, 480, 4), dtype=np.uint8)
    im[:, :, 0] = np.linspace(62, 154, 480, dtype=np.uint8)
    im[:, :, 1:] = [175, 255, 255]
    art = Image.fromarray(im)
    svg, info = vectors.trace(art, vectors.Trace(colors=96))
    assert b"linearGradient" in svg and b"<image" not in svg and not info["reduced"]
    exact, info = vectors.trace(art, vectors.Trace(mode="exact"))
    assert b"data:image/png;base64," in exact and info["paths"] == 0


def test_neural3d_model_and_validation(client):
    import numpy as np
    import trimesh
    from server import neural3d

    endpoint = "/api/photo/neural3d"
    source = (ROOT / "web/public/media/01-terracotta.png").read_bytes()
    files = {"file": ("photo.png", source, "image/png")}
    assert client.post(endpoint, files=files, data={"quality": "huge"}).status_code == 422
    empty = png_data(np.zeros((96, 96, 4), np.uint8))
    bad = client.post(endpoint, files={"file": ("empty.png", empty, "image/png")})
    assert bad.status_code == 422 and bad.json()["detail"] == "mask"
    with neural3d.INFERENCE:
        assert client.post(endpoint, files=files).status_code == 429
    r = client.post(endpoint, files=files, data={"quality": "fast"})
    assert r.status_code == 200, r.content[:96]
    assert r.headers["content-type"] == "model/gltf-binary"
    header = json.loads(r.content[20 : 20 + int.from_bytes(r.content[12:16], "little")])
    assert header["nodes"][0]["extras"]["method"] == "TripoSR"
    assert header["images"][0]["mimeType"] == "image/png"
    assert "uri" not in header["buffers"][0]
    mesh = trimesh.load(io.BytesIO(r.content), file_type="glb", force="mesh", process=False)
    assert np.isfinite(mesh.vertices).all() and len(mesh.faces) > 4000
    mesh.merge_vertices(merge_tex=True, merge_norm=True)
    assert mesh.is_volume and mesh.is_watertight
    assert mesh.extents.min() > 0.5


def test_fusion_fits_relative_depth_and_exports_per_view_colours():
    import cv2 as cv
    import numpy as np
    import trimesh

    from server import fusion, surface3d

    def view(w, color):
        rgb = np.full((128, w, 3), color, dtype=np.uint8)
        mask = np.zeros(rgb.shape[:2], np.uint8)
        cv.ellipse(mask, (w // 2, 64), (w // 2 - 1, 63), 0, 0, 360, 1, -1)
        return rgb, mask

    views = [
        view(w, c)
        for w, c in [
            (112, (240, 30, 20)),
            (54, (20, 230, 10)),
            (112, (30, 40, 220)),
            (54, (230, 220, 10)),
        ]
    ]
    for count in (2, 3, 4):
        obj = trimesh.creation.icosphere(subdivisions=5)
        fusion.fit(obj, [m for _, m in views[:count]])
        assert obj.is_volume and obj.is_watertight
        assert np.allclose(obj.extents / obj.extents[1], [112 / 128, 1, 54 / 128])
        painted, proj = fusion.paint(obj, np.full_like(obj.vertices, 0.2), views[:count], 97)
        sheet, uv, region = proj
        assert set(np.unique(region)) == set(range(count + 1))
        for i in range(count):
            x, y = np.rint(uv[region == i + 1][0] * [sheet.shape[1] - 1, sheet.shape[0] - 1]).astype(int)
            assert np.array_equal(sheet[y, x], views[i][0][0, 0])
        data = surface3d.glb(obj, painted, {"views": count}, proj)
        loaded = trimesh.load(io.BytesIO(data), file_type="glb", force="mesh", process=False)
        loaded.merge_vertices(merge_tex=True, merge_norm=True)
        assert loaded.is_watertight and loaded.is_volume


def test_direct_delivery_and_custom_size(client):
    from PIL import Image

    original = io.BytesIO()
    Image.new("RGBA", (60, 40), (40, 190, 100, 0)).save(original, "PNG")
    a = ok(client.post("/api/upload", files={"file": ("direct.png", original.getvalue(), "image/png")}))
    key = a["id"]
    layer = dict(
        uid="B",
        kind="photo",
        asset=key,
        name="Original",
        nw=60,
        nh=40,
        x=15,
        y=10,
        w=30,
        h=20,
        flipX=False,
        flipY=False,
        rotation=0,
        opacity=100,
        hidden=False,
        blend="multiply",
        shadow=0,
        fx={},
        text="",
        color="#ffffff",
        weight=600,
        marks=[],
    )
    design = dict(w=30, h=20, layers=[layer], color="#ffffff", back="none")

    def submit(resolution, archive="false"):
        return client.post(
            "/api/photo/" + key + "/save",
            data=dict(
                fmt="bmp",
                design=json.dumps(design),
                archive=archive,
                resolution=resolution,
                filename="منتج-جديد.bmp",
                matte="#112233",
            ),
            files={"file": ("canvas.png", original.getvalue(), "image/png")},
        )

    direct = submit("px-60")
    assert direct.status_code == 200
    assert Image.open(io.BytesIO(direct.content)).getpixel((0, 0)) == (17, 34, 51)
    assert not ok(client.get("/api/asset/" + key))["versions"]
    assert submit("px-8193").status_code == 422
    saved = ok(submit("px-60", "true"))
    assert saved["report"]["exportName"] == "منتج-جديد"
    assert saved["report"]["design"] == design


def _enhancement_payload(client):
    from PIL import Image

    original = io.BytesIO()
    Image.new("RGBA", (896, 224), (28, 20, 90, 255)).save(original, "PNG")
    asset = ok(
        client.post("/api/upload", files={"file": ("sample.png", original.getvalue(), "image/png")})
    )
    snapshot = io.BytesIO()
    im = Image.new("RGBA", (896, 224), (230, 50, 40, 255))
    im.putpixel((0, 0), (0, 0, 0, 0))
    im.save(snapshot, "PNG")
    return asset["id"], {"file": ("edits.png", snapshot.getvalue(), "image/png")}


def test_background_enhancement(client, monkeypatch):
    from PIL import Image

    from server import upscale
    from server.db import uid

    key, files = _enhancement_payload(client)
    url = "/api/photo/" + key + "/enhance"
    data = dict(token=uid(), background="true", method="nearest", scale="2")
    monkeypatch.setattr(upscale, "load", lambda: pytest.fail("Unexpected model initialization"))
    assert client.post(url, data=data).status_code == 422
    assert client.post(url, data=data, files={"file": ("bad.png", b"abc")}).status_code == 422
    wrong = io.BytesIO()
    Image.new("RGB", (88, 20)).save(wrong, "PNG")
    assert (
        client.post(url, data=data, files={"file": ("small.png", wrong.getvalue())}).status_code == 422
    )
    assert client.post(url, data={**data, "token": "X"}, files=files).status_code == 422
    previous = ok(client.get("/api/dashboard"))["used"]
    queued = ok(client.post(url, data=data, files=files))
    assert queued["id"] == data["token"] and queued["state"] == "queued"
    job = wait(client, queued)
    assert job["stage"] == job["total"] == 100 and job["state"] == "done"
    assert client.post(url, data=data, files=files).status_code == 422
    recent = ok(client.get("/api/enhancements"))
    assert any(j["id"] == job["id"] and j["name"] == "sample.png" for j in recent)
    assert len(recent) <= 8
    info = ok(client.get("/api/asset/" + key))
    version = next(v for v in info["versions"] if v["id"] == job["result"])
    assert version["report"]["enhancement"] == "nearest"
    assert (version["report"]["width"], version["report"]["height"]) == (1792, 448)
    download = client.get("/api/file/" + key, params={"v": job["result"], "download": True})
    assert "sample-ERTH-1792.png" in download.headers["content-disposition"]
    result = Image.open(io.BytesIO(download.content))
    assert result.size == (1792, 448)
    assert result.getpixel((12, 22)) == (230, 50, 40, 255)
    assert result.getpixel((0, 0))[3] == 0
    status = "/api/job/" + job["id"]
    thumb = client.get(status + "/before")
    assert thumb.headers["content-type"] == "image/webp"
    preview = Image.open(io.BytesIO(thumb.content))
    assert preview.size == (800, 200) and preview.getpixel((40, 80))[0] >= 200
    assert ok(client.get("/api/dashboard"))["used"] == previous + len(download.content) + len(
        thumb.content
    )
    assert ok(client.delete(status))["state"] == "done"
    outsider = TestClient(app, headers=H)
    ok(outsider.post("/api/auth/guest"))
    assert outsider.get(status + "/before").status_code == 404
    assert outsider.get(status).status_code == 404 and outsider.delete(status).status_code == 404
    assert outsider.post(url, data={**data, "token": uid()}, files=files).status_code == 404
    assert ok(outsider.get("/api/enhancements")) == []
    outsider.close()
    # Existing streaming downloads continue to work and do not archive an extra version.
    response = client.post(url, data=dict(method="nearest", scale="2"))
    assert response.content[:3] == bytes([0, 98, 100])
    assert Image.open(io.BytesIO(response.content[3:])).getpixel((12, 22)) == (28, 20, 90, 255)


def test_cancel_enhancement_while_processing(client, monkeypatch):
    from threading import Event

    from server import enhancement, upscale
    from server.db import uid

    key, files = _enhancement_payload(client)
    url = "/api/photo/" + key + "/enhance"
    stopped = Event()
    entered = Event()

    def block(image, size, strength, stop):
        yield 32
        entered.set()
        if stop.wait(8):
            stopped.set()
        yield image.resize(size)

    monkeypatch.setattr(upscale, "infer", block)

    def start():
        return client.post(url, data=dict(background="true", token=uid(), scale="1"), files=files)

    versions = ok(client.get("/api/asset/" + key))["versions"]
    first = "/api/job/" + ok(start())["id"]
    assert entered.wait(5)
    running = ok(client.get(first))
    assert running["state"] == "running" and running["stage"] == 32
    assert client.get(first + "/before").status_code == 404
    second = "/api/job/" + ok(start())["id"]
    assert ok(client.get(second))["state"] == "queued"
    assert start().status_code == 429
    assert ok(client.delete(second))["state"] == "cancelled"
    assert ok(client.delete(first))["state"] == "cancelled"
    assert stopped.wait(2)
    enhancement.POOL.submit(lambda: None).result(timeout=3)
    assert not enhancement._PENDING
    assert not list(enhancement.WORK.glob("enhance-*"))
    assert ok(client.get(first))["result"] is None
    assert ok(client.get("/api/asset/" + key))["versions"] == versions
    monkeypatch.setattr(jobs, "QUOTA", 1)
    assert start().status_code == 413


def test_async_enhancement_model_and_quota(client, monkeypatch):
    from PIL import Image

    from server import enhancement
    from server.db import uid

    image = io.BytesIO()
    Image.new("RGBA", (48, 32), (63, 147, 222, 255)).save(image, "PNG")
    files = {"file": ("blue.png", image.getvalue(), "image/png")}
    key = ok(client.post("/api/upload", files=files))["id"]
    url = "/api/photo/" + key + "/enhance"
    data = dict(background="true", token=uid(), scale="2", method="esrgan", strength=72)
    job = wait(client, ok(client.post(url, data=data, files=files)))
    assert job["state"] == "done"
    version = ok(client.get("/api/asset/" + key))["versions"][0]
    assert version["report"]["enhancement"] == "esrgan" and version["report"]["strength"] == 72
    assert version["id"] == job["result"]
    result = client.get("/api/file/" + key, params={"v": job["result"]})
    assert Image.open(io.BytesIO(result.content)).size == (96, 64)
    # V references a different-sized archived version. The original is no longer a valid snapshot.
    data.update(token=uid(), v=version["id"], method="bilinear")
    assert client.post(url, data=data, files=files).status_code == 422
    monkeypatch.setattr(jobs, "QUOTA", ok(client.get("/api/dashboard"))["used"] + 1)
    files = {"file": ("new-layer.png", result.content, "image/png")}
    failed = wait(client, ok(client.post(url, data=data, files=files)))
    assert failed["state"] == "failed" and failed["error"] == "quota" and not failed["result"]
    assert len(ok(client.get("/api/asset/" + key))["versions"]) == 1
    enhancement.POOL.submit(lambda: None).result(timeout=3)
    assert not list(enhancement.WORK.glob("enhance-*"))


def test_roles(client):
    with Db() as db:
        x = db.scalar(select(User).where(User.email == creds["email"]))
        x.role = "archivist"
        db.commit()
    assert "users" not in ok(client.get("/api/admin"))
    with Db() as db:
        x = db.scalar(select(User).where(User.email == creds["email"]))
        x.role = "admin"
        db.commit()
    assert ok(client.get("/api/admin"))["users"][0]["name"] == creds["name"]
    assert client.request("DELETE", "/api/account", json={"password": creds["password"]}).is_success
    assert client.get("/api/library").status_code == 401
