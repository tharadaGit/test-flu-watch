// 表示用の計算（site/calc.js）のテスト。実行: node --test tests/js/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  niceMax,
  deltaDir,
  spreadLabels,
  textWidth,
  rightMargin,
  weekStart,
  monthTicks,
  endLabelMargin,
} = require("../../site/calc.js");

test("niceMax は少し余裕のある切りのよい上限を返す", () => {
  assert.equal(niceMax(4), 5);
  assert.equal(niceMax(10), 15); // 10 ちょうどだと線が上端に貼りつくので一段上げる
  assert.equal(niceMax(13.51), 15);
  assert.equal(niceMax(35), 40);
  assert.equal(niceMax(120), 140); // 目盛りの表を超えたら 20 刻み
});

test("deltaDir は小数第2位で丸めて同じなら横ばい", () => {
  assert.equal(deltaDir(1.2), "up");
  assert.equal(deltaDir(-0.5), "down");
  assert.equal(deltaDir(0.004), "flat");
  assert.equal(deltaDir(-0.004), "flat");
});

test("spreadLabels は近すぎる2つのラベルを上下に離す", () => {
  const out = spreadLabels([100, 104], 14);
  assert.deepEqual(out, [95, 109]);
  assert.deepEqual(spreadLabels([50, 120], 14), [50, 120]); // 離れていればそのまま
  assert.deepEqual(spreadLabels([104, 100], 14), [109, 95]); // 入力の順を保つ
});

test("textWidth は全角を1文字分、半角を約0.6文字分で見積もる", () => {
  assert.equal(textWidth("茨城県", 12), 36);
  assert.ok(Math.abs(textWidth("12.34", 10) - 31) < 0.01);
});

test("rightMargin は値が大きくてもラベルが収まる幅を返す", () => {
  const small = rightMargin(["茨城県 13.10", "全国 13.51"], 12);
  const large = rightMargin(["茨城県 102.35", "全国 98.10"], 12);
  assert.ok(large > small);
  assert.ok(large >= 9 + textWidth("茨城県 102.35", 12));
});

test("weekStart はシーズン開始から i 週後の月曜日を返す（年をまたぐ）", () => {
  assert.equal(weekStart("2026-08-31", 0), "2026-08-31");
  assert.equal(weekStart("2026-08-31", 1), "2026-09-07");
  assert.equal(weekStart("2026-08-31", 18), "2027-01-04");
});

test("monthTicks は週の真ん中（木曜）が新しい月に入った週に目盛りを置く", () => {
  const ticks = monthTicks("2026-08-31", 52);
  // 8/31 の週の木曜は 9/3 なので、最初の週は9月
  assert.deepEqual(ticks[0], { i: 0, label: "9月" });
  // 9/28 の週の木曜は 10/1 → 10月
  assert.deepEqual(ticks[1], { i: 4, label: "10月" });
  assert.equal(ticks.length, 12);
  assert.equal(ticks.at(-1).label, "8月");
});

test("endLabelMargin はスマホ幅では右のラベルを出さず、余白を小さくする", () => {
  const labels = ["茨城県 13.10", "全国 13.51"];
  assert.deepEqual(endLabelMargin(labels, 12, 358), { show: false, right: 12 });
  assert.equal(endLabelMargin(labels, 12, 600).show, false); // スマホの横向き
  const pc = endLabelMargin(labels, 12, 800);
  assert.equal(pc.show, true);
  assert.equal(pc.right, rightMargin(labels, 12));
  // 右端に置くラベルがなければ（グラフの内側に置くなら）余白はいらない
  assert.deepEqual(endLabelMargin([], 12, 800), { show: true, right: 12 });
});
