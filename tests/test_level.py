import pytest

from fetch_flu import level_of


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (0.0, "none"),
        (0.99, "none"),
        (1.0, "epidemic"),
        (9.99, "epidemic"),
        (10.0, "advisory"),
        (29.99, "advisory"),
        (30.0, "warning"),
        (55.2, "warning"),
    ],
)
def test_level_of(value, expected):
    assert level_of(value) == expected
