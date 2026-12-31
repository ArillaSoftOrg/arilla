from market.__main__ import spikes


def test_spikes_counts_both_directions() -> None:
    history = [["d1", 100], ["d2", 149], ["d3", 300], ["d4", 100]]
    assert spikes(history) == 2
    assert spikes([]) == 0
