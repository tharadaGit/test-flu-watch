# flu-watch

全国と茨城県のインフルエンザ流行状況（定点当たり報告数）を、スマホで手軽に確認するためのページです。

- データ：国立健康危機管理研究機構（JIHS）の感染症発生動向調査（IDWR）
- 更新：GitHub Actions が週1回データを取得し、GitHub Pages で公開（段階3で設定）

## 開発

```bash
pip install -e ".[dev]"   # pytest と ruff を入れる
python scripts/fetch_flu.py  # 今シーズンのデータを取得して site/data/flu.json を作る
pytest                    # テスト
ruff check .              # リント
ruff format .             # 整形
node --check site/app.js  # ページのスクリプトの構文チェック
python -m http.server -d site 8000  # http://localhost:8000 で表示を確認
```

## フォルダ

| 場所 | 役割 |
|---|---|
| `scripts/` | データ取得・整形（Python、標準ライブラリのみ） |
| `tests/` | テスト。`tests/fixtures/` に小さな見本データ |
| `site/` | 公開するページ。`site/data/flu.json` は自動生成 |
| `docs/plan.md` | 計画と進み具合 |
