// 表示用の計算（DOM を使わない関数）。ブラウザでは app.js より先に読み込み、
// テストでは node から require する。
"use strict";

// 目盛りの上限。最大値より少し余裕を持たせ、切りのよい値にする
function niceMax(v) {
  const steps = [5, 10, 15, 20, 30, 40, 50, 60, 80, 100];
  const need = v * 1.08;
  return steps.find((s) => s >= need) ?? Math.ceil(need / 20) * 20;
}

// 前週比の向き。表示は小数第2位までなので、それより小さい差は横ばい
function deltaDir(diff) {
  return diff > 0.005 ? "up" : diff < -0.005 ? "down" : "flat";
}

// 右端ラベル2つの y 座標が近すぎるとき、中点から上下に離す（入力の順を保つ）
function spreadLabels(ys, gap) {
  if (ys.length !== 2 || Math.abs(ys[0] - ys[1]) >= gap) return [...ys];
  const mid = (ys[0] + ys[1]) / 2;
  const up = mid - gap / 2;
  const down = mid + gap / 2;
  return ys[0] <= ys[1] ? [up, down] : [down, up];
}

// 文字列の表示幅の見積もり（全角は1文字分、半角は約0.62文字分）
function textWidth(text, fontSize) {
  let w = 0;
  for (const ch of text) w += ch.codePointAt(0) >= 0x2e80 ? fontSize : fontSize * 0.62;
  return w;
}

// グラフの右余白。最新点の右に置くラベルが画面からはみ出さない幅にする
function rightMargin(labels, fontSize) {
  return Math.ceil(9 + Math.max(0, ...labels.map((t) => textWidth(t, fontSize))) + 4);
}

if (typeof module !== "undefined") {
  module.exports = { niceMax, deltaDir, spreadLabels, textWidth, rightMargin };
}
