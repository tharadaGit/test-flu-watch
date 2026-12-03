// 表示用の計算（site/calc.js）のテスト。実行: node --test tests/js/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { niceMax, deltaDir, spreadLabels, textWidth, rightMargin } = require("../../site/calc.js");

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
