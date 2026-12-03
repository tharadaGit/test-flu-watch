"""JIHS の感染症発生動向調査（IDWR）からインフルエンザの定点当たり報告数を取得し、
site/data/flu.json に保存する。

段階1で実装する。いまは土台づくり用の最小構成。
"""

from __future__ import annotations

# 流行の目安（定点当たり報告数）
EPIDEMIC_START = 1.0  # 流行開始の目安
ADVISORY = 10.0  # 注意報レベル
WARNING = 30.0  # 警報レベル


def level_of(per_sentinel: float) -> str:
    """定点当たり報告数から流行の段階を返す。"""
    if per_sentinel >= WARNING:
        return "warning"
    if per_sentinel >= ADVISORY:
        return "advisory"
    if per_sentinel >= EPIDEMIC_START:
        return "epidemic"
    return "none"


def main() -> None:
    raise SystemExit("未実装：段階1で実装します")


if __name__ == "__main__":
    main()
