export const marks = {
  brilliant: ["!!", "Блестящий ход"],
  best: ["★", "Лучший ход"],
  inaccuracy: ["?!", "Неточность"],
  mistake: ["?", "Ошибка"],
  blunder: ["??", "Грубая ошибка"]
};

export function moveGrade(grade) {
  const mark = marks[grade];
  return mark ? '<span class="grade grade-' + grade + '" title="' + mark[1] +
    '" aria-label="' + mark[1] + '">' + mark[0] + '</span>' : "";
}

export function notation(positions, comments, selected, html, {lines = [], active, choices} = {}) {
  const grades = new Map(comments.map(move => [move.ply, move.grade]));
  const moveButton = (move, ply) => '<button type="button" data-action="step" data-value="' + ply +
    '" class="notation-move" aria-current="' + (selected === ply ? "step" : "false") + '">' +
    html(move.san) + moveGrade(grades.get(ply)) + "</button>";
  const rows = [];
  positions.slice(1).forEach((move, i) => {
    const previous = rows[rows.length - 1];
    const number = move.number ?? Math.floor(i / 2) + 1;
    const side = (move.turn ?? (i % 2 === 0)) ? "white" : "black";
    if (!previous || previous.number !== number) rows.push({number});
    rows.at(-1)[side] = moveButton(move, i + 1);
  });
  const inserts = new Map();
  for (const line of lines) {
    const entries = inserts.get(line.root) ?? [];
    entries.push('<div class="notation-variation"><span>' + html(line.label) + '</span>' +
      line.line.map((move, index) => '<button type="button" class="chip" data-action="line-move" data-value="' +
        line.ply + ':' + line.key + ':' + index + '" aria-current="' +
        (active?.key === line.key && active?.ply === line.ply && active.index === index ? "step" : "false") +
        '">' + html(move.san) + "</button>").join("") + "</div>");
    inserts.set(line.root, entries);
  }
  function after(ply) {
    const branches = (inserts.get(ply) ?? []).join("");
    if (choices?.root !== ply) return branches;
    return branches + '<div class="notation-choices" aria-label="Выбрать продолжение">' +
      choices.options.map((option, index) => '<button type="button" class="chip" data-action="choose-line" data-value="' +
        index + '" aria-pressed="' + (choices.index === index) + '">' + html(option.label) + ' · ' +
        html(option.san) + '</button>').join("") + '</div>';
  }
  const body = [];
  let ply = 0;
  body.push(after(0));
  for (const row of rows) {
    const whitePly = row.white ? ++ply : null;
    const blackPly = row.black ? ++ply : null;
    const whiteBranches = whitePly === null ? "" : after(whitePly);
    const rowStart = '<div class="notation-row"><span>' + row.number + '.</span>';
    const blank = '<span class="notation-blank">…</span>';
    if (whiteBranches) {
      body.push(rowStart + row.white + blank + '</div>', whiteBranches);
      if (row.black) body.push(rowStart + blank + row.black + '</div>');
    } else {
      body.push(rowStart + (row.white ?? blank) + (row.black ?? blank) + '</div>');
    }
    if (blackPly !== null) body.push(after(blackPly));
  }
  return '<div class="notation"><div class="notation-head"><span>Ход</span><span>Белые</span><span>Чёрные</span></div>' +
    '<div class="notation-scroll" aria-label="Ходы партии">' + body.join("") + "</div></div>";
}

function scoreValue({cp, mate, winning}) {
  if (mate !== null && mate !== undefined) return (mate === 0 ? winning : Math.sign(mate)) * 1000;
  return Math.max(-1000, Math.min(1000, cp ?? 0));
}

function scoreLabel(score) {
  if (!score) return "";
  if (score.mate !== null && score.mate !== undefined) {
    if (score.mate === 0) return "Мат";
    return (score.mate > 0 ? "+" : "−") + "М" + Math.abs(score.mate);
  }
  const value = (score.cp ?? 0) / 100;
  return (value > 0 ? "+" : "") + value.toFixed(2);
}

export function evaluationBar(score, orientation, html, pending = false) {
  const value = score ? scoreValue(score) : 0;
  const white = score?.mate !== null && score?.mate !== undefined && value !== 0 ?
    (value > 0 ? 100 : 0) : 50 + 50 * Math.tanh(value / 440);
  const whiteOnTop = orientation === "black";
  const darkAhead = value < 0;
  const labelAtTop = whiteOnTop !== darkAhead;
  const label = score ? scoreLabel(score) : pending ? "…" : "—";
  return '<div class="position-eval-track' + (whiteOnTop ? ' white-top' : '') + '" title="' +
    html(score ? "Оценка за белых: " + label : pending ? "Stockfish считает вариант" : "Оценка недоступна") + '">' +
    '<div class="position-eval-white" style="height:' + white + '%"></div><span class="position-eval-label' +
    (labelAtTop ? ' label-top' : '') + (darkAhead ? ' label-dark' : '') + '">' + html(label) + '</span></div>';
}

export function evaluationChart(scores, comments, cursor, html) {
  if (!scores?.length) return "";
  const width = 480, height = 88, inset = 11;
  const values = scores.map(scoreValue);
  const limit = Math.max(200, ...values.map(Math.abs));
  const center = height / 2;
  const distance = (width - inset * 2) / Math.max(1, scores.length - 1);
  const x = index => inset + index * distance;
  const y = index => center - values[index] / limit * (center - 7);
  const path = values.map((_, i) => (i ? "L" : "M") + x(i) + " " + y(i)).join(" ");
  const dots = comments.filter(move => marks[move.grade] && move.ply < scores.length && move.grade !== "best")
    .map(move => '<circle class="eval-dot eval-' + move.grade + '" cx="' + x(move.ply) + '" cy="' + y(move.ply) + '" r="3.3"/>').join("");
  const current = Math.min(scores.length - 1, Math.max(0, cursor));
  const hitAreas = scores.map((score, i) => {
    const start = i === 0 ? 0 : x(i) - distance / 2;
    const end = i === scores.length - 1 ? width : x(i) + distance / 2;
    return '<rect x="' + start + '" width="' + (end - start) + '" height="' + height + '" fill="transparent" data-eval-label="' +
      html(scoreLabel(score)) + '" data-eval-position="' + x(i) / width * 100 + '" data-action="step" data-value="' + i + '"/>';
  }).join("");
  return '<div class="eval-chart" aria-label="График оценки"><svg viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="Оценка Stockfish по ходам">' +
    '<line x1="0" x2="' + width + '" y1="' + center + '" y2="' + center + '" class="eval-zero"/>' +
    '<path d="' + path + ' L' + x(scores.length - 1) + " " + center + " H" + inset + ' Z" class="eval-area"/>' +
    '<path d="' + path + '" class="eval-series"/>' + dots +
    '<line x1="' + x(current) + '" x2="' + x(current) + '" y1="0" y2="' + height + '" class="eval-cursor"/>' +
    '<circle cx="' + x(current) + '" cy="' + y(current) + '" r="3.5" class="eval-cursor-dot"/>' +
    hitAreas + '</svg><span class="eval-tip" hidden></span></div>';
}

export function dateTicks(stamps) {
  const from = stamps[0], to = stamps.at(-1);
  const span = to - from;
  if (!Number.isFinite(span)) return [];
  const day = 86400000;
  const unit = span < day ? 3600000 : span < day * 120 ? day : day * 30;
  const count = span > 0 ? Math.max(2, Math.min(6, Math.floor(span / unit) + 1)) : 1;
  const format = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    ...(span < day ? {hour: "2-digit", minute: "2-digit"} :
      span < day * 120 ? {day: "numeric", month: "short"} : {month: "short", year: "2-digit"}),
  });
  return Array.from({length: count}, (_, i) => {
    const fraction = count === 1 ? .5 : i / (count - 1);
    return {fraction, label: format.format(new Date(from + span * fraction))};
  });
}

export function stepButton(symbol, label, value, disabled) {
  return '<button type="button" class="review-arrow" aria-label="' + label + '" title="' + label +
    '" data-action="review-nav" data-value="' + value + '"' + (disabled ? " disabled" : "") + '>' + symbol + "</button>";
}
