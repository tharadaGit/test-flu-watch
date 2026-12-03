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

// 右端ラベルを出すか、と右余白。グラフの幅が狭い（スマホ）ときはラベルを出さず、
// 線を広く見せる（値はタイルに、線の区別は凡例にある）
const NARROW_CHART = 640; // 大きめのスマホの横向き（〜600px 前後）でもラベルを出さない
const MIN_RIGHT = 12;
function endLabelMargin(edgeLabels, fontSize, chartWidth) {
  const show = chartWidth >= NARROW_CHART;
  if (!show || edgeLabels.length === 0) return { show, right: MIN_RIGHT };
  return { show, right: rightMargin(edgeLabels, fontSize) };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);

// シーズン開始の週（月曜の日付）から i 週後の月曜日
function weekStart(startIso, i) {
  return new Date(utc(startIso) + 7 * i * DAY_MS).toISOString().slice(0, 10);
}

// 横軸の月の目盛り。週の真ん中（木曜）が新しい月に入った週に置く
function monthTicks(startIso, n) {
  const ticks = [];
  let prev = null;
  for (let i = 0; i < n; i++) {
    const month = new Date(utc(startIso) + (7 * i + 3) * DAY_MS).getUTCMonth() + 1;
    if (month !== prev) ticks.push({ i, label: `${month}月` });
    prev = month;
  }
  return ticks;
}

if (typeof module !== "undefined") {
  module.exports = {
    niceMax,
    deltaDir,
    spreadLabels,
    textWidth,
    rightMargin,
    weekStart,
    monthTicks,
    endLabelMargin,
  };
}
