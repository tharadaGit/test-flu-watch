"use strict";

const LEVELS = {
  none: "流行前",
  epidemic: "流行入り",
  advisory: "注意報レベル",
  warning: "警報レベル",
};
const REGIONS = [
  { key: "ibaraki", name: "茨城県" },
  { key: "national", name: "全国" },
];
const SVG_NS = "http://www.w3.org/2000/svg";
const LABEL_FONT = 12;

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

function renderTile(target, name, cur, prev, lastSeason) {
  target.replaceChildren();
  target.append(el("p", { class: "name" }, name));
  target.append(el("p", { class: "value" }, fmt(cur.per_sentinel)));
  if (prev) {
    const diff = cur.per_sentinel - prev.per_sentinel;
    const dir = deltaDir(diff);
    const arrow = { up: "↑", down: "↓", flat: "→" }[dir];
    const sign = diff > 0 ? "+" : "";
    target.append(el("p", { class: `delta ${dir}` }, `前週比 ${arrow} ${sign}${fmt(diff)}`));
  }
  if (lastSeason) {
    target.append(el("p", { class: "last-season" }, `前シーズン同時期 ${fmt(lastSeason.per_sentinel)}`));
  }
  target.append(badge(cur.level));
}

// 描き直すたびに、前回 document に付けたリスナーを外す
const docListeners = new Map();

/**
 * 折れ線グラフを描く。
 * opts.n: 横軸の週の数
 * opts.series: [{ cls, values: (数値|undefined)[], endLabel?: string }]
 * opts.xTicks: [{ i, label }]
 * opts.marks: [{ i, v, cls, text }]（ピークなどの注記）
 * opts.tip(i): 吹き出しの中身 { title, rows: [{ swatch, text }] } または null
 */
function renderLineChart(container, opts) {
  docListeners.get(container)?.abort();
  const listeners = new AbortController();
  docListeners.set(container, listeners);
  container.replaceChildren();

  const { n, series, thresholds } = opts;
  const W = Math.max(container.clientWidth, 280);
  // スマホでは 240px、PC では横幅に合わせて最大 360px まで高くする
  const H = Math.round(Math.min(360, Math.max(240, W * 0.42)));
  const lastIdx = (s) => s.values.findLastIndex((v) => v !== undefined);
  // 右端まで届いた線のラベルだけが右余白を使う（途中で終わる線のラベルはグラフの内側）
  const edgeLabels = series.filter((s) => s.endLabel && lastIdx(s) === n - 1);
  const layout = endLabelMargin(
    edgeLabels.map((s) => s.endLabel),
    LABEL_FONT,
    W,
  );
  const ends = series.filter((s) => s.endLabel && (layout.show || lastIdx(s) < n - 1));
  const m = { top: 12, right: layout.right, bottom: 26, left: 30 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;

  const all = series.flatMap((s) => s.values.filter((v) => v !== undefined));
  const yMax = niceMax(Math.max(...all, thresholds.advisory));
  const x = (i) => m.left + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v) => m.top + ih - (v / yMax) * ih;

  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opts.aria });

  // 目盛りと格子
  const tickStep = yMax <= 20 ? 5 : yMax <= 50 ? 10 : 20;
  for (let v = 0; v <= yMax; v += tickStep) {
    const cls = v === 0 ? "axis" : "grid";
    root.append(svg("line", { class: cls, x1: m.left, x2: m.left + iw, y1: y(v), y2: y(v) }));
    root.append(svg("text", { x: m.left - 6, y: y(v) + 4, "text-anchor": "end" }, String(v)));
  }

  // 注意報・警報の目安線
  for (const [key, label] of [
    ["advisory", "注意報"],
    ["warning", "警報"],
  ]) {
    const v = thresholds[key];
    if (v > yMax) continue;
    root.append(
      svg("line", { class: "threshold", x1: m.left, x2: m.left + iw, y1: y(v), y2: y(v) }),
    );
    // 比較のグラフでは、値が小さい夏（右端）に置いて線と重ならないようにする
    const atEnd = opts.thresholdLabelAt === "end";
    const tx = atEnd ? m.left + iw - 4 : m.left + 4;
    const anchor = atEnd ? "end" : "start";
    root.append(
      svg("text", { class: "halo", x: tx, y: y(v) - 5, "text-anchor": anchor }, `${label} ${v}`),
    );
  }

  // 横軸の目盛り（ラベル同士が近すぎるときは間引く）
  const minGap = opts.tickGap ?? 34;
  let lastX = -Infinity;
  for (const t of opts.xTicks) {
    if (x(t.i) - lastX < minGap) continue;
    lastX = x(t.i);
    root.append(svg("text", { x: x(t.i), y: H - 6, "text-anchor": "middle" }, t.label));
  }

  // 折れ線（値のない週で線を切る）
  for (const s of series) {
    let d = "";
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === undefined) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    root.append(svg("path", { class: `line ${s.cls}`, d }));
  }

  // 注記（前シーズンのピークなど）
  for (const mk of opts.marks ?? []) {
    root.append(svg("circle", { class: `pt ${mk.cls}`, cx: x(mk.i), cy: y(mk.v), r: 4 }));
    const anchor = x(mk.i) > m.left + iw * 0.7 ? "end" : "start";
    const dx = anchor === "end" ? -8 : 8;
    root.append(
      svg(
        "text",
        { class: "halo mark-label", x: x(mk.i) + dx, y: Math.max(y(mk.v) + 4, m.top + 10) },
        mk.text,
      ),
    );
  }

  // 最新点（右端まで届いた線は、スマホ幅ではラベルなしで点だけ）
  for (const s of series.filter((s) => s.endLabel && !ends.includes(s))) {
    const i = lastIdx(s);
    root.append(svg("circle", { class: `pt ${s.cls}`, cx: x(i), cy: y(s.values[i]), r: 4.5 }));
  }

  // 最新点と右のラベル（重ならないようにずらす）
  const pts = ends.map((s) => y(s.values[lastIdx(s)]));
  const labelYs = spreadLabels(pts, 14);
  ends.forEach((s, k) => {
    const i = lastIdx(s);
    root.append(svg("circle", { class: `pt ${s.cls}`, cx: x(i), cy: pts[k], r: 4.5 }));
    root.append(
      svg("text", { class: "end-label halo", x: x(i) + 9, y: labelYs[k] + 4 }, s.endLabel),
    );
  });

  // ホバー（タッチ）で値を表示
  const cross = svg("line", { class: "cross", y1: m.top, y2: m.top + ih, visibility: "hidden" });
  const dots = series.map((s) => svg("circle", { class: `pt ${s.cls}`, r: 4.5, visibility: "hidden" }));
  root.append(cross, ...dots);
  const hit = svg("rect", { x: m.left - 10, y: 0, width: iw + 20, height: H, fill: "transparent" });
  root.append(hit);

  const tip = el("div", { class: "tooltip", hidden: "" });
  container.append(root, tip);

  const hide = () => {
    tip.hidden = true;
    cross.setAttribute("visibility", "hidden");
    dots.forEach((d) => d.setAttribute("visibility", "hidden"));
  };
  const show = (evt) => {
    const rect = root.getBoundingClientRect();
    const px = ((evt.clientX - rect.left) / rect.width) * W;
    const i = Math.min(n - 1, Math.max(0, Math.round(((px - m.left) / iw) * (n - 1))));
    const content = opts.tip(i);
    if (!content) return hide();
    cross.setAttribute("x1", x(i));
    cross.setAttribute("x2", x(i));
    cross.setAttribute("visibility", "visible");
    series.forEach((s, k) => {
      const v = s.values[i];
      dots[k].setAttribute("visibility", v === undefined ? "hidden" : "visible");
      if (v === undefined) return;
      dots[k].setAttribute("cx", x(i));
      dots[k].setAttribute("cy", y(v));
    });
    tip.replaceChildren(el("div", {}, content.title));
    for (const r of content.rows) {
      const row = el("div", { class: "row" });
      row.append(el("span", { class: `swatch ${r.swatch}` }), r.text);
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
  hit.addEventListener("pointermove", show);
  hit.addEventListener("pointerdown", show);
  // マウスは外に出たら消す。タッチは指を離しても残し、グラフの外をタップしたら消す
  hit.addEventListener("pointerleave", (evt) => {
    if (evt.pointerType === "mouse") hide();
  });
  document.addEventListener(
    "pointerdown",
    (evt) => {
      if (!container.contains(evt.target)) hide();
    },
    { signal: listeners.signal },
  );
}

// 今シーズンの推移（茨城と全国）
function renderSeasonChart(container, weeks, thresholds) {
  const last = weeks[weeks.length - 1];
  renderLineChart(container, {
    n: weeks.length,
    thresholds,
    aria: "今シーズンの定点当たり報告数の推移。詳しい値は「表で見る」にあります。",
    series: REGIONS.map((r) => ({
      cls: r.key,
      values: weeks.map((w) => w[r.key].per_sentinel),
      endLabel: `${r.name} ${fmt(last[r.key].per_sentinel)}`,
    })),
    xTicks: weeks.map((w, i) => ({ i, label: md(w.start) })),
    tickGap: 52,
    tip: (i) => {
      const w = weeks[i];
      return {
        title: `${weekLabel(w)}（${md(w.start)}〜${md(w.end)}）`,
        rows: REGIONS.map((r) => ({
          swatch: `s-${r.key}`,
          text: `${r.name} ${fmt(w[r.key].per_sentinel)}`,
        })),
      };
    },
  });
}

// 前シーズンとの比較（1地域ずつ。シーズン開始からの週で重ねる）
function renderCompareChart(container, data, region) {
  const cur = data.weeks;
  const prev = data.previous.weeks;
  const n = Math.max(52, cur.length, prev.length);
  const start = cur[0].start;
  const curVals = Array.from({ length: n }, (_, i) => cur[i]?.[region.key].per_sentinel);
  const prevVals = Array.from({ length: n }, (_, i) => prev[i]?.[region.key].per_sentinel);
  const peak = prevVals.reduce((best, v, i) => (v > prevVals[best] ? i : best), 0);
  const lastCur = cur[cur.length - 1][region.key].per_sentinel;

  renderLineChart(container, {
    n,
    thresholds: data.thresholds,
    aria: `${region.name}の今シーズンと前シーズンの定点当たり報告数の比較。`,
    series: [
      { cls: "prev", values: prevVals },
      { cls: region.key, values: curVals, endLabel: `今週 ${fmt(lastCur)}` },
    ],
    xTicks: monthTicks(start, n),
    tickGap: 26,
    thresholdLabelAt: "end",
    marks: [
      {
        i: peak,
        v: prevVals[peak],
        cls: "prev",
        text: `前シーズンのピーク ${fmt(prevVals[peak])}（${md(prev[peak].start)}〜）`,
      },
    ],
    tip: (i) => {
      const rows = [];
      if (cur[i]) {
        rows.push({ swatch: `s-${region.key}`, text: `今シーズン ${fmt(curVals[i])}` });
      }
      if (prev[i]) {
        rows.push({
          swatch: "s-prev",
          text: `前シーズン ${fmt(prevVals[i])}（${md(prev[i].start)}〜）`,
        });
      }
      return rows.length ? { title: `${md(weekStart(start, i))}〜の週`, rows } : null;
    },
  });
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

// 幅が変わったときだけ描き直す
function drawOnResize(container, draw) {
  draw();
  let lastWidth = container.clientWidth;
  new ResizeObserver(() => {
    if (container.clientWidth !== lastWidth) {
      lastWidth = container.clientWidth;
      draw();
    }
  }).observe(container);
}

function setupCompare(data) {
  const section = document.getElementById("compare");
  const prev = data.previous;
  if (!prev) return;
  section.hidden = false;
  document.getElementById("compare-cur").textContent = `今シーズン ${data.season}`;
  document.getElementById("compare-prev").textContent = `前シーズン ${prev.season}`;
  document.getElementById("compare-note").hidden = prev.comparable;

  const chart = document.getElementById("compare-chart");
  const buttons = [...section.querySelectorAll("button[data-region]")];
  let region = REGIONS[0];
  const draw = () => renderCompareChart(chart, data, region);
  const select = (key) => {
    region = REGIONS.find((r) => r.key === key);
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.region === key));
    document.getElementById("compare-swatch").className = `swatch s-${key}`;
    draw();
  };
  for (const b of buttons) b.addEventListener("click", () => select(b.dataset.region));
  select(region.key);
  drawOnResize(chart, draw);
}

async function main() {
  const period = document.getElementById("period");
  try {
    const res = await fetch("data/flu.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const weeks = data.weeks;
    const latest = data.latest;
    const idx = weeks.length - 1;
    const prevWeek = idx > 0 ? weeks[idx - 1] : null;
    const lastSeason = data.previous?.weeks[idx] ?? null;

    period.textContent = `${weekLabel(latest)}（${md(latest.start)}〜${md(latest.end)}）・${data.season}シーズン`;
    for (const r of REGIONS) {
      renderTile(
        document.getElementById(`tile-${r.key}`),
        r.name,
        latest[r.key],
        prevWeek?.[r.key],
        lastSeason?.[r.key],
      );
    }

    const chart = document.getElementById("chart");
    drawOnResize(chart, () => renderSeasonChart(chart, weeks, data.thresholds));
    setupCompare(data);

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
