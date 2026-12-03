# flu-watch

全国と茨城県のインフルエンザ定点当たり報告数を表示する静的ページ。計画と進捗は `docs/plan.md`。

## コマンド
- テスト：`pytest` ／ JS：`node --test tests/js/*.test.js`（`site/calc.js` の計算）
- リント：`ruff check .` / 整形：`ruff format .`（設定は `pyproject.toml`）／JS：`node --check site/app.js`
- 表示確認：`python -m http.server -d site 8000` ＋ Playwright でスマホ幅と PC 幅（1440px）のスクリーンショット

## 構成
- `scripts/fetch_flu.py`：JIHS の IDWR 速報 teiten.csv（Shift_JIS）を第36週から順に取得し `site/data/flu.json` を作る。標準ライブラリだけ。実行: `python scripts/fetch_flu.py`
- `data/archive/`：終わったシーズンの保存（`前シーズン.json`）。無ければ `fetch_flu.py` が1回だけ取得して作り、以後は使い回す
- `site/`：GitHub Pages で公開する静的ページ。`app.js` が `data/flu.json` を読み、SVG でグラフを描く（ブラウザから JIHS を直接読まない。CORS のため）
- `tests/fixtures/`：テスト用の小さな見本データ。実データ丸ごとは置かない

## 作業環境
- Claude Code はクラウド（一時コンテナ）で動く。成果は GitHub に push しないと消える
- このコンテナから JIHS などへの通信は環境設定で許可したホストのみ

## ルール
- 段階は `docs/plan.md` の順に1つずつ。先にテストを書く
- 流行の目安：流行開始 1.0、注意報 10、警報 30（定点当たり）
- 2025年第15週に定点の基準が変わったため、それ以前との比較には注意書きを付ける

## 自動化
- `.github/workflows/update-and-deploy.yml`：毎朝データ取得→変化があればコミット→Pages に公開。main への push でも公開
- `.github/workflows/ci.yml`：push ごとにテスト・リント
