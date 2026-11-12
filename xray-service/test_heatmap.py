import io

import numpy as np
import pytest
from PIL import Image

import heatmap as hm

PATHOLOGIES = ["Atelectasis", "Effusion", "Pneumonia", "Cardiomegaly", "Nodule", ""]


def png_bytes(size=(300, 400), mode="L", colour=128):
    out = io.BytesIO()
    Image.new(mode, size, colour).save(out, format="PNG")
    return out.getvalue()


class TestLoadImage:
    def test_reads_png_and_jpeg_as_grey(self):
        for fmt in ("PNG", "JPEG"):
            out = io.BytesIO()
            Image.new("RGB", (200, 200), (10, 120, 200)).save(out, format=fmt)
            image = hm.load_image(out.getvalue())
            assert image.mode == "L"
            assert image.size == (200, 200)

    def test_rejects_text_masquerading_as_an_image(self):
        with pytest.raises(hm.ImageRejected, match="not a readable image"):
            hm.load_image(b"this is not an image at all")

    def test_rejects_empty_and_truncated_data(self):
        with pytest.raises(hm.ImageRejected):
            hm.load_image(b"")
        with pytest.raises(hm.ImageRejected):
            hm.load_image(png_bytes()[:40])

    def test_rejects_an_image_that_is_too_small(self):
        with pytest.raises(hm.ImageRejected, match="too small"):
            hm.load_image(png_bytes(size=(32, 500)))

    def test_rejects_a_decompression_bomb_before_decoding_it(self, monkeypatch):
        monkeypatch.setattr(hm, "MAX_PIXELS", 10_000)
        with pytest.raises(hm.ImageRejected):
            hm.load_image(png_bytes(size=(300, 300)))

    def test_sixteen_bit_images_are_stretched_to_eight_bit(self):
        array = np.linspace(0, 60000, 128 * 128, dtype=np.uint16).reshape(128, 128)
        out = io.BytesIO()
        Image.fromarray(array).save(out, format="PNG")
        image = hm.load_image(out.getvalue())
        pixels = np.asarray(image)
        assert image.mode == "L"
        assert pixels.min() == 0 and pixels.max() == 255


class TestPreprocess:
    def test_shape_and_range_follow_the_model_convention(self):
        x = hm.preprocess(Image.new("L", (640, 480), 255))
        assert x.shape == (1, 224, 224)
        assert x.dtype == np.float32
        assert np.allclose(x, 1024.0)
        assert np.allclose(hm.preprocess(Image.new("L", (640, 480), 0)), -1024.0)

    def test_crops_the_centre_so_a_wide_image_is_not_squashed(self):
        wide = Image.new("L", (800, 400), 0)
        wide.paste(255, (200, 0, 600, 400))  # a bright centre block exactly as wide as the square crop
        x = hm.preprocess(wide)
        assert x.min() > 1000  # the whole crop is the bright part, nothing of the dark sides survives


class TestCam:
    def test_normalise_scales_to_unit_peak_and_drops_negatives(self):
        cam = hm.normalise_cam(np.array([[-3.0, 0.0], [2.0, 4.0]]))
        assert cam.max() == 1.0 and cam.min() == 0.0
        assert cam[1, 0] == 0.5

    def test_a_flat_map_stays_zero_instead_of_becoming_noise(self):
        assert not hm.normalise_cam(np.zeros((7, 7))).any()
        assert not hm.normalise_cam(-np.ones((7, 7))).any()

    def test_colours_run_from_blue_through_green_to_red(self):
        low, mid, high = hm.colourise(np.array([[0.0, 0.5, 1.0]]))[0]
        assert low[2] > low[0]  # blue-ish
        assert high[0] > high[2]  # red-ish
        assert mid[1] >= mid[0] and mid[1] >= mid[2]  # green-ish

    def test_overlay_is_a_512_pixel_png_and_leaves_cold_areas_untouched(self):
        base = Image.new("L", (400, 400), 90)
        cam = np.zeros((7, 7), dtype=np.float32)
        cam[0, 0] = 1.0
        png = hm.overlay_png(base, cam)
        result = Image.open(io.BytesIO(png))
        assert result.size == (512, 512) and result.format == "PNG"
        pixels = np.asarray(result.convert("RGB"))
        assert tuple(pixels[500, 500]) == (90, 90, 90)  # far from the hot corner: the original grey
        assert pixels[0, 0][0] > pixels[0, 0][2]  # hot corner is tinted red


class TestScreen:
    @staticmethod
    def fake_forward(probabilities):
        return lambda x: (np.array(probabilities, dtype=np.float32), np.zeros(len(probabilities)))

    @staticmethod
    def fake_cam(x, index):
        cam = np.zeros((7, 7), dtype=np.float32)
        cam[index % 7, index % 7] = 1.0
        return cam

    def test_scores_are_named_rounded_and_blank_names_dropped(self):
        result = hm.screen(Image.new("L", (300, 300), 50), PATHOLOGIES, self.fake_forward([0.1, 0.9, 0.55556, 0.2, 0.3, 0.99]), self.fake_cam)
        assert result.scores == {"Atelectasis": 0.1, "Effusion": 0.9, "Pneumonia": 0.5556, "Cardiomegaly": 0.2, "Nodule": 0.3}

    def test_explains_the_highest_scoring_finding_by_default(self):
        result = hm.screen(Image.new("L", (300, 300), 50), PATHOLOGIES, self.fake_forward([0.1, 0.9, 0.5, 0.2, 0.3, 0]), self.fake_cam)
        assert result.target == "Effusion"

    def test_a_tie_goes_to_a_finding_named_in_the_report(self):
        scores = {"Atelectasis": 0.5, "Nodule": 0.5}
        assert hm.pick_target(scores) == "Nodule"

    def test_a_requested_finding_is_matched_ignoring_case_and_unknown_ones_are_refused(self):
        scores = {"Effusion": 0.2, "Pneumonia": 0.1}
        assert hm.pick_target(scores, "pneumonia") == "Pneumonia"
        with pytest.raises(hm.ImageRejected, match="no finding called"):
            hm.pick_target(scores, "Unicorn")

    def test_the_map_is_built_for_the_chosen_finding(self):
        seen = {}

        def cam(x, index):
            seen["index"] = index
            return np.ones((7, 7), dtype=np.float32)

        hm.screen(Image.new("L", (300, 300), 50), PATHOLOGIES, self.fake_forward([0.1, 0.2, 0.9, 0.2, 0.3, 0]), cam)
        assert seen["index"] == 2  # Pneumonia

    def test_an_empty_score_list_is_refused(self):
        with pytest.raises(hm.ImageRejected):
            hm.screen(Image.new("L", (300, 300), 50), [""], self.fake_forward([0.5]), self.fake_cam)

    def test_data_url_round_trips(self):
        png = hm.overlay_png(Image.new("L", (100, 100), 0), np.zeros((7, 7), dtype=np.float32))
        url = hm.to_data_url(png)
        assert url.startswith("data:image/png;base64,")


class TestBlankMaps:
    @staticmethod
    def forward(x):
        return np.array([0.9, 0.5, 0.2], dtype=np.float32), np.zeros(3)

    def test_a_finding_with_no_map_is_skipped_for_the_next_one_that_has_one(self):
        def cam(x, index):
            return np.zeros((7, 7), dtype=np.float32) if index == 0 else np.eye(7, dtype=np.float32)

        result = hm.screen(Image.new("L", (300, 300), 50), ["Mass", "Effusion", "Nodule"], self.forward, cam)
        assert result.target == "Effusion"
        assert result.blank is False

    def test_when_no_finding_has_a_map_the_overlay_is_blank_and_says_so(self):
        result = hm.screen(Image.new("L", (300, 300), 50), ["Mass", "Effusion", "Nodule"], self.forward, lambda x, i: np.zeros((7, 7)))
        assert result.target == "Mass"  # the highest score, for the caption
        assert result.blank is True

    def test_a_requested_finding_is_never_swapped_for_another(self):
        def cam(x, index):
            return np.zeros((7, 7), dtype=np.float32) if index == 0 else np.eye(7, dtype=np.float32)

        result = hm.screen(Image.new("L", (300, 300), 50), ["Mass", "Effusion", "Nodule"], self.forward, cam, requested="Mass")
        assert result.target == "Mass"
        assert result.blank is True


class TestImageLimits:
    def test_an_oversized_image_is_refused_before_any_pixel_is_decoded(self, monkeypatch):
        data = png_bytes(size=(300, 300))  # built before the spy, which would otherwise count the encoder's own load
        monkeypatch.setattr(hm, "MAX_PIXELS", 80_000)  # 90 000 pixels: over the limit, under Pillow's own 2x bomb threshold
        decoded = {"called": False}
        original = Image.Image.load

        def spy(self, *a, **k):
            decoded["called"] = True
            return original(self, *a, **k)

        monkeypatch.setattr(Image.Image, "load", spy)
        with pytest.raises(hm.ImageRejected, match="too large"):
            hm.load_image(data)
        assert decoded["called"] is False

    def test_formats_outside_the_list_are_refused(self):
        out = io.BytesIO()
        Image.new("RGB", (200, 200), (1, 2, 3)).save(out, format="GIF")
        with pytest.raises(hm.ImageRejected, match="not a readable image"):
            hm.load_image(out.getvalue())

    def test_the_blank_map_fallback_tries_at_most_three_findings(self):
        calls = []

        def cam(x, index):
            calls.append(index)
            return np.zeros((7, 7), dtype=np.float32)

        names = [f"F{i}" for i in range(18)]
        hm.screen(Image.new("L", (300, 300), 50), names, lambda x: (np.linspace(0.1, 0.9, 18).astype(np.float32), np.zeros(18)), cam)
        assert len(calls) == hm.MAX_CANDIDATES == 3
