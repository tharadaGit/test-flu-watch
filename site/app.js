"use strict";

const LEVELS = {
  none: "流行前",
  epidemic: "流行入り",
  advisory: "注意報レベル",
  warning: "警報レベル",
};
const SERIES = [
  { key: "ibaraki", name: "茨城県" },
  { key: "national", name: "全国" },
];
const SVG_NS = "http://www.w3.org/2000/svg";

const fmt = (v) => v.toFixed(2);
const md = (iso) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${m}/${d}`;
};
const weekLabel = (w) => `${w.year}年第${w.week}週`;

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function svg(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function badge(level) {
  const b = el("span", { class: `badge lv-${level}` });
  b.append(el("span", { class: "dot", "aria-hidden": "true" }), LEVELS[level]);
  return b;
}

function renderTile(target, name, cur, prev) {
  target.replaceChildren();
  target.append(el("p", { class: "name" }, name));
  target.append(el("p", { class: "value" }, fmt(cur.per_sentinel)));
  if (prev) {
    const diff = cur.per_sentinel - prev.per_sentinel;
    const dir = deltaDir(diff);
    const arrow = { up: "↑", down: "↓", flat: "→" }[dir];
    const sign = diff > 0 ? "+" : "";
    target.append(
      el("p", { class: `delta ${dir}` }, `前週比 ${arrow} ${sign}${fmt(diff)}`),
    );
  }
  target.append(badge(cur.level));
}

// 描き直すたびに、前回 document に付けたリスナーを外す
let chartListeners = new AbortController();

function renderChart(container, weeks, thresholds) {
  chartListeners.abort();
  chartListeners = new AbortController();
  container.replaceChildren();
  const W = Math.max(container.clientWidth, 280);
  // スマホでは 240px、PC では横幅に合わせて最大 360px まで高くする
  const H = Math.round(Math.min(360, Math.max(240, W * 0.42)));
  const last = weeks[weeks.length - 1];
  const endText = (s) => `${s.name} ${fmt(last[s.key].per_sentinel)}`;
  // 右余白は最新点のラベルが収まる幅にする（値が 100 を超えてもはみ出さない）
  const m = { top: 12, right: rightMargin(SERIES.map(endText), 12), bottom: 26, left: 30 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;

  const maxVal = Math.max(...weeks.flatMap((w) => SERIES.map((s) => w[s.key].per_sentinel)));
  const yMax = niceMax(Math.max(maxVal, thresholds.advisory));
  const n = weeks.length;
  const x = (i) => m.left + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v) => m.top + ih - (v / yMax) * ih;

  const root = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": "今シーズンの定点当たり報告数の推移。詳しい値は「表で見る」にあります。",
  });

  // 目盛りと格子
  const tickStep = yMax <= 20 ? 5 : yMax <= 50 ? 10 : 20;
  for (let v = 0; v <= yMax; v += tickStep) {
    root.append(svg("line", { class: v === 0 ? "axis" : "grid", x1: m.left, x2: m.left + iw, y1: y(v), y2: y(v) }));
    root.append(svg("text", { x: m.left - 6, y: y(v) + 4, "text-anchor": "end" }, String(v)));
  }

  // 注意報・警報の目安線
  for (const [key, label] of [["advisory", "注意報"], ["warning", "警報"]]) {
    const v = thresholds[key];
    if (v > yMax) continue;
    root.append(svg("line", { class: "threshold", x1: m.left, x2: m.left + iw, y1: y(v), y2: y(v) }));
    root.append(svg("text", { class: "halo", x: m.left + 4, y: y(v) - 5 }, `${label} ${v}`));
  }

  // 横軸（週の開始日）
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 56))));
  weeks.forEach((w, i) => {
    if (i % every !== 0 && i !== n - 1) return;
    if (i === n - 1 && i % every !== 0 && (n - 1) % every < every / 2) return;
    root.append(svg("text", { x: x(i), y: H - 6, "text-anchor": "middle" }, md(w.start)));
  });

  // 折れ線と最新点
  for (const s of SERIES) {
    const d = weeks.map((w, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(w[s.key].per_sentinel).toFixed(1)}`).join("");
    root.append(svg("path", { class: `line ${s.key}`, d }));
  }

  // 右端の直接ラベル（重ならないようにずらす）
  const ends = SERIES.map((s) => y(last[s.key].per_sentinel));
  const labelYs = spreadLabels(ends, 14);
  SERIES.forEach((s, k) => {
    root.append(svg("circle", { class: `pt ${s.key}`, cx: x(n - 1), cy: ends[k], r: 4.5 }));
    root.append(svg("text", { class: "end-label", x: x(n - 1) + 9, y: labelYs[k] + 4 }, endText(s)));
  });

  // ホバー（タッチ）で値を表示
  const cross = svg("line", { class: "cross", y1: m.top, y2: m.top + ih, visibility: "hidden" });
  const dots = SERIES.map((s) => svg("circle", { class: `pt ${s.key}`, r: 4.5, visibility: "hidden" }));
  root.append(cross, ...dots);
  const hit = svg("rect", { x: m.left - 10, y: 0, width: iw + 20, height: H, fill: "transparent" });
  root.append(hit);

  const tip = el("div", { class: "tooltip", hidden: "" });
  container.append(root, tip);

  const show = (evt) => {
    const rect = root.getBoundingClientRect();
    const px = ((evt.clientX - rect.left) / rect.width) * W;
    const i = Math.min(n - 1, Math.max(0, Math.round(((px - m.left) / iw) * (n - 1))));
    const w = weeks[i];
    cross.setAttribute("x1", x(i));
    cross.setAttribute("x2", x(i));
    cross.setAttribute("visibility", "visible");
    SERIES.forEach((s, k) => {
      dots[k].setAttribute("cx", x(i));
      dots[k].setAttribute("cy", y(w[s.key].per_sentinel));
      dots[k].setAttribute("visibility", "visible");
    });
    tip.replaceChildren(el("div", {}, `${weekLabel(w)}（${md(w.start)}〜${md(w.end)}）`));
    for (const s of SERIES) {
      const row = el("div", { class: "row" });
      row.append(el("span", { class: `swatch s-${s.key}` }), `${s.name} ${fmt(w[s.key].per_sentinel)}`);
      tip.append(row);
    }
    tip.hidden = false;
    const scale = rect.width / W;
    // 縦線の右側に出し、はみ出すときは左側に出す
    const cx = x(i) * scale;
    const tw = tip.offsetWidth;
    const left = cx + 12 + tw <= rect.width ? cx + 12 : Math.max(0, cx - 12 - tw);
    tip.style.left = `${left}px`;
    tip.style.top = `${m.top * scale}px`;
  };
  const hide = () => {
    tip.hidden = true;
    cross.setAttribute("visibility", "hidden");
    dots.forEach((d) => d.setAttribute("visibility", "hidden"));
  };
  hit.addEventListener("pointermove", show);
  hit.addEventListener("pointerdown", show);
  // マウスは外に出たら消す。タッチは指を離しても残し、グラフの外をタップしたら消す
  hit.addEventListener("pointerleave", (evt) => {
    if (evt.pointerType === "mouse") hide();
  });
  document.addEventListener("pointerdown", (evt) => {
    if (!container.contains(evt.target)) hide();
  }, { signal: chartListeners.signal });
}

function renderTable(table, weeks) {
  table.replaceChildren();
  const head = el("tr");
  for (const h of ["週", "期間", "茨城県", "全国"]) head.append(el("th", { scope: "col" }, h));
  const thead = el("thead");
  thead.append(head);
  table.append(thead);
  const body = table.appendChild(el("tbody"));
  for (const w of [...weeks].reverse()) {
    const tr = el("tr");
    tr.append(
      el("td", {}, `第${w.week}週`),
      el("td", {}, `${md(w.start)}〜${md(w.end)}`),
      el("td", {}, fmt(w.ibaraki.per_sentinel)),
      el("td", {}, fmt(w.national.per_sentinel)),
    );
    body.append(tr);
  }
}

async function main() {
  const period = document.getElementById("period");
  try {
    const res = await fetch("data/flu.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const weeks = data.weeks;
    const latest = data.latest;
    const prev = weeks.length > 1 ? weeks[weeks.length - 2] : null;

    period.textContent = `${weekLabel(latest)}（${md(latest.start)}〜${md(latest.end)}）・${data.season}シーズン`;
    renderTile(document.getElementById("tile-ibaraki"), "茨城県", latest.ibaraki, prev?.ibaraki);
    renderTile(document.getElementById("tile-national"), "全国", latest.national, prev?.national);

    const chart = document.getElementById("chart");
    const draw = () => renderChart(chart, weeks, data.thresholds);
    draw();
    let lastWidth = chart.clientWidth;
    new ResizeObserver(() => {
      if (chart.clientWidth !== lastWidth) {
        lastWidth = chart.clientWidth;
        draw();
      }
    }).observe(chart);

    renderTable(document.getElementById("table"), weeks);
    document.getElementById("source").href = data.source;
    const gen = new Date(data.generated_at);
    document.getElementById("generated").textContent =
      `データ更新：${gen.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}`;
  } catch (err) {
    period.textContent = `データを読み込めませんでした（${err.message}）`;
    period.classList.add("error");
  }
}

main();
