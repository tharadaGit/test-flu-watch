from datetime import date
from pathlib import Path

import pytest

import fetch_flu
from fetch_flu import (
    build_dataset,
    build_season,
    csv_url,
    http_fetch,
    next_week,
    parse_teiten,
    season_start,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def test_parse_teiten_reads_national_and_ibaraki():
    week = parse_teiten(load("2026-47-teiten.csv"))
    assert week["year"] == 2026
    assert week["week"] == 47
    assert week["start"] == "2026-11-16"
    assert week["end"] == "2026-11-22"
    assert week["national"] == {"count": 50406, "per_sentinel": 13.51, "level": "advisory"}
    assert week["ibaraki"] == {"count": 891, "per_sentinel": 13.1, "level": "advisory"}


def test_parse_teiten_handles_dash_and_year_crossing_period():
    week = parse_teiten(load("2026-53-teiten.csv"))
    assert (week["year"], week["week"]) == (2026, 53)
    # 年をまたぐ週は開始日が前年になる（全角チルダも読める）
    assert week["start"] == "2026-12-28"
    assert week["end"] == "2027-01-03"
    # 「-」は 0 として扱う
    assert week["ibaraki"] == {"count": 0, "per_sentinel": 0.0, "level": "none"}


def test_parse_teiten_rejects_unexpected_layout():
    with pytest.raises(ValueError):
        parse_teiten("見出しだけ\r\n".encode("cp932"))


@pytest.mark.parametrize(
    ("today", "expected"),
    [
        (date(2026, 12, 3), (2026, 36)),
        (date(2026, 9, 1), (2026, 36)),  # 第36週の中
        (date(2026, 8, 30), (2025, 36)),  # 第35週はまだ前のシーズン
        (date(2027, 2, 10), (2026, 36)),
    ],
)
def test_season_start(today, expected):
    assert season_start(today) == expected


def test_next_week_crosses_year_end():
    assert next_week(2026, 47) == (2026, 48)
    assert next_week(2026, 52) == (2026, 53)
    assert next_week(2026, 53) == (2027, 1)  # 2026年は53週まである
    assert next_week(2025, 52) == (2026, 1)  # 2025年は52週まで


def test_csv_url():
    assert csv_url(2027, 1) == (
        "https://id-info.jihs.go.jp/surveillance/idwr/provisional/2027/01/2027-01-teiten.csv"
    )


def test_build_dataset_stops_at_first_missing_week():
    files = {
        (2026, 47): load("2026-47-teiten.csv"),
    }

    def fake_fetch(year, week):
        return files.get((year, week))

    data = build_dataset(fake_fetch, start=(2026, 47), generated_at="2026-12-03T00:00:00+09:00")
    assert data["season"] == "2026/27"
    assert data["generated_at"] == "2026-12-03T00:00:00+09:00"
    assert [(w["year"], w["week"]) for w in data["weeks"]] == [(2026, 47)]
    assert data["latest"]["week"] == 47


def test_build_dataset_errors_when_no_data():
    with pytest.raises(RuntimeError):
        build_dataset(lambda y, w: None, start=(2026, 36), generated_at="x")


def test_build_season_uses_current_season_when_available():
    files = {(2026, 36): load("2026-47-teiten.csv")}
    data = build_season(lambda y, w: files.get((y, w)), date(2026, 12, 3), "x")
    assert data["season"] == "2026/27"


def test_build_season_falls_back_to_previous_season_before_week36_is_published():
    # 2027年第36週（9月）になっても、第36週の速報はまだ出ていない
    files = {(2026, 36): load("2026-47-teiten.csv")}
    data = build_season(lambda y, w: files.get((y, w)), date(2027, 9, 8), "x")
    assert data["season"] == "2026/27"


@pytest.mark.parametrize("today", [date(2026, 12, 3), date(2027, 1, 13)])
def test_build_season_does_not_fall_back_in_mid_season(today):
    # シーズン途中に今シーズンのデータがないのは異常。前シーズンでごまかさずに失敗させる
    files = {(2025, 36): load("2026-47-teiten.csv")}
    with pytest.raises(RuntimeError):
        build_season(lambda y, w: files.get((y, w)), today, "x")


def test_build_season_errors_when_neither_season_has_data():
    with pytest.raises(RuntimeError):
        build_season(lambda y, w: None, date(2027, 9, 8), "x")


class _Response:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return b"ok"


def test_http_fetch_retries_on_read_timeout(monkeypatch):
    calls = []

    def fake_urlopen(req, timeout):
        calls.append(req.full_url)
        if len(calls) == 1:
            raise TimeoutError("timed out")
        return _Response()

    monkeypatch.setattr(fetch_flu.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(fetch_flu.time, "sleep", lambda s: None)
    assert http_fetch(2026, 47) == b"ok"
    assert len(calls) == 2


def test_http_fetch_gives_up_after_retries(monkeypatch):
    def fake_urlopen(req, timeout):
        raise ConnectionResetError("reset")

    monkeypatch.setattr(fetch_flu.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(fetch_flu.time, "sleep", lambda s: None)
    with pytest.raises(ConnectionResetError):
        http_fetch(2026, 47)
