import {drawBoard, updateReviewBoard} from "./board.js";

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
  color: "all", result: "all", opening: null, eco: null, chart: "rating",
  offset: 0, data: null, games: null, plan: null, game: null, step: 0,
  variation: null, variationStep: 0, exercise: null, lesson: null, generation: 0, poll: null,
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
    s?.skipped ? "Без анализа движком: " + s.skipped + "." : ""].filter(Boolean).join(" ")) + "</span>" +
    (["ready", "error"].includes(p.sync_state) ? button(p.sync_state === "error" ? "Повторить импорт" : "Обновить архив", "sync") : "") +
    "</div>";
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
  return plot(sample.map(row => row.value), label, {stamps, start: sample[0].time, end: sample.at(-1).time});
}

function plot(values, label, {stamps, start, end} = {}) {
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
  return '<svg class="chart" viewBox="0 0 595 166" role="img" aria-label="' + html(label) + '">' + marks +
    '<path class="series" d="' + path + '"/><circle cx="' + x(values.length - 1) + '" cy="' + y(values.at(-1)) +
    '" r="4" fill="#355640"/>' + (start ? '<text x="45" y="158">' + html(start) + '</text><text x="584" y="158" text-anchor="end">' +
      html(end) + "</text>" : "") + "</svg>";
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
    '<a class="button text" href="/chess/api/profiles/' + state.profileId + '/pgn?period=' + state.period +
    '&amp;speed=' + state.speed + '">Скачать PGN за период</a>' +
    (state.opening !== null ? button(state.opening + " ×", "clear-opening") : "") + "</div>" + (games.length ?
      '<div class="table-scroll"><table><thead><tr><th>Дата</th><th>Соперник и дебют</th><th>Контроль</th><th>Ходы</th><th>Результат</th><th></th></tr></thead><tbody>' +
      games.map(g => "<tr><td>" + dates.format(new Date(g.played_at)) + "</td><td><strong>" + html(g.opponent) + "</strong><br><small>" +
        html(g.opening) + "</small></td><td>" + html(speedName(g.speed)) + "</td><td>" + Math.ceil(g.plies / 2) + "</td><td>" +
        html(results[g.result]) + "</td><td>" + button(g.analysis_state === "ready" ? "Разбор" : "Партия", "game", g.id, "button text") + "</td></tr>").join("") +
      "</tbody></table></div>" : empty("Нет партий с этими фильтрами.")) + '<div class="toolbar">' +
    (state.offset > 0 ? button("Предыдущая страница", "page", -25) : "") +
    (state.offset + games.length < total ? button("Следующая страница", "page", 25) : "") + "</div></section>";
}

function observation() {
  const ply = state.step;
  return state.game.analysis?.observations.find(move => move.ply === ply);
}

function evalValue({cp, mate, winning}) {
  return cp === null ? (mate === 0 ? winning : Math.sign(mate)) * 1000 : Math.max(-1000, Math.min(1000, cp));
}

function reviewView() {
  const game = state.game;
  const current = game.positions[state.step];
  const obs = observation();
  const score = game.analysis?.scores[state.step];
  const evalText = score ? (score.mate === null ? (score.cp / 100).toFixed(2) : score.mate === 0 ? "Мат" : "Мат " + score.mate) : "";
  const labels = {queued: "В очереди на анализ", running: "Идёт анализ", error: "Анализ прервался", skipped: "Запись партии есть в архиве. Анализ этой записи движком недоступен."};
  const positions = game.positions;
  const currentPly = positions[state.step];
  const comments = game.analysis?.observations ?? [];
  return '<section class="panel"><div class="detail-heading">' + button("К списку", "back") + "<div><h2>Партия с " + html(game.opponent) +
    '</h2><p class="sub">' + html([game.opening, speedName(game.speed), results[game.result]].join(" · ")) + "</p></div></div>" +
    '<div class="layout-review"><div class="board-spot" id="board"></div><div>' +
    '<div class="toolbar"><a class="button text" href="' + html(game.url) + '" target="_blank" rel="noopener noreferrer">На платформе</a>' +
    '<a class="button text" href="/chess/api/games/' + game.id + '/pgn">Скачать PGN</a>' +
    button("Развернуть доску", "rotate") + "</div>" +
    (game.analysis ? '<p class="sub">' + html(game.analysis.engine) + (evalText ? " · Оценка за белых " + html(evalText) : "") + "</p>" :
      "<p class=\"sub\">" + html(labels[game.analysis_state] ?? "") + "</p>" +
      (game.analysis_state === "error" ? button("Повторить анализ", "retry", game.id) : "")) +
    (current ? '<div class="toolbar">' + button("Предыдущий ход", "step", Math.max(0, state.step - 1)) +
      button("Следующий ход", "step", Math.min(positions.length - 1, state.step + 1)) + "</div>" +
      '<div class="moves review-scroll">' + positions.map((position, index) => button(
        index ? position.san + (comments.find(item => item.ply === index)?.grade === "brilliant" ? " !!" : "") : "Начало", "step", index,
        "chip" + (state.step === index ? " active-chip" : "")
      )).join("") + '</div>' : empty("Пошаговая доска недоступна для этой записи.")) +
    (comments.length ? '<div class="moves">' + comments.filter(move => move.grade !== "best").map(move =>
      button(move.ply + ". " + move.san + " · " + grades[move.grade], "step", move.ply, "chip")).join("") + "</div>" : "") +
    (state.variation ? '<div class="move-note"><strong>' + html(state.variation.label) + '</strong><div class="moves">' +
      state.variation.line.map((move, index) => button(move.san, "variation-step", index, "chip")).join("") + "</div>" +
      button("Вернуться к партии", "variation-back", "", "button text") + "</div>" : "") +
    (obs ? '<div class="move-note"><strong>' + html(grades[obs.grade]) + "</strong><p>" + html(obs.text) + "</p>" +
      (obs.loss ? "<p>Потеря ожидаемого результата: " + obs.loss + " п. п.</p>" : "") +
      obs.evidence.map(item => "<p>" + html((item.kind === "allowed" ? "Ответ соперника. " : item.kind === "missed" ? "Лучший вариант. " : "") + item.text) + "</p>").join("") +
      '<div class="moves">' + (obs.best.length ? button("Лучший вариант", "variation", "best", "chip") : "") +
      (obs.response.length ? button("Ответ на сыгранный ход", "variation", "response", "chip") : "") + "</div></div>" : "") +
    (currentPly && currentPly.san ? '<p class="sub">Полуход ' + state.step + ' · ' + html(currentPly.san) + "</p>" : "") +
    "</div></div>" + (game.analysis ? '<div class="stats-chart">' + heading("Оценка по ходу партии") +
    plot(game.analysis.scores.map(evalValue),
      "Оценка Stockfish за белых в сантипешках") + "</div>" : "") + "</section>";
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
    " ответов соперника</p>" + active.examples.map((example, i) => '<div class="move-note"><p>' + html(example.text) + '</p><div class="moves">' +
    button("Разобрать позицию", "example", active.key + ":" + i, "chip") +
    (example.exercise ? button("Решить", "exercise", active.key + ":" + i, "chip") : "") + "</div></div>").join("") +
    "</section></div>";
}

function exerciseView() {
  const e = state.exercise;
  const title = e.fen.split(" ")[1] === "b" ? "Чёрные ходят" : "Белые ходят";
  return '<section class="panel"><div class="detail-heading">' + button("К плану", "back") + "<h2>" + title + "</h2></div>" +
    '<div class="layout-review"><div class="board-spot" id="board"></div><div><p>Найди первый ход из варианта Stockfish в позиции из твоей партии.</p>' +
    '<div class="feedback" role="status" id="feedback">' + html(e.solved ? "Верно. " + e.line[0].san + " — первый ход варианта." : "Выбери фигуру и поле назначения.") +
    '</div>' + (e.solved ? "" : '<form id="move-form" class="move-input"><input id="move-input" aria-label="Ход в координатах" class="dialog-input" placeholder="e2e4" maxlength="5"><button class="button outline">Проверить</button></form>') +
    '<div class="toolbar">' + button("Подсказка", "hint") + button("Открыть партию", "exercise-review", e.game_id, "button text") + "</div></div></div></section>";
}

function render() {
  renderHeader();
  renderProfile();
  const container = $("content");
  const oldBoard = $("board");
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
    const entry = state.variation?.line[state.variationStep] ?? state.game.positions[state.step];
    const host = $("board");
    const options = {orientation: state.orientation, highlight: entry?.uci, arrow: Boolean(state.variation)};
    if (entry && keepBoard) {
      host.replaceWith(oldBoard);
      updateReviewBoard(oldBoard, entry.fen, options);
    } else if (entry) {
      host.dataset.game = String(state.game.id);
      drawBoard(host, entry.fen, options);
    }
  } else if (state.data) {
    container.innerHTML = {overview, openings: openingView, games: gameList, plan: planView}[state.view]();
  } else {
    container.innerHTML = empty("Загружаем статистику…");
  }
}

function pieceColor(fen, square) {
  const file = "abcdefgh".indexOf(square[0]);
  const board = fen.split(" ")[0].replaceAll("/", "").replace(/[1-8]/g, value => ".".repeat(Number(value)));
  const piece = board[(8 - Number(square[1])) * 8 + file];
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
    for (const key of ["color", "result", "offset", "opening", "eco"]) {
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

function choose(id) {
  Object.assign(state, {profileId: id, data: null, plan: null, games: null, game: null, exercise: null,
    variation: null, offset: 0, opening: null, eco: null, color: "all", result: "all", lesson: null, view: "overview"});
  try { localStorage.setItem("chess-active-profile", String(id)); } catch {}
  $("profile-dialog").close();
  render();
  return refresh();
}

async function openGame(id, step = 0) {
  clearTimeout(state.poll);
  const generation = ++state.generation;
  const game = await api("/games/" + id);
  if (generation !== state.generation) return;
  Object.assign(state, {game, exercise: null, orientation: game.color, variation: null, view: "games", step});
  render();
  window.scrollTo(0, 0);
  if (["queued", "running"].includes(game.analysis_state)) state.poll = setTimeout(() => refresh({poll: true}), 4000);
}

async function openExample(value, exercise) {
  const [key, index] = value.split(":");
  const example = state.plan.themes.find(item => item.key === key).examples[Number(index)];
  if (!exercise) return openGame(example.game_id, example.step + (example.kind === "missed" ? 1 : 0));
  const generation = ++state.generation;
  const game = await api("/games/" + example.game_id);
  if (generation !== state.generation) return;
  const detail = game.analysis.observations.find(item => item.ply === example.step + 1);
  const evidence = detail?.evidence.find(item => item.step === example.step && item.kind === "missed" && item.theme === key);
  if (!evidence) throw new Error("Эта позиция больше недоступна.");
  state.exercise = {...example, fen: evidence.fen, line: evidence.line, solved: false};
  state.game = null;
  render();
  window.scrollTo(0, 0);
}

async function attempt(move) {
  const e = state.exercise;
  if (!e || e.solved || e.animating) return;
  const feedback = $("feedback");
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move) || move.slice(0, 2) === move.slice(2, 4)) {
    feedback.textContent = "Укажи начальную и конечную клетку, например e2e4.";
    return;
  }
  const uci = e.line[0].uci;
  const correct = move === uci;
  const promotionMissing = move.length === 4 && uci.length === 5 && move === uci.slice(0, 4);
  if (!correct) feedback.textContent = promotionMissing ?
    "Укажи фигуру превращения в поле хода, например e7e8q." : "Ход не подходит. Попробуй другой вариант.";
  const from = move.slice(0, 2);
  const to = move.slice(2, 4);
  const activeSide = e.fen.split(" ")[1] === "b" ? "black" : "white";
  if (pieceColor(e.fen, from) !== activeSide) {
    feedback.textContent = "Выбери фигуру стороны, которая сейчас ходит.";
    return;
  }
  e.animating = true;
  const host = $("board");
  await window.ChessPieces.animate(host, from, to, {returnToStart: !correct});
  e.animating = false;
  if (state.exercise === e && correct) {
    e.solved = true;
    render();
  }
}

const actions = {
  profile: () => $("profile-dialog").showModal(),
  close: () => $("profile-dialog").close(),
  switch: value => choose(Number(value)),
  sync: async () => { await api("/profiles/" + state.profileId + "/sync", {}); await refresh(); },
  nav: async view => {
    Object.assign(state, {view, game: null, exercise: null, variation: null, opening: null, eco: null, offset: 0});
    render();
    await refresh();
    window.scrollTo(0, 0);
  },
  period: async period => { Object.assign(state, {period, offset: 0}); await refresh(); },
  chart: value => { state.chart = value; render(); },
  opening: async index => {
    const opening = state.data.openings[Number(index)];
    Object.assign(state, {view: "games", opening: opening.name, eco: opening.eco, offset: 0});
    await refresh();
  },
  "clear-opening": async () => { Object.assign(state, {opening: null, eco: null, offset: 0}); await refresh(); },
  page: async value => { state.offset = Math.max(0, state.offset + Number(value)); await refresh(); },
  game: id => openGame(Number(id)),
  step: value => { state.step = Number(value); state.variation = null; render(); },
  rotate: () => { state.orientation = state.orientation === "white" ? "black" : "white"; render(); },
  retry: async id => { await api("/games/" + id + "/retry", {}); await openGame(Number(id), state.step); },
  back: async () => {
    Object.assign(state, {game: null, exercise: null, variation: null});
    await refresh();
  },
  lesson: value => { state.lesson = value; render(); },
  example: value => openExample(value, false),
  exercise: value => openExample(value, true),
  "exercise-review": id => openGame(Number(id), state.exercise.step + 1),
  hint: () => { $("feedback").textContent = "Посмотри на фигуру на " + state.exercise.line[0].uci.slice(0, 2) + "."; },
  variation: key => {
    const obs = observation();
    state.variation = {label: key === "best" ? "Лучший вариант" : "Ответ соперника", line: obs[key]};
    state.variationStep = 0;
    render();
  },
  "variation-step": value => { state.variationStep = Number(value); render(); },
  "variation-back": () => { state.variation = null; render(); },
};

document.addEventListener("click", async event => {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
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
    await choose(profile.id);
  } catch (error) {
    $("profile-error").textContent = error.message;
    $("profile-error").hidden = false;
  } finally {
    submit.disabled = false;
  }
});

document.addEventListener("submit", event => {
  if (event.target.id !== "move-form") return;
  event.preventDefault();
  attempt($("move-input").value.trim().toLowerCase());
});

try {
  state.profiles = await api("/profiles");
  let previous;
  try { previous = Number(localStorage.getItem("chess-active-profile")); } catch {}
  const profile = state.profiles.find(item => item.id === previous) ?? state.profiles[0];
  if (profile) await choose(profile.id);
  else {
    render();
    $("profile-dialog").showModal();
  }
} catch (error) {
  alertMessage(error.message);
}
