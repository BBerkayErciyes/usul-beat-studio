"""The signal processing of the render engine: a buffer is a loop, and the dynamics keep what they promise."""

import numpy as np

from usul_worker.engine import dsp

# A prime number of frames, so the extension to a fast length is used.
LENGTH = 40_009
SHIFT = 12_345


def noise(channels: int = 2) -> np.ndarray:
    return dsp.random("test").standard_normal((LENGTH, channels)) * 0.3


def assert_loops(process, loop: np.ndarray, tolerance: float = 1e-6) -> None:
    """A loop that is started somewhere else gives the same result, started there. So it has no seam."""
    shifted = process(np.roll(loop, SHIFT, axis=0))
    np.testing.assert_allclose(shifted, np.roll(process(loop), SHIFT, axis=0), atol=tolerance)


def test_fast_length_has_small_factors_only():
    for length in (1, 7, LENGTH, 498_071):
        result = dsp.fast_length(length)
        rest = result
        for factor in (2, 3, 5):
            while rest % factor == 0:
                rest //= factor
        assert rest == 1
        assert result >= length


def test_filters_reverb_and_echo_treat_the_buffer_as_a_loop():
    room = dsp.impulse(0.3, predelay=0.01, name="test")
    assert_loops(lambda x: dsp.filtered(x, dsp.high_pass(200), dsp.peak(900, 6)), noise())
    assert_loops(lambda x: dsp.reverb(x, room), noise())
    assert_loops(lambda x: dsp.echo(x, 0.1, feedback=0.4, hz=3000), noise())
    assert_loops(lambda x: dsp.saturated(x, np.tanh), noise())


def test_saturation_leaves_a_quiet_tone_as_it_is_and_true_peak_sees_between_the_samples():
    # A quarter of the sample rate, shifted so that no sample falls on a crest.
    tone = np.sin(2 * np.pi * np.arange(4000) / 4 + np.pi / 4)
    np.testing.assert_allclose(dsp.saturated(tone, lambda x: x), tone, atol=1e-3)
    assert np.abs(tone).max() < 0.71
    np.testing.assert_allclose(dsp.true_peak(tone), 1, atol=1e-3)


def test_a_filter_on_a_tone_gives_what_the_filter_says():
    time = np.arange(dsp.SR) / dsp.SR
    tone = np.sin(2 * np.pi * 1000 * time)
    # A second order low pass at a frequency has a gain of q there.
    np.testing.assert_allclose(np.abs(dsp.filtered(tone, dsp.low_pass(1000, 0.5))).max(), 0.5, atol=1e-3)


def test_reverb_is_a_circular_convolution():
    loop, kernel = noise(1)[:, 0], dsp.random("kernel").standard_normal(500)
    folded = np.zeros(LENGTH)
    folded[: len(kernel)] = kernel
    expected = np.fft.irfft(np.fft.rfft(loop) * np.fft.rfft(folded), LENGTH)
    np.testing.assert_allclose(dsp.convolved(loop, kernel), expected, atol=1e-9)


def test_released_is_the_largest_earlier_reduction_minus_the_fall_back():
    reduction = np.zeros(200)
    reduction[[10, 50]] = 6.0, 1.0
    speed = 0.1 * dsp.SR  # 0.1 dB per frame.
    result = dsp.released(reduction, speed)
    np.testing.assert_allclose(result[[9, 10, 11, 50]], [0, 6, 5.9, 2], atol=1e-9)


def test_the_limiter_keeps_every_sample_under_the_ceiling_and_loops():
    loud = noise() * 4
    result = dsp.limited(loud, 0.5)
    assert np.abs(result).max() <= 0.5 + 1e-9
    assert_loops(lambda x: dsp.limited(x, 0.5), loud)


def test_a_duck_is_down_when_the_hit_starts_also_at_the_loop_point():
    gain = dsp.duck(dsp.SR, [0, dsp.SR // 2], depth_db=9, hold=0.03, release=0.1)
    np.testing.assert_allclose(gain[[0, dsp.SR // 2]], dsp.db(-9), atol=1e-9)
    assert gain[dsp.SR // 4] == 1
    assert 0.3 < gain[-60] < 1  # Already on its way down before the hit on frame 0.


def test_filters_in_the_convolution_give_the_same_as_filters_after_it():
    loop, room = noise(), dsp.impulse(0.3, predelay=0.01, name="test")
    filters = dsp.high_pass(280), dsp.low_pass(7500)
    np.testing.assert_allclose(
        dsp.reverb(loop, room, *filters), dsp.filtered(dsp.reverb(loop, room), *filters), atol=1e-6
    )
