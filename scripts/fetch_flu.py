"""JIHS の感染症発生動向調査（IDWR）速報から、インフルエンザの定点当たり報告数を
今シーズン分（第36週〜最新週）取得し、site/data/flu.json に保存する。

使い方: python scripts/fetch_flu.py [出力先]
"""

from __future__ import annotations

import csv
import io
import json
import re
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

# 流行の目安（定点当たり報告数）
EPIDEMIC_START = 1.0  # 流行開始の目安
ADVISORY = 10.0  # 注意報レベル
WARNING = 30.0  # 警報レベル

SEASON_START_WEEK = 36  # インフルエンザのシーズンは第36週から翌年第35週
FALLBACK_WEEKS = 3  # 新シーズンの速報が出るまで前シーズンを表示する期間（週）
BASE_URL = "https://id-info.jihs.go.jp/surveillance/idwr/provisional"
SOURCE_PAGE = "https://id-info.jihs.go.jp/surveillance/idwr/index.html"
DISEASE = "インフルエンザ"
REGIONS = {"national": "総数", "ibaraki": "茨城県"}
JST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = ROOT / "site" / "data" / "flu.json"
# 終わったシーズンは値がほぼ変わらないので、一度取得したら保存して使い回す
ARCHIVE_DIR = ROOT / "data" / "archive"
# 2025年第15週に定点の基準が変わった。これより前に始まったシーズンとは単純に比べられない
BASELINE_CHANGE = (2025, 15)

# 例: 2026年47週(11月16日〜11月22日)  ※チルダは全角・波ダッシュの両方がある
PERIOD_RE = re.compile(
    r"(\d{4})年(\d{1,2})週\((\d{1,2})月(\d{1,2})日[〜～~](\d{1,2})月(\d{1,2})日\)"
)

Fetch = Callable[[int, int], bytes | None]


def level_of(per_sentinel: float) -> str:
    """定点当たり報告数から流行の段階を返す。"""
    if per_sentinel >= WARNING:
        return "warning"
    if per_sentinel >= ADVISORY:
        return "advisory"
    if per_sentinel >= EPIDEMIC_START:
        return "epidemic"
    return "none"


def _number(text: str) -> float:
    text = text.strip().replace(",", "")
    return 0.0 if text in ("", "-") else float(text)


def _period(year: int, week: int, sm: int, sd: int, em: int, ed: int) -> tuple[str, str]:
    # 第1週の開始日は前年12月のことがある
    start_year = year - 1 if week == 1 and sm == 12 else year
    end_year = start_year + 1 if em < sm else start_year
    return date(start_year, sm, sd).isoformat(), date(end_year, em, ed).isoformat()


def parse_teiten(raw: bytes) -> dict:
    """週ごとの teiten.csv（Shift_JIS）から全国と茨城の値を取り出す。"""
    rows = list(csv.reader(io.StringIO(raw.decode("cp932"))))
    if len(rows) < 5:
        raise ValueError("teiten.csv の形式が想定と違います（行が足りません）")

    match = PERIOD_RE.search(rows[1][0]) if rows[1] else None
    if not match:
        raise ValueError(f"週の表記を読めません: {rows[1][:1]}")
    year, week, sm, sd, em, ed = (int(g) for g in match.groups())

    try:
        col = rows[2].index(DISEASE)
    except ValueError as e:
        raise ValueError(f"{DISEASE} の列が見つかりません") from e
    if rows[3][col : col + 2] != ["報告", "定当"]:
        raise ValueError("報告・定当の列が想定と違います")

    by_name = {row[0]: row for row in rows[4:] if row}
    start, end = _period(year, week, sm, sd, em, ed)
    result: dict = {"year": year, "week": week, "start": start, "end": end}
    for key, name in REGIONS.items():
        row = by_name.get(name)
        if row is None:
            raise ValueError(f"{name} の行が見つかりません")
        per = _number(row[col + 1])
        result[key] = {"count": int(_number(row[col])), "per_sentinel": per, "level": level_of(per)}
    return result


def season_start(today: date) -> tuple[int, int]:
    """today が属するシーズンの開始（年, 週）を返す。"""
    iso_year, iso_week, _ = today.isocalendar()
    if iso_week >= SEASON_START_WEEK:
        return iso_year, SEASON_START_WEEK
    return iso_year - 1, SEASON_START_WEEK


def next_week(year: int, week: int) -> tuple[int, int]:
    weeks_in_year = date(year, 12, 28).isocalendar()[1]
    return (year + 1, 1) if week >= weeks_in_year else (year, week + 1)


def csv_url(year: int, week: int) -> str:
    return f"{BASE_URL}/{year}/{week:02d}/{year}-{week:02d}-teiten.csv"


def build_dataset(fetch: Fetch, start: tuple[int, int], generated_at: str) -> dict:
    """start の週から、データがない週かシーズンの終わりまで順に取得してまとめる。"""
    weeks = []
    year, week = start
    end = (start[0] + 1, SEASON_START_WEEK)  # 翌年の第36週からは次のシーズン
    while (year, week) < end:
        raw = fetch(year, week)
        if raw is None:
            break
        weeks.append(parse_teiten(raw))
        year, week = next_week(year, week)
    if not weeks:
        raise RuntimeError(f"{start[0]}年第{start[1]}週のデータが取得できませんでした")
    return {
        "generated_at": generated_at,
        "source": SOURCE_PAGE,
        "season": season_label(start[0]),
        "thresholds": {"epidemic": EPIDEMIC_START, "advisory": ADVISORY, "warning": WARNING},
        "latest": weeks[-1],
        "weeks": weeks,
    }


def build_season(fetch: Fetch, today: date, generated_at: str) -> dict:
    """today のシーズンを取得する。新シーズンの第36週がまだ公開されていなければ
    （毎年9月の約10日間）、前のシーズンを表示し続ける。"""
    start = season_start(today)
    try:
        return build_dataset(fetch, start, generated_at)
    except RuntimeError:
        # シーズン途中でデータがないのは異常なので、始まりの数週だけ前シーズンに戻す
        if not 0 <= today.isocalendar()[1] - SEASON_START_WEEK <= FALLBACK_WEEKS:
            raise
        return build_dataset(fetch, (start[0] - 1, SEASON_START_WEEK), generated_at)


def season_label(start_year: int) -> str:
    return f"{start_year}/{(start_year + 1) % 100:02d}"


def load_previous(fetch: Fetch, start_year: int, archive_dir: Path) -> dict:
    """start_year に始まったシーズンを、保存済みならファイルから、なければ取得して保存する。"""
    path = archive_dir / f"{season_label(start_year).replace('/', '-')}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    data = build_dataset(fetch, (start_year, SEASON_START_WEEK), "")
    archived = {"season": data["season"], "weeks": data["weeks"]}
    archive_dir.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(archived, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return archived


def with_previous(current: dict, fetch: Fetch, archive_dir: Path) -> dict:
    """今シーズンのデータに前シーズンを添える。前シーズンが取れなくてもページは出す。"""
    start_year = int(current["season"][:4]) - 1
    try:
        prev = load_previous(fetch, start_year, archive_dir)
    except RuntimeError:
        return {**current, "previous": None}
    comparable = (start_year, SEASON_START_WEEK) >= BASELINE_CHANGE
    return {**current, "previous": {**prev, "comparable": comparable}}


def http_fetch(year: int, week: int, retries: int = 3) -> bytes | None:
    """CSV を取得する。まだ公開されていない週（404）は None。"""
    url = csv_url(year, week)
    req = urllib.request.Request(url, headers={"User-Agent": "flu-watch/0.1"})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if attempt == retries - 1:
                raise
        except OSError:  # 接続の失敗、読み込み途中のタイムアウトや切断（URLError を含む）
            if attempt == retries - 1:
                raise
        time.sleep(2 * (attempt + 1))
    return None


def main(argv: list[str]) -> None:
    output = Path(argv[1]) if len(argv) > 1 else DEFAULT_OUTPUT
    now = datetime.now(JST)
    data = build_season(http_fetch, now.date(), now.isoformat(timespec="seconds"))
    data = with_previous(data, http_fetch, ARCHIVE_DIR)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    latest = data["latest"]
    print(
        f"{len(data['weeks'])}週分を保存: {output}\n"
        f"最新 {latest['year']}年第{latest['week']}週 "
        f"全国 {latest['national']['per_sentinel']} / 茨城 {latest['ibaraki']['per_sentinel']}"
    )
    if data["previous"]:
        print(f"前シーズン {data['previous']['season']}: {len(data['previous']['weeks'])}週分")


if __name__ == "__main__":
    main(sys.argv)
