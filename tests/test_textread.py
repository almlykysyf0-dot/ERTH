def test_ocr_keeps_only_supported_words_and_locations():
    from server.textread import clean

    def entry(word, x, y, w, conf=95):
        return dict(word=word, confidence=conf, box=dict(x0=x, y0=y, x1=x + w, y1=y + 20))

    raw = [
        [entry("xx", 10, 5, 425), entry("#?ك0", 16, 5, 62, 42)],
        [
            entry("ARCHIVE", 190, 70, 96),
            entry("ERTH", 28, 70, 68),
            entry("DIGITAL", 100, 70, 78),
            entry("Bad", 350, 70, 32, 66),
            entry("ERTH", 28, 70, 68),
        ],
        [entry("رقمي", 40, 120, 60), entry("إرث", 108, 120, 42)],
        [entry("X", 30, 155, 9)],
    ]
    result = clean(raw, 250, 100, 500, 200)
    assert result["text"] == "ERTH DIGITAL ARCHIVE\nإرث رقمي"
    assert [w["word"] for w in result["words"]] == result["text"].split()
    assert result["words"][0]["box"] == dict(x0=14, y0=35, x1=48, y1=45)
    assert clean([raw[0], raw[-1]], 250, 100, 500, 200)["text"] == ""
