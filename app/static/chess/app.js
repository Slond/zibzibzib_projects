import {drawBoard, updateReviewBoard} from "./board.js";
import {dateTicks, evaluationChart, marks, moveGrade, notation, stepButton} from "./review.js";

const $ = id => document.getElementById(id);
const html = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const fmt = new Intl.NumberFormat("ru-RU");
const dates = new Intl.DateTimeFormat("ru-RU", {day: "numeric", month: "short", year: "numeric"});
const modes = {bullet: "Пуля", blitz: "Блиц", rapid: "Рапид", classical: "Классика", daily: "Заочная", ultraBullet: "Ультрапуля", other: "Другие"};
const results = {win: "Победа", draw: "Ничья", loss: "Поражение", unknown: "Нет результата"};
const grades = {good: "Хороший ход", best: "Лучший ход", brilliant: "!! Блестящий", blunder: "Грубая ошибка", mistake: "Ошибка", inaccuracy: "Неточность"};
const periods = [["day", "День"], ["week", "Неделя"], ["month", "Месяц"], ["quarter", "3 месяца"], ["half", "Полгода"], ["year", "Год"], ["all", "Всё время"]];
const navigation = [["overview", "Обзор"], ["openings", "Дебюты"], ["games", "Партии"], ["plan", "План обучения"]];
const titles = {
  overview: ["Твоя игра в цифрах", "Результаты, рейтинг и позиции, в которых ты теряешь преимущество."],
  openings: ["Дебюты", "Результаты репертуара за выбранный период."],
  games: ["Партии", "Архив и пошаговый разбор."],
  plan: ["План обучения", "Повторяющиеся ошибки и позиции из твоих партий."]
};
const state = {
  profiles: [], profileId: null, view: "overview", period: "month", speed: "all",
  color: "all", result: "all", brilliant: "false", opening: null, eco: null, chart: "rating",
  offset: 0, data: null, games: null, plan: null, game: null, step: 0,
  variation: null, variationStep: -1, reviewPly: null, exercise: null, lesson: null, generation: 0, poll: null,
  syncing: false,
};

async function api(path, payload) {
  const options = {headers: {Accept: "application/json"}};
  if (payload !== undefined) {
    options.method = "POST";
    options.headers["Content-Type"] = "application/json";
    const token = document.cookie.split("; ").find(item => item.startsWith("csrf_token="));
    if (token) options.headers["X-CSRF-Token"] = decodeURIComponent(token.slice("csrf_token=".length));
    options.body = JSON.stringify(payload);
  }
  const r = await fetch("/chess/api" + path, options);
  if (!r.ok) {
    const error = await r.json().catch(() => ({}));
    throw new Error(typeof error.detail === "string" ? error.detail : "Не удалось выполнить запрос.");
  }
  return r.json();
}

function alertMessage(text = "") {
  $("notice").textContent = text;
  $("notice").hidden = !text;
}

function button(label, action, value = "", css = "button outline") {
  return '<button type="button" class="' + css + '" data-action="' + action + '" data-value="' + html(value) + '">' + html(label) + "</button>";
}

function select(key, label, values, current) {
  return '<select class="control" data-filter="' + key + '" aria-label="' + label + '">' + values.map(([value, name]) =>
    '<option value="' + html(value) + '"' + (value === current ? " selected" : "") + ">" + html(name) + "</option>"
  ).join("") + "</select>";
}

function heading(title, desc = "") {
  return '<div class="panel-head"><div><h2>' + html(title) + "</h2>" + (desc ? '<p class="sub">' + html(desc) + "</p>" : "") + "</div></div>";
}
const empty = text => '<p class="empty">' + html(text) + "</p>";
const platform = id => id === "lichess" ? "Lichess" : "Chess.com";
const speedName = name => modes[name] ?? name;
const ratio = (value, total) => total ? Math.round(value / total * 100) + "%" : "—";
const sum = values => Object.values(values).reduce((total, value) => total + value, 0);
const percent = ({win = 0, draw = 0, loss = 0}) => ratio(win, win + draw + loss);

function renderHeader() {
  const [title, description] = titles[state.view];
  $("intro").innerHTML = "<h1>" + title + '</h1><p class="intro-sub">' + description + "</p>";
  $("nav").innerHTML = navigation.map(([key, name]) => '<button type="button" class="nav-button" data-action="nav" data-value="' +
    key + '"' + (key === state.view ? ' aria-current="page"' : "") + ">" + name + "</button>").join("");
  $("filters").innerHTML = state.profileId && !state.game && !state.exercise ?
    '<div class="periods" aria-label="Период">' + periods.map(([key, label]) =>
      '<button class="tab" type="button" aria-pressed="' + (state.period === key) + '" data-action="period" data-value="' + key + '">' + label + "</button>"
    ).join("") + "</div>" + select("speed", "Контроль времени", [["all", "Все контроли"], ...Object.entries(modes)], state.speed) : "";
}

function renderProfile() {
  const p = state.data?.profile ?? state.profiles.find(item => item.id === state.profileId);
  $("profile-name").textContent = p?.username ?? "Подключить профиль";
  $("profile-source").textContent = p ? platform(p.platform) : "Chess.com или Lichess";
  $("profiles").innerHTML = state.profiles.map(item => button(
    item.username + " · " + platform(item.platform), "switch", item.id, "lesson-button"
  )).join("");
  const banner = $("banner");
  banner.hidden = !p;
  const busy = p && (state.syncing || ["queued", "running"].includes(p.sync_state));
  $("sync-action").innerHTML = p ? '<button type="button" class="button" data-action="sync"' +
    (busy ? ' disabled' : '') + '>Загрузить новые партии</button>' : "";
  if (!p) return;
  const s = state.data?.summary;
  const messages = {
    queued: "Архив поставлен в очередь.",
    running: "Загружаем архив. Готовые партии уже появляются в статистике.",
    ready: "Архив обновлён.",
    error: "Импорт архивов прервался."
  };
  banner.innerHTML = '<div class="status-top"><span>' + html([p.sync_error ?? messages[p.sync_state],
    s?.pending ? "В анализе за период: " + s.pending + "." : "", s?.errors ? "Ошибок анализа: " + s.errors + "." : "",
    s?.skipped ? "Без анализа движком: " + s.skipped + "." : ""].filter(Boolean).join(" ")) + "</span></div>";
}

function card(label, value, help) {
  return '<div class="card"><div class="card-label">' + html(label) + '</div><strong class="card-value">' +
    html(value) + "</strong><small>" + html(help) + "</small></div>";
}

function graph(points, label, maxPoints = 150) {
  if (!points.length) return empty("За период нет данных для графика.");
  const sample = points.length <= maxPoints ? points : points.filter((_, i) =>
    i % Math.ceil(points.length / (maxPoints - 1)) === 0 || i === points.length - 1);
  const stamps = sample.map(row => Date.parse(row.time.length === 7 ? row.time + "-01T00:00:00Z" :
    row.time.length === 10 ? row.time + "T00:00:00Z" : row.time + ":00Z"));
  return plot(sample.map(row => row.value), label, stamps);
}

function plot(values, label, stamps) {
  if (!values.length) return "";
  const low = Math.min(...values), high = Math.max(...values);
  const min = low === high ? low - 1 : low;
  const max = low === high ? high + 1 : high;
  const x = i => 45 + 539 * (stamps?.at(-1) > stamps?.[0] ?
    (stamps[i] - stamps[0]) / (stamps.at(-1) - stamps[0]) : values.length > 1 ? i / (values.length - 1) : .5);
  const y = value => 10 + 129 * (1 - (value - min) / (max - min));
  const coords = values.map((value, index) => x(index).toFixed(1) + " " + y(value).toFixed(1));
  const path = "M" + coords.join(" L");
  const marks = [max, (max + min) / 2, min].map(value => '<line class="axis" x1="45" x2="584" y1="' + y(value) +
    '" y2="' + y(value) + '"/><text x="37" text-anchor="end" y="' + (y(value) + 4) + '">' + Math.round(value) + "</text>").join("");
  const timeGrid = dateTicks(stamps).map(({fraction, label}) => {
    const position = 45 + 539 * fraction;
    const align = fraction === 0 ? "start" : fraction === 1 ? "end" : "middle";
    return '<line class="axis" x1="' + position + '" x2="' + position + '" y1="10" y2="139"/>' +
      '<text x="' + position + '" y="158" text-anchor="' + align + '">' + html(label) + "</text>";
  }).join("");
  return '<svg class="chart" viewBox="0 0 595 166" role="img" aria-label="' + html(label) + '">' + marks + timeGrid +
    '<path class="series" d="' + path + '"/><circle cx="' + x(values.length - 1) + '" cy="' + y(values.at(-1)) + '" r="4" fill="#355640"/></svg>';
}

function overview() {
  const {summary: s, timeline: t, openings: o} = state.data;
  const points = state.chart === "rating" ? t.rating : t.activity;
  const label = state.chart === "rating" ? "Рейтинг" + (t.rating_speed ? " · " + speedName(t.rating_speed) : "") : "Количество партий";
  const controls = button("Рейтинг", "chart", "rating", "chip") + button("Активность", "chart", "activity", "chip");
  const breakdown = Object.entries(s.modes).sort((a, b) => sum(b[1]) - sum(a[1])).map(([key, row]) =>
    '<div class="result-row"><span>' + html(speedName(key)) + '</span><div class="bar" role="img" aria-label="' + html(`${row.win} побед, ${row.draw} ничьих, ${row.loss} поражений`) +
    '">' + ["win", "draw", "loss"].map(result => '<span class="' + result + '" style="width:' + 100 * row[result] / sum(row) + '%"></span>').join("") +
    '</div><span class="row-total">' + sum(row) + " · " + percent(row) + "</span></div>"
  ).join("");
  const categorized = Object.entries(s.grades ?? {}).filter(([, count]) => count > 0);
  const moveSummary = categorized.length ? '<section class="panel move-summary">' +
    heading("Качество ходов", "Твои ходы в разобранных партиях") + '<div class="quick-facts">' +
    categorized.map(([key, value]) => "<div><strong>" + fmt.format(value) + "</strong>" + html(grades[key]) + "</div>").join("") +
    "</div></section>" : "";
  const openingPreview = o.slice(0, 4).map(item => '<li><span><strong>' + html(item.name) + "</strong><small>" + html(item.eco) +
    "</small></span><span>" + item.total + "</span><span>" + percent(item.results) + "</span></li>").join("");
  return '<section class="cards" aria-label="Показатели">' +
    card("Партии", fmt.format(s.total), s.rated + " рейтинговых") +
    card("Процент побед", percent(s.results), `${s.results.win} побед · ${s.results.draw} ничьих · ${s.results.loss} поражений`) +
    card("Полных ходов за партию", s.total ? fmt.format(Math.round(s.plies / 2 / s.total)) : "—", fmt.format(s.plies) + " полуходов суммарно") +
    card("С анализом", fmt.format(s.reviewed), ratio(s.reviewed, s.total) + " партий периода") + '</section>' +
    '<div class="grid"><section class="panel">' + heading("Динамика", label) + '<div class="toolbar">' + controls + '</div>' +
    graph(points, label) + '</section><section class="panel">' + heading("Контроли времени", "Количество партий · процент побед") +
    (breakdown || empty("За период партий пока нет.")) + '<div class="legend"><span><i class="win"></i>Победы</span><span><i class="draw"></i>Ничьи</span><span><i class="loss"></i>Поражения</span></div></section></div>' +
    '<div class="grid"><section class="panel coach"><div><p class="kicker">Тренировка</p><h2>Разбери свои ошибки</h2><p>Открой позиции из разобранных партий за этот период.</p>' +
    button("Открыть план", "nav", "plan", "button light") + '</div></section><section class="panel">' + heading("Частые дебюты") +
    (openingPreview ? '<ul class="ranking">' + openingPreview + "</ul>" : empty("Дебюты появятся после импорта.")) + "</section></div>" +
    moveSummary + '<section class="panel">' + heading("По цвету") + '<div class="quick-facts">' + ["white", "black"].map(key => {
      const row = s.colors[key];
      return "<div><strong>" + (row ? percent(row) : "—") + "</strong>" + (key === "white" ? "Победы белыми" : "Победы чёрными") +
        " · " + (row ? sum(row) : 0) + " партий</div>";
    }).join("") + "<div><strong>" + Math.ceil(s.longest / 2) + "</strong>Ходов в самой длинной партии</div></div></section>";
}

const colorFilter = () => select("color", "Цвет", [["all", "Оба цвета"], ["white", "Белыми"], ["black", "Чёрными"]], state.color);

function openingView() {
  const rows = state.data.openings.map((item, i) => ({...item, i, slice: state.color === "all" ? item.results : item.colors[state.color]}))
    .filter(row => row.slice);
  return '<section class="panel">' + heading("Результаты по дебютам", "Победы считаются от партий с известным результатом.") +
    '<div class="toolbar">' + colorFilter() + "</div>" + (rows.length ?
      '<div class="table-scroll"><table><thead><tr><th>Дебют</th><th>Партий</th><th>В / Н / П</th><th>Победы</th><th></th></tr></thead><tbody>' +
      rows.map(item => "<tr><td><strong>" + html(item.name) + "</strong><br><small>" + html(item.eco) + "</small></td><td>" + sum(item.slice) +
        "</td><td>" + [item.slice.win, item.slice.draw, item.slice.loss].join(" / ") + "</td><td>" +
        percent(item.slice) + "</td><td>" + button("Партии", "opening", item.i, "button text") + "</td></tr>").join("") +
      "</tbody></table></div>" : empty("За этот период дебютов нет.")) + "</section>";
}

function gameList() {
  if (!state.games) return empty("Загружаем партии…");
  const {total, games} = state.games;
  return '<section class="panel">' + heading("Архив", fmt.format(total) + " партий") +
    '<div class="toolbar">' + colorFilter() + select("result", "Результат", [["all", "Все результаты"], ...Object.entries(results)], state.result) +
    select("brilliant", "Фильтр по блестящим ходам", [["false", "Все ходы"], ["true", "Партии с !!"]], state.brilliant) +
    '<a class="button text" href="/chess/api/profiles/' + state.profileId + '/pgn?period=' + state.period +
    '&amp;speed=' + state.speed + '">Скачать PGN за период</a>' +
    (state.opening !== null ? button(state.opening + " ×", "clear-opening") : "") + "</div>" + (games.length ?
      '<div class="table-scroll"><table><thead><tr><th>Дата</th><th>Соперник и дебют</th><th>Контроль</th><th>Ходы</th><th>Результат</th><th></th></tr></thead><tbody>' +
      games.map(g => "<tr><td>" + dates.format(new Date(g.played_at)) + "</td><td><strong>" + html(g.opponent) + "</strong><br><small>" +
        html(g.opening) + "</small>" + (g.brilliant ? ' <span class="pill" title="Блестящие ходы">!! ' + g.brilliant + "</span>" : "") + "</td><td>" + html(speedName(g.speed)) + "</td><td>" + Math.ceil(g.plies / 2) + "</td><td>" +
        html(results[g.result]) + "</td><td>" + button(g.analysis_state === "ready" ? "Разбор" : "Партия", "game", g.id, "button text") + "</td></tr>").join("") +
      "</tbody></table></div>" : empty("Нет партий с этими фильтрами.")) + '<div class="toolbar">' +
    (state.offset > 0 ? button("Предыдущая страница", "page", -25) : "") +
    (state.offset + games.length < total ? button("Следующая страница", "page", 25) : "") + "</div></section>";
}

function observation() {
  const ply = state.reviewPly ?? state.step;
  return state.game.analysis?.observations.find(move => move.ply === ply);
}

function selectedPosition() {
  if (!state.variation) return state.game.positions[state.step];
  return state.variation.line[state.variationStep] ?? state.game.positions[state.variation.root];
}

function reviewView() {
  const game = state.game;
  const obs = observation();
  const positions = game.positions;
  const comments = game.analysis?.observations ?? [];
  const labels = {queued: "В очереди на анализ", running: "Идёт анализ", error: "Анализ прервался", skipped: "Эта запись недоступна для анализа движком."};
  const before = state.variation ? state.variationStep < 0 : state.step === 0;
  const after = state.variation ? state.variationStep >= state.variation.line.length - 1 : state.step >= positions.length - 1;
  const chartPly = state.variation ?
    state.variation.chartPly + (state.variation.key === "played" ? state.variationStep + 1 : 0) : state.step;
  const played = obs ? positions.slice(obs.ply, obs.ply + 6) : [];
  function variationRow(key, label, moves) {
    if (!moves.length) return "";
    const selected = state.variation?.key === key;
    return '<div class="variation-row">' + button(label, "variation", key, "button text") + '<div class="variation-moves">' +
      moves.map((move, index) => '<button class="chip" type="button" data-action="variation-move" data-value="' + key + ":" + index +
        '" aria-pressed="' + (selected && state.variationStep === index) + '">' + html(move.san) + "</button>").join("") +
      "</div></div>";
  }
  return '<section class="panel review-panel"><div class="detail-heading">' + button("Назад", "back") + "<div><h2>Партия с " + html(game.opponent) +
    '</h2><p class="sub">' + html([game.opening, speedName(game.speed), results[game.result]].join(" · ")) + "</p></div></div>" +
    '<div class="layout-review"><div class="review-board-column"><div class="board-spot" id="board"></div>' +
    '<div class="review-links"><a class="button text" href="' + html(game.url) + '" target="_blank" rel="noopener noreferrer">На платформе</a>' +
    '<a class="button text" href="/chess/api/games/' + game.id + '/pgn">Скачать PGN</a>' +
    (positions.length ? button("Развернуть доску", "rotate", "", "button text") : "") +
    '</div></div><div class="review-sidebar">' +
    (obs ? '<div class="review-comment"><div><strong>' + html(obs.san) + '</strong> ' + moveGrade(obs.grade) + " " + html(marks[obs.grade]?.[1] ?? grades[obs.grade]) + '</div>' +
      (obs.grade === "brilliant" ? '<p>' + html(obs.text) + '</p>' : "") +
      (obs.evidence.length ? '<details><summary>Почему это важно</summary>' +
        [...new Set(obs.evidence.map(item => item.text))].map(text => "<p>" + html(text) + "</p>").join("") + "</details>" : "") +
      variationRow("played", "Ход партии", played) + variationRow("best", "Лучший вариант", obs.best) +
      (obs.evidence.some(item => item.kind === "allowed") ? variationRow("response", "Сильный ответ", obs.response) : "") + '</div>' :
      (!game.analysis ? '<div class="review-comment">' + html(labels[game.analysis_state] ?? "") +
        (game.analysis_state === "error" ? button("Повторить анализ", "retry", game.id, "button text") : "") + "</div>" : "")) +
    (positions.length ? notation(positions, comments, chartPly, html) : empty("Пошаговая доска недоступна для этой записи.")) +
    evaluationChart(game.analysis?.scores, comments, chartPly, html) +
    (positions.length ? '<div class="review-navigation">' +
      stepButton("|‹", "К началу", "first", before) + stepButton("‹", "Предыдущий ход (←)", "previous", before) +
      stepButton("›", "Следующий ход (→)", "next", after) + stepButton("›|", "К концу", "last", after) + '</div>' : "") +
    (state.variation ? '<div class="review-variation-label">' + html(state.variation.label) + ' · ' +
      (state.variationStep < 0 ? "начальная позиция" : html(selectedPosition().san)) +
      ' ' + button("Вернуться к партии", "variation-back", "", "button text") + '</div>' : "") +
    "</div></div></section>";
}

function planView() {
  const themes = state.plan?.themes ?? [];
  const active = themes.find(item => item.key === state.lesson) ?? themes[0];
  if (!active) return '<section class="panel">' + heading("Темы за выбранный период") +
    empty(state.data.summary.pending ? "Первые темы появятся по мере разбора ходов." : "В разобранных партиях пока нет подтверждённых примеров. Попробуй другой период.") + "</section>";
  const cards = themes.map(theme => '<button class="lesson-button" type="button" data-action="lesson" data-value="' +
    theme.key + '" aria-pressed="' + (theme.key === active.key) + '"><span><strong>' + html(theme.name) + "</strong><small>" +
    theme.games + " партий · " + theme.mistakes + " примеров</small></span></button>").join("");
  return '<div class="grid"><section class="panel">' + heading("Приоритеты", state.data.summary.reviewed + " разобранных партий в выборке") +
    '<div class="lesson-list">' + cards + '</div></section><section class="panel">' + heading(active.name) +
    "<p>" + html(active.rule) + '</p><p class="sub">' + active.missed + " пропущенных возможностей · " + active.allowed +
    " ответов соперника</p>" + active.examples.map(example => {
    const value = [example.game_id, example.ply, example.kind, active.key].join(":");
    const label = example.kind === "allowed" ? "Найти ответ соперника" : example.kind === "missed" ? "Найти сильный ход" : "Разбор цейтнота";
    return '<div class="move-note"><strong>' + label + '</strong><p>' +
      html(example.exercise ? (example.kind === "allowed" ? "Позиция после твоего хода." : "Позиция перед твоим ходом.") : example.text) +
      '</p><div class="moves">' + button("Разобрать позицию", "example", value, "chip") +
      (example.exercise ? button("Решить", "exercise", value, "chip") : "") + "</div></div>";
  }).join("") +
    "</section></div>";
}

function exerciseView() {
  const e = state.exercise;
  const title = e.fen.split(" ")[1] === "b" ? "Чёрные ходят" : "Белые ходят";
  const instruction = e.kind === "allowed" ? "Найди сильнейший ответ соперника." : "Найди сильнейший ход в этой позиции.";
  const promotion = e.promotion ? '<div class="toolbar" aria-label="Выбрать фигуру для превращения">' +
    [["q", "Ферзь"], ["r", "Ладья"], ["b", "Слон"], ["n", "Конь"]].map(([type, name]) =>
      button(name, "promote", type, "chip")).join("") + "</div>" : "";
  return '<section class="panel"><div class="detail-heading">' + button("Назад", "back") + "<h2>" + title + "</h2></div>" +
    '<div class="layout-review"><div class="board-spot" id="board"></div><div><p>' + instruction + '</p>' +
    '<div class="feedback" role="status" id="feedback">' + html(e.solved ? "Верно: " + e.line[0].san + "." : "Выбери фигуру и поле назначения.") +
    '</div>' + promotion + '<div class="toolbar">' + button("Подсказка", "hint") +
    button("Показать партию", "exercise-review", e.game_id, "button text") + "</div></div></div></section>";
}

function render() {
  renderHeader();
  renderProfile();
  const container = $("content");
  const oldBoard = $("board");
  const oldScroll = container.querySelector(".notation-scroll");
  const oldScrollTop = oldScroll?.scrollTop ?? 0;
  const keepBoard = state.game && oldBoard?.dataset.game === String(state.game.id) &&
    oldBoard.chessboard && oldBoard.dataset.orientation === state.orientation;
  if (!keepBoard) oldBoard?.chessboard?.destroy();
  if (!state.profileId) {
    container.innerHTML = '<section class="panel">' + heading("Подключи шахматный профиль") +
      '<p class="sub">Понадобится ссылка на открытый профиль Chess.com или Lichess.</p><div class="toolbar">' +
      button("Подключить профиль", "profile", "", "button") + "</div></section>";
  } else if (state.exercise) {
    container.innerHTML = exerciseView();
    const e = state.exercise;
    const orientation = e.fen.split(" ")[1] === "b" ? "black" : "white";
    const start = e.line[0].uci;
    drawBoard($("board"), e.solved ? e.line[0].fen : e.fen, {
      orientation,
      highlight: e.solved ? start : "",
      playable: !e.solved ? square => !e.animating && pieceColor(e.fen, square) === orientation : null,
      move: (from, to) => attempt(from + to)
    });
  } else if (state.game) {
    container.innerHTML = reviewView();
    const entry = selectedPosition();
    const host = $("board");
    const options = {orientation: state.orientation, highlight: entry?.uci, arrow: Boolean(state.variation),
      badge: state.variation ? "" : marks[state.game.analysis?.observations.find(move => move.ply === state.step)?.grade]?.[0]};
    if (entry && keepBoard) {
      host.replaceWith(oldBoard);
      updateReviewBoard(oldBoard, entry.fen, options);
    } else if (entry) {
      host.dataset.game = String(state.game.id);
      drawBoard(host, entry.fen, options);
    }
    const scroll = container.querySelector(".notation-scroll");
    if (scroll) {
      scroll.scrollTop = oldScrollTop;
      const active = scroll.querySelector('[aria-current="step"]');
      if (active) {
        const box = active.getBoundingClientRect(), area = scroll.getBoundingClientRect();
        if (box.top < area.top || box.bottom > area.bottom) {
          scroll.scrollTop += box.top - area.top - (scroll.clientHeight - box.height) / 2;
        }
      }
    }
  } else if (state.data) {
    container.innerHTML = {overview, openings: openingView, games: gameList, plan: planView}[state.view]();
  } else {
    container.innerHTML = empty("Загружаем статистику…");
  }
}

function pieceAt(fen, square) {
  const file = "abcdefgh".indexOf(square[0]);
  const board = fen.split(" ")[0].replaceAll("/", "").replace(/[1-8]/g, value => ".".repeat(Number(value)));
  return board[(8 - Number(square[1])) * 8 + file];
}

function pieceColor(fen, square) {
  const piece = pieceAt(fen, square);
  if (!piece || piece === ".") return null;
  return piece === piece.toLowerCase() ? "black" : "white";
}

async function refresh({poll = false} = {}) {
  clearTimeout(state.poll);
  const generation = ++state.generation;
  if (!state.profileId) return render();
  const prefix = "/profiles/" + state.profileId;
  const query = new URLSearchParams({period: state.period, speed: state.speed});
  const jobs = [api(prefix + "/overview?" + query)];
  if (!state.game && !state.exercise && state.view === "games") {
    const filtered = new URLSearchParams(query);
    for (const key of ["color", "result", "offset", "opening", "eco", "brilliant"]) {
      if (state[key] !== null) filtered.set(key, state[key]);
    }
    jobs.push(api(prefix + "/games?" + filtered));
  } else if (!state.game && !state.exercise && state.view === "plan") {
    jobs.push(api(prefix + "/training?" + query));
  } else if (state.game && ["queued", "running"].includes(state.game.analysis_state)) {
    jobs.push(api("/games/" + state.game.id));
  }
  try {
    const [data, detail] = await Promise.all(jobs);
    if (generation !== state.generation) return;
    state.data = data;
    if (detail && state.game) state.game = detail;
    else if (!state.exercise && state.view === "games") state.games = detail;
    else if (state.view === "plan" && !state.exercise) state.plan = detail;
    const replace = state.profiles.findIndex(profile => profile.id === data.profile.id);
    if (replace >= 0) state.profiles[replace] = data.profile;
    if (poll && (state.exercise || document.activeElement?.matches("select, input") || $("profile-dialog").open)) renderProfile();
    else render();
    if (["queued", "running"].includes(data.profile.sync_state) || data.summary.pending || ["queued", "running"].includes(state.game?.analysis_state)) {
      state.poll = setTimeout(() => refresh({poll: true}), 8000);
    }
  } catch (error) {
    if (generation === state.generation) {
      if (!poll) alertMessage(error.message);
      state.poll = setTimeout(() => refresh({poll: true}), 12000);
    }
  }
}

const filters = ["profileId", "view", "period", "speed", "color", "result", "brilliant", "opening", "eco", "offset", "lesson", "chart"];
history.scrollRestoration = "manual";

function snapshot(depth) {
  return {
    chess: true, depth, filters: Object.fromEntries(filters.map(key => [key, state[key]])),
    game: state.game?.id, step: state.step, reviewPly: state.reviewPly, orientation: state.orientation,
    example: state.exercise?.key, solved: Boolean(state.exercise?.solved), scroll: window.scrollY
  };
}

function saveHistory(push = false) {
  const depth = history.state?.chess ? history.state.depth : 0;
  const current = snapshot(depth);
  if (push) {
    const previous = history.state;
    if (previous?.chess) history.replaceState({...previous, scroll: window.scrollY}, "");
    current.depth = depth + 1;
    current.scroll = 0;
  }
  const section = state.game ? "game-" + state.game.id : state.exercise ? "exercise" : state.view;
  const hash = section === "overview" ? "" : "#" + section;
  history[push ? "pushState" : "replaceState"](current, "", location.pathname + location.search + hash);
}

async function arriveAt(view, push = true) {
  Object.assign(state, {view, game: null, exercise: null, variation: null, reviewPly: null,
    opening: null, eco: null, offset: 0});
  if (push) saveHistory(true);
  render();
  window.scrollTo(0, 0);
  await refresh();
}

async function syncProfile() {
  if (!state.profileId || state.syncing) return;
  const id = state.profileId;
  state.syncing = true;
  renderProfile();
  try {
    await api("/profiles/" + id + "/sync", {});
  } finally {
    state.syncing = false;
    if (id === state.profileId) await refresh();
  }
}

async function choose(id, {push = false, sync = true} = {}) {
  Object.assign(state, {profileId: id, data: null, plan: null, games: null, game: null, exercise: null,
    variation: null, reviewPly: null, offset: 0, opening: null, eco: null, color: "all", result: "all", brilliant: "false",
    lesson: null, view: "overview"});
  try { localStorage.setItem("chess-active-profile", String(id)); } catch {}
  $("profile-dialog").close();
  saveHistory(push);
  render();
  if (sync) await syncProfile();
  else await refresh();
}

async function openGame(id, {step = 0, reviewPly = null, orientation, push = true} = {}) {
  clearTimeout(state.poll);
  const generation = ++state.generation;
  const game = await api("/games/" + id);
  if (generation !== state.generation) return;
  Object.assign(state, {game, exercise: null, orientation: orientation ?? game.color, variation: null, reviewPly, view: "games",
    step: Math.max(0, Math.min(step, game.positions.length - 1))});
  if (push) saveHistory(true);
  render();
  if (push) window.scrollTo(0, 0);
  if (["queued", "running"].includes(game.analysis_state)) state.poll = setTimeout(() => refresh({poll: true}), 4000);
}

async function openExample(value, exercise, {push = true, solved = false} = {}) {
  const [id, ply, kind, theme] = value.split(":");
  if (!exercise) return openGame(Number(id), {step: Number(ply) - 1, reviewPly: Number(ply), push});
  clearTimeout(state.poll);
  const generation = ++state.generation;
  const game = await api("/games/" + id);
  if (generation !== state.generation) return;
  const detail = game.analysis?.observations.find(item => item.ply === Number(ply));
  const evidence = detail?.evidence.find(item => item.kind === kind && item.theme === theme && item.line.length);
  if (!evidence) throw new Error("Эта позиция больше недоступна.");
  state.exercise = {key: value, game_id: game.id, ply: Number(ply), kind, fen: evidence.fen, line: evidence.line, solved};
  state.game = null;
  state.view = "plan";
  if (push) saveHistory(true);
  render();
  if (push) window.scrollTo(0, 0);
}

async function restore(saved) {
  if (!saved?.chess || !state.profiles.some(profile => profile.id === saved.filters.profileId)) return;
  const changed = saved.filters.profileId !== state.profileId;
  clearTimeout(state.poll);
  ++state.generation;
  Object.assign(state, saved.filters, {game: null, exercise: null, variation: null, reviewPly: null});
  if (changed) Object.assign(state, {data: null, games: null, plan: null});
  if (saved.game) await openGame(saved.game, {...saved, push: false});
  else if (saved.example) await openExample(saved.example, true, {push: false, solved: saved.solved});
  else await refresh();
  window.scrollTo(0, saved.scroll ?? 0);
}

function selectStep(step) {
  if (!state.game?.positions.length) return;
  const next = Math.max(0, Math.min(step, state.game.positions.length - 1));
  if (next === state.step && !state.variation) return;
  state.step = next;
  if (state.reviewPly !== next && state.reviewPly !== next + 1) state.reviewPly = null;
  state.variation = null;
  saveHistory();
  render();
}

function navigateReview(direction) {
  if (!state.game?.positions.length) return;
  if (state.variation) {
    const last = state.variation.line.length - 1;
    if (direction === "first") state.variationStep = -1;
    if (direction === "last") state.variationStep = last;
    if (direction === "previous") state.variationStep = Math.max(-1, state.variationStep - 1);
    if (direction === "next") state.variationStep = Math.min(last, state.variationStep + 1);
    render();
    return;
  }
  if (direction === "first") selectStep(0);
  if (direction === "last") selectStep(state.game.positions.length - 1);
  if (direction === "previous") selectStep(state.step - 1);
  if (direction === "next") selectStep(state.step + 1);
}

function showVariation(key, index = -1) {
  const obs = observation();
  if (!obs) return;
  const root = key === "response" ? obs.ply : obs.ply - 1;
  const line = key === "played" ? state.game.positions.slice(obs.ply, obs.ply + 6) : obs[key];
  if (!line?.length) return;
  state.reviewPly = obs.ply;
  state.variation = {key, root, chartPly: root, line,
    label: {played: "Ход партии", best: "Лучший вариант", response: "Сильный ответ"}[key]};
  state.variationStep = index;
  render();
}

async function attempt(move) {
  const e = state.exercise;
  if (!e || e.solved || e.animating) return;
  const feedback = $("feedback");
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move) || move.slice(0, 2) === move.slice(2, 4)) {
    feedback.textContent = "Выбери фигуру и поле назначения на доске.";
    return;
  }
  const from = move.slice(0, 2);
  const to = move.slice(2, 4);
  const activeSide = e.fen.split(" ")[1] === "b" ? "black" : "white";
  if (pieceColor(e.fen, from) !== activeSide) {
    feedback.textContent = "Выбери фигуру стороны, которая сейчас ходит.";
    return;
  }
  const piece = pieceAt(e.fen, from);
  if (move.length === 4 && ((piece === "P" && to[1] === "8") || (piece === "p" && to[1] === "1"))) {
    e.promotion = move;
    render();
    $("feedback").textContent = "Выбери фигуру для превращения.";
    return;
  }
  const correct = move === e.line[0].uci;
  if (!correct) feedback.textContent = "Ход не подходит. Попробуй другой вариант.";
  e.animating = true;
  const host = $("board");
  await window.ChessPieces.animate(host, from, to, {returnToStart: !correct});
  e.animating = false;
  if (state.exercise === e && correct) {
    e.solved = true;
    saveHistory();
    render();
  }
}

const actions = {
  profile: () => $("profile-dialog").showModal(),
  close: () => $("profile-dialog").close(),
  switch: value => choose(Number(value), {push: true}),
  sync: syncProfile,
  nav: view => arriveAt(view),
  period: async period => { Object.assign(state, {period, offset: 0}); saveHistory(); await refresh(); },
  chart: value => { state.chart = value; saveHistory(); render(); },
  opening: async index => {
    const opening = state.data.openings[Number(index)];
    Object.assign(state, {view: "games", opening: opening.name, eco: opening.eco, offset: 0});
    saveHistory(true);
    await refresh();
  },
  "clear-opening": async () => { Object.assign(state, {opening: null, eco: null, offset: 0}); saveHistory(); await refresh(); },
  page: async value => { state.offset = Math.max(0, state.offset + Number(value)); saveHistory(); await refresh(); },
  game: id => openGame(Number(id)),
  step: value => selectStep(Number(value)),
  "review-nav": navigateReview,
  rotate: () => { state.orientation = state.orientation === "white" ? "black" : "white"; saveHistory(); render(); },
  retry: async id => { await api("/games/" + id + "/retry", {}); await openGame(Number(id), {step: state.step, push: false}); },
  back: () => {
    if (history.state?.depth > 0) return history.back();
    return arriveAt(state.exercise ? "plan" : "games", false).then(() => saveHistory());
  },
  lesson: value => { state.lesson = value; saveHistory(); render(); },
  example: value => openExample(value, false),
  exercise: value => openExample(value, true),
  "exercise-review": id => openGame(Number(id), {step: state.exercise.ply - 1, reviewPly: state.exercise.ply}),
  hint: () => {
    const square = state.exercise.line[0].uci.slice(0, 2);
    $("feedback").textContent = state.exercise.solved ? "Решение найдено." : "Начни с поля " + square + ".";
  },
  promote: type => {
    const move = state.exercise.promotion + type;
    state.exercise.promotion = null;
    render();
    return attempt(move);
  },
  variation: key => showVariation(key),
  "variation-move": value => {
    const [key, index] = value.split(":");
    showVariation(key, Number(index));
  },
  "variation-back": () => { state.variation = null; render(); },
};

document.addEventListener("click", async event => {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  if (trigger.matches("a") && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  if (trigger.matches("a")) event.preventDefault();
  alertMessage();
  const {action, value} = trigger.dataset;
  try {
    await actions[action]?.(value);
  } catch (error) {
    alertMessage(error.message);
  }
});

document.addEventListener("change", event => {
  const filter = event.target.dataset.filter;
  if (!filter) return;
  state[filter] = event.target.value;
  state.offset = 0;
  saveHistory();
  refresh();
});

$("profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  $("profile-error").hidden = true;
  const submit = event.currentTarget.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    const profile = await api("/profiles", {url: $("profile-url").value.trim()});
    if (!state.profiles.some(item => item.id === profile.id)) state.profiles.unshift(profile);
    $("profile-url").value = "";
    await choose(profile.id, {sync: false});
  } catch (error) {
    $("profile-error").textContent = error.message;
    $("profile-error").hidden = false;
  } finally {
    submit.disabled = false;
  }
});

window.addEventListener("popstate", event => {
  restore(event.state).catch(error => alertMessage(error.message));
});
window.addEventListener("pageshow", event => {
  if (event.persisted) syncProfile().catch(error => alertMessage(error.message));
});
document.addEventListener("keydown", event => {
  if (!state.game || $("profile-dialog").open || event.altKey || event.metaKey || event.ctrlKey ||
      event.target.closest?.("input, select, textarea, [contenteditable]")) return;
  const direction = {ArrowLeft: "previous", ArrowRight: "next"}[event.key];
  if (direction) {
    event.preventDefault();
    navigateReview(direction);
  }
});
document.addEventListener("pointerover", event => {
  const hit = event.target.closest("[data-eval-label]");
  if (!hit) return;
  const tip = hit.closest(".eval-chart").querySelector(".eval-tip");
  tip.textContent = hit.dataset.evalLabel;
  tip.style.left = hit.dataset.evalPosition + "%";
  tip.hidden = false;
});
document.addEventListener("pointerout", event => {
  const chart = event.target.closest(".eval-chart");
  if (chart && !chart.contains(event.relatedTarget)) chart.querySelector(".eval-tip").hidden = true;
});

try {
  state.profiles = await api("/profiles");
  let previous;
  try { previous = Number(localStorage.getItem("chess-active-profile")); } catch {}
  const saved = history.state;
  const profile = state.profiles.find(item => item.id === previous) ?? state.profiles[0];
  if (saved?.chess && state.profiles.some(item => item.id === saved.filters.profileId)) {
    await restore(saved);
    await syncProfile();
  } else if (profile) {
    await choose(profile.id);
  } else {
    render();
    $("profile-dialog").showModal();
  }
} catch (error) {
  alertMessage(error.message);
}
