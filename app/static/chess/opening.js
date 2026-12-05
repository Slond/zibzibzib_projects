import {evaluationBar, stepButton} from "./review.js?v=3";

export function formatScore(score) {
  if (!score) return "—";
  if (score.mate !== null && score.mate !== undefined) {
    if (!score.mate) return "мат";
    return (score.mate > 0 ? "+" : "−") + "M" + Math.abs(score.mate);
  }
  const value = score.cp / 100;
  return (value > 0 ? "+" : "") + value.toFixed(2);
}

export function matchingOpeningMoves(study) {
  const prefix = study.path.slice(0, study.cursor);
  const choices = new Map(study.position.book.map(move => [move.uci, move]));
  study.data.lines.forEach((line, index) => {
    const next = line.moves[study.cursor];
    if (!next || !prefix.every((move, i) => line.moves[i] === move)) return;
    const existing = choices.get(next);
    if (existing?.index === undefined) {
      choices.set(next, {uci: next, san: existing?.san ?? "", name: line.name, index});
    }
  });
  return [...choices.values()];
}

export function theoryView(study, {html, button}) {
  const {data, position, cursor, path, current, trap, engine, comparison, orientation, loading} = study;
  const selected = data.lines[current];
  const score = engine?.score;
  const positionText = !position ? "Загружаем позицию…" : loading ? "Загружаем ход…" :
    (position.positions.at(-1).fen.split(" ")[1] === "w" ? "Ход белых" : "Ход чёрных");
  const entries = position?.positions ?? [];
  const scoreBar = position ? evaluationBar(score, orientation, html, ["queued", "running"].includes(position.status)) : "";
  const history = entries.slice(1).map((entry, i) => {
    const number = entry.turn || i === 0 ? entry.number + (entry.turn ? "." : "…") : "";
    return '<button type="button" class="chip" data-action="theory-step" data-value="' + (i + 1) +
      '" aria-current="' + (cursor === i + 1 ? "step" : "false") + '">' + number + html(entry.san) + "</button>";
  }).join("");
  const moveButtons = '<div class="review-navigation">' +
    stepButton("|‹", "Перейти в начало", "first", !cursor || loading) +
    stepButton("‹", "Предыдущий ход (←)", "previous", !cursor || loading) +
    stepButton("›", "Следующий ход (→)", "next", cursor >= path.length || loading) +
    stepButton("›|", "Показать конец линии", "last", cursor >= path.length || loading) + "</div>";
  const lineCount = data.lines.length;
  const selectLine = lineCount ? '<label class="theory-select">Вариация<select class="control" data-theory-line>' +
    '<option value=""' + (current == null ? " selected" : "") + '>Выбери линию</option>' +
    data.lines.map((line, index) => '<option value="' + index + '"' + (current === index ? " selected" : "") + '>' +
      html([line.eco, line.name, line.source === "archive" ? "Из твоих партий" : ""].filter(Boolean).join(" · ")) +
      "</option>").join("") + "</select></label>" : "";
  const summary = selected ? '<div class="theory-annotation"><strong>' + html(selected.name) + '</strong><p class="theory-san">' +
    html(selected.san) + '</p>' + (selected.note ? '<p>' + html(selected.note) + '</p>' : "") + '</div>' : "";
  const notes = position?.notes?.length ? '<ul class="theory-notes">' + position.notes.map(note => "<li>" + html(note) + "</li>").join("") + '</ul>' : "";
  const variations = position ? matchingOpeningMoves(study).slice(0, 12) : [];
  const catalog = variations.length ? '<section class="theory-subsection"><h3>Дебютные продолжения</h3><div class="theory-choices">' +
    variations.map(move => button((move.san ? move.san + " · " : "") + move.name, "theory-book", move.uci, "chip")).join("") +
    '</div></section>' : "";
  let engineState = "";
  if (position?.status === "queued" || position?.status === "running") engineState = "Stockfish считает позицию…";
  if (position?.status === "error" || position?.status === "busy") engineState = position.status === "busy" ?
    "Движок занят. Открой позицию ещё раз через несколько секунд." : "Движку не удалось разобрать эту позицию.";
  if (engine?.preview) engineState = position?.status === "error" ? "Показан быстрый расчёт. Уточнить оценку не удалось." :
    "Показан быстрый расчёт. Stockfish уточняет оценку и ищет ошибки…";
  const analysis = '<section class="theory-subsection"><h3>Варианты Stockfish</h3>' +
    (engineState ? '<p class="sub" role="status">' + engineState + '</p>' : "") +
    (engine?.candidates?.length ? '<ul class="theory-variations">' + engine.candidates.map((candidate, index) =>
      '<li>' + button(candidate.line.map(move => move.san).join(" "), "theory-engine", index, "theory-line") +
      '<span class="theory-score">' + html(formatScore(candidate.score)) + '</span></li>').join("") + "</ul>" : "") + '</section>';
  const promotion = study.promotion ? '<div class="toolbar" aria-label="Выбор фигуры">' +
    Object.entries({q:"Ферзь", r:"Ладья", b:"Слон", n:"Конь"}).map(([key, name]) => button(name, "theory-promote", key, "chip")).join("") + "</div>" : "";
  const verified = trap ? '<section class="theory-subsection theory-trap"><h3>' + html(trap.title) + '</h3>' +
    '<p><strong>' + html(trap.label) + '</strong> ' + html(trap.detail) + '</p>' +
    (trap.prevention ? '<p>' + html(trap.prevention) + '</p>' : "") +
    (comparison ? '<p class="theory-compare">Оценка за белых при лучшей игре <strong>' + html(formatScore(comparison.best)) +
      '</strong> · После ошибки <strong>' + html(formatScore(comparison.score)) + '</strong></p>' +
      (comparison.loss != null ? '<p class="sub">Падение ожидаемого результата на ' + html(comparison.loss) + ' п. п.</p>' : "") : "") +
    (study.comparing ? '<p class="sub" role="status">Сравниваем с лучшим ходом…</p>' : "") +
    (study.compareError ? '<p class="sub">' + html(study.compareError) + '</p>' : "") +
    '<div class="theory-choices">' + button("До ошибки", "theory-trap-line", "root", "chip") +
    button("Ошибка и ответ", "theory-trap-line", "reply", "chip") +
    ((trap.good?.length || comparison?.alternative?.length) ? button(trap.good_label ? "Избежать ловушки · " + trap.good_label :
      "Лучший вариант", "theory-trap-line", "good", "chip") : "") + '</div></section>' : "";
  const studied = data.mistakes.map((item, index) => ({...item, key: String(index)}));
  const found = (engine?.mistakes ?? []).map((item, index) => ({...item, key: "engine:" + index, source: "engine", title: "В этой позиции"}));
  const errors = [...studied, ...found].map(item =>
    '<article class="theory-example"><p><small>' + html(item.source === "archive" ? "Из твоих партий · " +
      item.count + (item.count === 1 ? " случай" : " совп.") : item.source === "engine" ? "Найдено Stockfish в текущей позиции" : "Известная ловушка") +
    '</small></p><h3>' + html(item.label + " · " + item.title) + '</h3><p>' + html(item.detail) + '</p>' +
    (item.loss != null ? '<p class="sub">Падение ожидаемого результата на ' + html(item.loss) + ' п. п.</p>' : "") +
    '<div class="theory-choices">' + button("Показать на доске", "theory-trap", item.key, "chip") +
    (item.game_id ? '<a class="button text" href="/chess?game=' + item.game_id + '" data-action="game" data-value="' +
      item.game_id + '">Из партии</a>' : "") + '</div></article>').join("");
  return '<section class="panel theory-panel"><div class="detail-heading">' + button("К дебютам", "back") +
    '<div><h2>' + html(data.name) + '</h2><p class="sub">Разбор дебюта</p></div>' +
    button("Ошибки и ловушки", "theory-errors", "", "button text") + '</div>' +
    '<div class="layout-review"><div class="theory-board-column"><div class="board-with-eval"><div class="position-eval" id="theory-eval">' +
    scoreBar + '</div><div class="board-spot" id="board"></div></div><div class="theory-board-status"><span role="status">' + positionText + '</span>' +
    button("Развернуть доску", "theory-rotate", "", "button text") + '</div>' + promotion + '<div class="theory-history">' + history +
    '</div>' + moveButtons + '</div><div class="theory-sidebar">' + selectLine + summary + verified + notes + catalog + analysis +
    '</div></div></section><section class="panel theory-mistakes" id="theory-mistakes"><h2>Типичные ошибки и ловушки</h2>' +
    (errors ? '<div class="theory-examples">' + errors + '</div>' :
      '<p class="sub">Для этой ветки пока нет готовых примеров. Выбери продолжение, чтобы проверить опасные ходы в новой позиции.</p>') +
    '</section>';
}
