import {drawBoard, updateReviewBoard} from "./board.js?v=10";
import {endgameCourse} from "./endgame-course.js?v=10";
import {dateTicks, evaluationBar, evaluationChart, marks, moveGrade, notation, stepButton} from "./review.js?v=3";
import {archiveBounds, nextOpeningSort, openingGroups, orderedOpenings} from "./tables.js?v=3";
import {matchingOpeningMoves, theoryView} from "./opening.js?v=9";
import {catalogResults, openingCatalogView} from "./opening-catalog.js?v=5";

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
const navigation = [["overview", "Обзор"], ["openings", "Дебюты"], ["games", "Партии"], ["plan", "Обучение"]];
const titles = {
  overview: ["Твоя игра в цифрах", "Результаты, рейтинг и позиции, в которых ты теряешь преимущество."],
  openings: ["Дебюты", "Результаты репертуара за выбранный период."],
  games: ["Партии", "Архив и пошаговый разбор."],
  plan: ["Обучение", "Курс эндшпилей и практика на позициях из твоих партий."]
};
const state = {
  profiles: [], profileId: null, view: "overview", period: "month", speed: "all",
  color: "all", result: "all", brilliant: "false", opening: null, eco: null, chart: "rating",
  offset: 0, data: null, games: null, plan: null, game: null, step: 0,
  variation: null, variationStep: -1, reviewPly: null, exercise: null, lesson: null, generation: 0, poll: null,
  ratingSpeed: "", openingSort: {key: "total", direction: -1}, expandedOpenings: [],
  openingMode: "mine", catalogQuery: "", catalogOrder: "name", catalogPage: 0,
  openingFamily: null, dateFrom: "", dateTo: "", min_moves: "", max_moves: "", gameOrder: "date-desc",
  planMode: "course", dateFilter: false, lines: [], branchChoice: null, theory: null, syncing: false,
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
const inOpeningCatalog = () => state.view === "openings" && state.openingMode === "catalog" && !state.theory;
const inCourse = () => state.view === "plan" && state.planMode === "course" && !state.exercise && !state.game;
const course = endgameCourse({api, html, isActive: inCourse, refreshView: renderEndgames});

function renderEndgames() {
  const slot = $("endgame-content");
  if (slot) course.render(slot);
}

function trainingTabs() {
  return '<div class="segmented openings-tabs endgame-tabs" aria-label="Разделы обучения">' +
    [["course", "Курс эндшпилей"], ["games", "Из моих партий"]].map(([value, label]) =>
      '<button class="tab" type="button" data-action="plan-mode" data-value="' + value +
      '" aria-pressed="' + (state.planMode === value) + '">' + label + '</button>').join("") + '</div>';
}

const pendingAnalysis = status => status === "queued" || status === "running";
let openingCatalog, openingCatalogRequest, openingCatalogError;

function renderHeader() {
  const [title, description] = titles[state.view];
  $("intro").innerHTML = "<h1>" + title + '</h1>' + (inOpeningCatalog() ? "" : '<p class="intro-sub">' + description + "</p>");
  $("nav").innerHTML = navigation.map(([key, name]) => '<button type="button" class="nav-button" data-action="nav" data-value="' +
    key + '"' + (key === state.view ? ' aria-current="page"' : "") + ">" + name + "</button>").join("") +
    '<a class="nav-button" href="/chess/puzzles">Задачи</a>' +
    '<a class="nav-button" href="/chess/drills">Практика</a>';
  $("filters").innerHTML = state.profileId && !state.game && !state.exercise && !state.theory && !inOpeningCatalog() && !inCourse() ?
    '<div class="periods" aria-label="Период">' + periods.map(([key, label]) =>
      '<button class="tab" type="button" aria-pressed="' + (state.period === key && !(state.view === "games" && (state.dateFrom || state.dateTo))) + '" data-action="period" data-value="' + key + '">' + label + "</button>"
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
  banner.hidden = !p || inCourse();
  const busy = p && (state.syncing || ["queued", "running"].includes(p.sync_state));
  $("sync-action").innerHTML = p && !inCourse() ? '<button type="button" class="button" data-action="sync"' +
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

function graph(points, label, activity) {
  if (!points.length) return empty("За период нет данных для графика.");
  const values = points.map(row => row.value);
  const stamps = points.map(row => Date.parse(row.time.length === 7 ? row.time + "-01T00:00:00Z" :
    row.time.length === 10 ? row.time + "T00:00:00Z" : row.time + ":00Z"));
  const low = Math.min(...values), high = Math.max(...values);
  const min = activity ? 0 : low === high ? low - 1 : low;
  const max = activity ? Math.max(50, Math.ceil(high / 50) * 50) : low === high ? high + 1 : high;
  const step = Math.max(1, Math.ceil(max / 500)) * 50;
  const ticks = activity ? Array.from({length: Math.floor(max / step) + 1}, (_, i) => i * step) :
    [max, (max + min) / 2, min];
  if (activity && ticks.at(-1) !== max) ticks.push(max);
  const x = i => 45 + 539 * (stamps?.at(-1) > stamps?.[0] ?
    (stamps[i] - stamps[0]) / (stamps.at(-1) - stamps[0]) : values.length > 1 ? i / (values.length - 1) : .5);
  const y = value => 10 + 129 * (1 - (value - min) / (max - min));
  const coords = values.map((value, index) => x(index).toFixed(1) + " " + y(value).toFixed(1));
  const path = "M" + coords.join(" L");
  const grid = ticks.map(value => '<line class="axis" x1="45" x2="584" y1="' + y(value) +
    '" y2="' + y(value) + '"/><text x="37" text-anchor="end" y="' + (y(value) + 4) + '">' + Math.round(value) + "</text>").join("");
  const timeGrid = dateTicks(stamps).map(({fraction, label}) => {
    const position = 45 + 539 * fraction;
    const align = fraction === 0 ? "start" : fraction === 1 ? "end" : "middle";
    return '<line class="axis" x1="' + position + '" x2="' + position + '" y1="10" y2="139"/>' +
      '<text x="' + position + '" y="158" text-anchor="' + align + '">' + html(label) + "</text>";
  }).join("");
  const hitAreas = points.map(({time, value}, i) => {
    const start = i === 0 ? 45 : (x(i - 1) + x(i)) / 2;
    const end = i === points.length - 1 ? 584 : (x(i) + x(i + 1)) / 2;
    const options = time.length === 7 ? {month: "long", year: "numeric"} :
      {day: "numeric", month: "short", year: "numeric", ...(time.length > 10 ? {hour: "2-digit", minute: "2-digit"} : {})};
    const stamp = new Intl.DateTimeFormat("ru-RU", {timeZone: "UTC", ...options}).format(stamps[i]);
    const tip = stamp + " · " + (activity ? "Партий" : "Рейтинг") + " " + fmt.format(value);
    return '<rect x="' + start + '" y="6" width="' + (end - start) + '" height="139" fill="transparent" data-eval-label="' +
      html(tip) + '" data-eval-position="' + x(i) / 595 * 100 + '"/>';
  }).join("");
  return '<div class="eval-chart activity-chart"><svg class="chart" viewBox="0 0 595 166" role="img" aria-label="' + html(label) + '">' +
    grid + timeGrid + '<path class="series" d="' + path + '"/><circle cx="' + x(values.length - 1) + '" cy="' +
    y(values.at(-1)) + '" r="4" fill="#355640"/>' + hitAreas + '</svg><span class="eval-tip" hidden></span></div>';
}

function overview() {
  const {summary: s, timeline: t, openings: o} = state.data;
  const points = state.chart === "rating" ? t.rating : t.activity;
  const label = state.chart === "rating" ? "Рейтинг" + (t.rating_speed ? " · " + speedName(t.rating_speed) : "") : "Количество партий";
  const controls = button("Рейтинг", "chart", "rating", "chip") + button("Активность", "chart", "activity", "chip") +
    (state.chart === "rating" && t.rating_speeds?.length ?
      select("ratingSpeed", "Рейтинг по контролю", t.rating_speeds.map(key => [key, speedName(key)]), t.rating_speed) : "");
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
  const openingPreview = orderedOpenings(openingGroups(o, "all"), {key: "total", direction: -1}).slice(0, 4).map(item => '<li><span><strong>' + html(item.name) + "</strong></span><span>" + sum(item.slice) + "</span><span>" + percent(item.slice) + "</span></li>").join("");
  return '<section class="cards" aria-label="Показатели">' +
    card("Партии", fmt.format(s.total), s.rated + " рейтинговых") +
    card("Процент побед", percent(s.results), `${s.results.win} побед · ${s.results.draw} ничьих · ${s.results.loss} поражений`) +
    card("Полных ходов за партию", s.total ? fmt.format(Math.round(s.plies / 2 / s.total)) : "—", fmt.format(s.plies) + " полуходов суммарно") +
    card("С анализом", fmt.format(s.reviewed), ratio(s.reviewed, s.total) + " партий периода") + '</section>' +
    '<div class="grid"><section class="panel">' + heading("Динамика", label) + '<div class="toolbar">' + controls + '</div>' +
    graph(points, label, state.chart === "activity") + '</section><section class="panel">' + heading("Контроли времени", "Количество партий · процент побед") +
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

function sortHeading(key, label) {
  const sort = state.openingSort?.key === key ? state.openingSort.direction : null;
  const direction = sort === 1 ? "ascending" : sort === -1 ? "descending" : "none";
  return '<th scope="col" aria-sort="' + direction + '">' +
    button(label + (sort === 1 ? " ↑" : sort === -1 ? " ↓" : ""), "opening-sort", key, "table-control") + "</th>";
}

function openingView() {
  const tabs = '<div class="segmented openings-tabs" aria-label="Разделы дебютов">' +
    [["mine", "Мои дебюты"], ["catalog", "Все дебюты"]].map(([value, label]) =>
      '<button type="button" class="tab" data-action="openings-mode" data-value="' + value +
      '" aria-pressed="' + (state.openingMode === value) + '">' + label + '</button>'
    ).join("") + '</div>';
  if (inOpeningCatalog()) return tabs + openingCatalogView(openingCatalog, openingCatalogError, state, {html, button});
  if (!state.profileId) return tabs + '<section class="panel">' + heading("Твой репертуар") +
    '<p class="sub">Подключи профиль, чтобы увидеть статистику по сыгранным дебютам.</p><div class="toolbar">' +
    button("Подключить профиль", "profile", "", "button") + '</div></section>';
  if (!state.data) return tabs + empty("Загружаем статистику…");
  return tabs + personalOpeningsView();
}

function loadOpeningCatalog(reload = false) {
  if (openingCatalogRequest) return openingCatalogRequest;
  if (openingCatalog && !reload) return;
  openingCatalogError = "";
  openingCatalogRequest = api("/opening-catalog").then(data => {
    openingCatalog = data;
  }).catch(error => {
    if (openingCatalog && inOpeningCatalog()) alertMessage(error.message);
    openingCatalogError = error.message;
  }).finally(() => {
    openingCatalogRequest = null;
    if (inOpeningCatalog()) render();
  });
  return openingCatalogRequest;
}

function updateCatalogResults() {
  const results = $("catalog-results");
  if (openingCatalog && results) results.innerHTML = catalogResults(openingCatalog, state, {html, button});
}

function personalOpeningsView() {
  const rows = orderedOpenings(openingGroups(state.data.openings, state.color), state.openingSort);
  const numbers = row => [sum(row.slice), row.slice.win, row.slice.draw, row.slice.loss, percent(row.slice)]
    .map(value => "<td>" + (value ?? 0) + "</td>").join("");
  const body = rows.map(row => {
    const expanded = state.expandedOpenings.includes(row.name);
    const disclosure = '<button type="button" class="opening-toggle" data-action="opening-toggle" data-value="' +
      html(row.name) + '" aria-expanded="' + expanded + '"><span aria-hidden="true">' +
      (expanded ? "▾" : "▸") + '</span><strong>' + html(row.name) + '</strong></button>';
    const variants = expanded ? orderedOpenings(row.variants, state.openingSort).map(item =>
      '<tr class="opening-variant"><td>' + html(item.name) + ' <small>' + html(item.eco) + "</small></td>" + numbers(item) +
      '<td class="opening-actions">' + button("Разобрать", "theory-variant", item.index, "button outline") +
      button("Партии", "opening", item.index, "button text") + "</td></tr>").join("") : "";
    return "<tr><td>" + disclosure + "</td>" + numbers(row) +
      '<td class="opening-actions">' + button("Разобрать", "theory-family", row.name, "button outline") +
      button("Партии", "opening-family", row.name, "button text") + "</td></tr>" + variants;
  }).join("");
  return '<section class="panel">' + heading("Результаты по дебютам", "Победы считаются от партий с известным результатом.") +
    '<div class="toolbar">' + colorFilter() + "</div>" + (rows.length ?
      '<div class="table-scroll"><table><thead><tr>' + sortHeading("name", "Дебют") + sortHeading("total", "Партий") +
      sortHeading("win", "В") + sortHeading("draw", "Н") + sortHeading("loss", "П") + sortHeading("percent", "Победы") +
      '<th></th></tr></thead><tbody>' + body + "</tbody></table></div>" : empty("За этот период дебютов нет.")) + "</section>";
}

function gameLink(id, label, action = "game") {
  return '<a class="button text" href="/chess?game=' + id + '" data-action="' + action + '" data-value="' + id + '">' + html(label) + '</a>';
}

function rangeInput(key, label, type) {
  return '<label class="range-label">' + label + '<input class="control" type="' + type + '" data-filter="' +
    key + '" value="' + html(state[key]) + '"' + (type === "number" ? ' min="0" step="1"' : "") + '></label>';
}

function gameList() {
  if (!state.games) return empty("Загружаем партии…");
  const {total, games} = state.games;
  const opening = state.opening ?? state.openingFamily;
  const dateActive = state.dateFrom || state.dateTo;
  const dateLabel = "Дата" + (dateActive ? " •" : "");
  const dateButton = button(dateLabel, "archive-date", "", "table-control");
  const dateRange = state.dateFilter ? '<div class="toolbar archive-range">' + rangeInput("dateFrom", "Дата с", "date") +
    rangeInput("dateTo", "Дата по", "date") + (dateActive ? button("Сбросить даты", "clear-dates") : "") + "</div>" : "";
  const moveLabel = "Ходы" + (state.gameOrder === "moves-asc" ? " ↑" : state.gameOrder === "moves-desc" ? " ↓" : "");
  return '<section class="panel">' + heading("Архив", fmt.format(total) + " партий") +
    '<div class="toolbar">' + colorFilter() + select("result", "Результат", [["all", "Все результаты"], ...Object.entries(results)], state.result) +
    select("brilliant", "Фильтр по блестящим ходам", [["false", "Все ходы"], ["true", "Партии с !!"]], state.brilliant) +
    rangeInput("min_moves", "Ходов от", "number") + rangeInput("max_moves", "Ходов до", "number") +
    '<a class="button text" href="/chess/api/profiles/' + state.profileId + '/pgn?' + html(archiveBounds(state)) + '">Скачать PGN за период</a>' +
    (opening ? button(opening + " ×", "clear-opening") : "") + (!games.length ? dateButton : "") + "</div>" + dateRange + (games.length ?
      '<div class="table-scroll"><table><thead><tr><th>' + dateButton + '</th><th>Соперник и дебют</th><th>Контроль</th><th>' +
      button(moveLabel, "archive-order", "", "table-control") + '</th><th>Результат</th><th></th></tr></thead><tbody>' +
      games.map(g => "<tr><td>" + dates.format(new Date(g.played_at)) + "</td><td><strong>" + html(g.opponent) + "</strong><br><small>" +
        html(g.opening) + "</small>" + (g.brilliant ? ' <span class="pill" title="Блестящие ходы">!! ' + g.brilliant + "</span>" : "") + "</td><td>" + html(speedName(g.speed)) + "</td><td>" + Math.ceil(g.plies / 2) + "</td><td>" +
        html(results[g.result]) + "</td><td>" + gameLink(g.id, g.analysis_state === "ready" ? "Разбор" : "Партия") + "</td></tr>").join("") +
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

function reviewLines(obs) {
  if (!obs) return [];
  return [
    {key: "best", label: "Лучший вариант", ply: obs.ply, root: obs.ply - 1, line: obs.best},
    {key: "response", label: "Сильный ответ", ply: obs.ply, root: obs.ply, line: obs.response},
  ].filter(branch => branch.line?.length).map(branch => {
    const firstDifference = branch.line.findIndex((move, i) => state.game.positions[branch.root + i + 1]?.uci !== move.uci);
    return {...branch, fork: firstDifference < 0 ? null : branch.root + firstDifference, firstDifference};
  });
}

function notationLines() {
  return [...new Map([...state.lines, ...reviewLines(observation())]
    .map(branch => [branch.ply + ":" + branch.key, branch])).values()];
}

function positionBar() {
  const e = state.exercise;
  const branch = state.variation;
  const score = e ? (e.cursor > 0 ? e.scores?.[e.cursor] : e.gameScores?.[e.root + e.cursor]) :
    branch && state.variationStep >= 0 ? branch.scores?.[state.variationStep + 1] : state.game.analysis?.scores?.[state.step];
  const orientation = e ? exerciseOrientation(e) : state.orientation;
  const pending = e?.cursor > 0 ? e.scorePending : branch && state.variationStep >= 0 && branch.scorePending;
  return evaluationBar(score, orientation, html, pending);
}

function boardColumn() {
  return '<div class="board-with-eval"><div class="position-eval" id="position-eval">' + positionBar() +
    '</div><div class="board-spot" id="board"></div></div>';
}

function reviewButtons(first, previous, next, last) {
  return '<div class="review-navigation">' +
    stepButton("|‹", "К началу", "first", first) + stepButton("‹", "Предыдущий ход (←)", "previous", previous) +
    stepButton("›", "Следующий ход (→)", "next", next) + stepButton("›|", "К концу", "last", last) + '</div>';
}

function reviewView() {
  const game = state.game;
  const obs = observation();
  const positions = game.positions;
  const comments = game.analysis?.observations ?? [];
  const labels = {queued: "В очереди на анализ", running: "Идёт анализ", error: "Анализ прервался", skipped: "Эта запись недоступна для анализа движком."};
  const before = !state.variation && state.step === 0;
  const after = state.variation ? state.variationStep >= state.variation.line.length - 1 : state.step >= positions.length - 1;
  const chartPly = state.variation?.root ?? state.step;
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
    '<div class="layout-review"><div class="review-board-column">' + boardColumn() +
    '<div class="review-links"><a class="button text" href="' + html(game.url) + '" target="_blank" rel="noopener noreferrer">На платформе</a>' +
    '<a class="button text" href="/chess/api/games/' + game.id + '/pgn">Скачать PGN</a>' +
    (game.variant === "standard" && game.opening_family !== "Не определён" ? button("Разобрать дебют", "theory-game", "", "button text") : "") +
    (positions.length ? button("Развернуть доску", "rotate", "", "button text") : "") +
    '</div></div><div class="review-sidebar">' +
    (obs ? '<div class="review-comment"><div><strong>' + html(obs.san) + '</strong> ' + moveGrade(obs.grade) + " " + html(marks[obs.grade]?.[1] ?? grades[obs.grade]) + '</div>' +
      (obs.grade === "brilliant" ? '<p>' + html(obs.text) + '</p>' : "") +
      (obs.evidence.length ? '<details><summary>Почему это важно</summary>' +
        [...new Set(obs.evidence.map(item => item.text))].map(text => "<p>" + html(text) + "</p>").join("") + "</details>" : "") +
      variationRow("played", "Ход партии", played) + variationRow("best", "Лучший вариант", obs.best) +
      variationRow("response", "Сильный ответ", obs.response) + '</div>' :
      (!game.analysis ? '<div class="review-comment">' + html(labels[game.analysis_state] ?? "") +
        (game.analysis_state === "error" ? button("Повторить анализ", "retry", game.id, "button text") : "") + "</div>" : "")) +
    (positions.length ? notation(positions, comments, state.variation && state.variationStep >= 0 ? -1 : chartPly, html, {
      lines: notationLines(), active: state.variation && {...state.variation, index: state.variationStep}, choices: state.branchChoice,
    }) : empty("Пошаговая доска недоступна для этой записи.")) +
    evaluationChart(game.analysis?.scores, comments, chartPly, html) +
    (positions.length ? reviewButtons(before && !state.branchChoice, before && !state.branchChoice, after, after) : "") +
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

function exerciseOrientation(e) {
  return e.fen.split(" ")[1] === "b" ? "black" : "white";
}

function exerciseView() {
  const e = state.exercise;
  const title = exerciseOrientation(e) === "black" ? "Чёрные ходят" : "Белые ходят";
  const instruction = e.kind === "allowed" ? "Найди сильнейший ответ соперника." : "Найди сильнейший ход в этой позиции.";
  let feedback = "Выбери фигуру и поле назначения.";
  if (e.cursor < 0) feedback = "Ход партии · " + (e.positions[e.root + e.cursor].san || "начальная позиция");
  else if (e.solved) feedback = (e.revealed ? "Решение — " : "Верно — ") + e.line[0].san + ".";
  else if (e.hinted) feedback = "Начни с поля " + e.line[0].uci.slice(0, 2) + ".";
  if (e.promotion) feedback = "Выбери фигуру на доске.";
  const line = e.solved ? '<div class="exercise-line" aria-label="Линия Stockfish">' +
    e.line.map((move, i) => '<button type="button" class="chip" data-action="exercise-step" data-value="' +
      (i + 1) + '" aria-pressed="' + (e.cursor === i + 1) + '">' + html(move.san) + "</button>").join("") + '</div>' : "";
  const first = e.cursor <= -e.root;
  const last = e.cursor >= (e.solved ? e.line.length : 0);
  return '<section class="panel"><div class="detail-heading">' + button("Назад", "back") + "<h2>" + title + "</h2></div>" +
    '<div class="layout-review"><div class="exercise-board-column">' + boardColumn() + '</div><div><p>' + instruction + '</p>' +
    '<div class="feedback" role="status" id="feedback">' + html(feedback) + '</div><div class="toolbar">' +
    (!e.solved && !e.promotion ? button(e.hinted ? "Показать правильный ход" : "Подсказка", "hint") : "") +
    gameLink(e.game_id, "Показать партию", "exercise-review") + '</div>' + line +
    reviewButtons(first, first, last, last) + "</div></div></section>";
}

function render() {
  renderHeader();
  renderProfile();
  const container = $("content");
  const oldBoard = $("board");
  const oldScroll = container.querySelector(".notation-scroll");
  const explanationOpen = container.querySelector(".review-comment details")?.open;
  const oldScrollTop = oldScroll?.scrollTop ?? 0;
  const gameBoard = state.game && oldBoard?.dataset.game === String(state.game.id) &&
    oldBoard.chessboard && oldBoard.dataset.orientation === state.orientation;
  const theoryBoard = state.theory && oldBoard?.dataset.theory === "true" &&
    oldBoard.chessboard && oldBoard.dataset.orientation === state.theory.orientation;
  const keepBoard = gameBoard || theoryBoard;
  if (!keepBoard) oldBoard?.chessboard?.destroy();
  if (inCourse()) {
    if (!$("endgame-content")) container.innerHTML = trainingTabs() + '<div id="endgame-content"></div>';
    renderEndgames();
    return;
  }
  course.release();
  if (!state.profileId && state.view !== "openings") {
    container.innerHTML = (state.view === "plan" ? trainingTabs() : "") + '<section class="panel">' + heading("Подключи шахматный профиль") +
      '<p class="sub">Понадобится ссылка на открытый профиль Chess.com или Lichess.</p><div class="toolbar">' +
      button("Подключить профиль", "profile", "", "button") +
      button("Все дебюты", "nav", "openings", "button outline") +
      button("Курс эндшпилей", "plan-mode", "course", "button outline") + "</div></section>";
  } else if (state.theory) {
    const study = state.theory;
    container.innerHTML = theoryView(study, {html, button});
    const entry = study.position?.positions.at(-1);
    const host = $("board");
    const best = study.engine?.candidates?.[0]?.line?.[0]?.uci;
    const legal = study.position?.legal ?? [];
    const arrow = legal.includes(best) ? best : "";
    const bad = study.trap && study.cursor === study.trap.moves.length &&
      study.trap.moves.every((uci, i) => study.path[i] === uci) ? study.trap.bad : "";
    const warningArrow = bad !== arrow && legal.includes(bad) ? bad : "";
    const options = {orientation: study.orientation, highlight: entry?.uci, arrow, warningArrow,
      playable: square => state.theory === study && !study.loading && !study.promotion &&
        study.position?.legal.some(uci => uci.startsWith(square)),
      promotion: study.promotion,
      move: (from, to) => tryTheoryMove(from + to).catch(error => alertMessage(error.message)),
    };
    if (entry && theoryBoard) {
      host.replaceWith(oldBoard);
      updateReviewBoard(oldBoard, entry.fen, options);
    } else if (entry) {
      host.dataset.theory = "true";
      drawBoard(host, entry.fen, options);
    }
  } else if (state.exercise) {
    container.innerHTML = exerciseView();
    const e = state.exercise;
    const orientation = exerciseOrientation(e);
    const entry = e.cursor > 0 ? e.line[e.cursor - 1] : e.positions[e.root + e.cursor];
    drawBoard($("board"), e.cursor === 0 ? e.fen : entry.fen, {
      orientation, highlight: entry?.uci,
      hint: e.cursor === 0 && e.hinted && !e.solved ? e.line[0].uci.slice(0, 2) : "",
      playable: !e.solved && e.cursor === 0 ? square => !e.animating && !e.promotion && pieceColor(e.fen, square) === orientation : null,
      promotion: e.promotion,
      move: (from, to) => attempt(from + to)
    });
  } else if (state.game) {
    container.innerHTML = reviewView();
    const explanation = container.querySelector(".review-comment details");
    if (explanation && explanationOpen) explanation.open = true;
    const entry = selectedPosition();
    const host = $("board");
    const obs = observation();
    const suggestion = ["inaccuracy", "mistake", "blunder"].includes(obs?.grade) ? obs.best?.[0]?.uci : "";
    const options = {orientation: state.orientation, highlight: entry?.uci,
      arrow: state.variation ? (state.variationStep < 0 ? state.variation.line[0].uci : "") : suggestion,
      badge: !state.variation && obs?.ply === state.step ? marks[obs?.grade]?.[0] : ""};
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
      const active = scroll.querySelector(".notation-choices") ?? scroll.querySelector('[aria-current="step"]');
      if (active) {
        const box = active.getBoundingClientRect(), area = scroll.getBoundingClientRect();
        if (box.top < area.top || box.bottom > area.bottom) {
          scroll.scrollTop += box.top - area.top - (scroll.clientHeight - box.height) / 2;
        }
      }
    }
  } else if (state.view === "openings") {
    container.innerHTML = openingView();
  } else if (state.view === "plan") {
    container.innerHTML = trainingTabs() + (state.data ? planView() : empty("Загружаем позиции из партий…"));
  } else if (state.data) {
    container.innerHTML = {overview, games: gameList}[state.view]();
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
  const catalogReady = inOpeningCatalog() ? loadOpeningCatalog() : null;
  if (!state.profileId) {
    render();
    return catalogReady;
  }
  const prefix = "/profiles/" + state.profileId;
  const query = new URLSearchParams({period: state.period, speed: state.speed});
  const overviewQuery = new URLSearchParams(query);
  if (state.ratingSpeed) overviewQuery.set("rating_speed", state.ratingSpeed);
  const jobs = [api(prefix + "/overview?" + overviewQuery)];
  if (!state.game && !state.exercise && state.view === "games") {
    const filtered = archiveBounds(state);
    filtered.set("order", state.gameOrder);
    if (state.openingFamily) filtered.set("family", state.openingFamily);
    for (const key of ["color", "result", "offset", "opening", "eco", "brilliant"]) {
      if (state[key] !== null) filtered.set(key, state[key]);
    }
    jobs.push(api(prefix + "/games?" + filtered));
  } else if (!state.game && !state.exercise && state.view === "plan" && !inCourse()) {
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
    else if (state.view === "plan" && !state.exercise && !inCourse()) state.plan = detail;
    const replace = state.profiles.findIndex(profile => profile.id === data.profile.id);
    if (replace >= 0) state.profiles[replace] = data.profile;
    if (inCourse() || inOpeningCatalog() || (poll && (state.theory || state.exercise || state.variation || state.branchChoice || document.activeElement?.matches("select, input") || $("profile-dialog").open))) renderProfile();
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
  return catalogReady;
}

const filters = ["profileId", "view", "period", "speed", "color", "result", "brilliant", "opening", "eco", "offset", "lesson", "chart",
  "ratingSpeed", "openingSort", "expandedOpenings", "openingFamily", "dateFrom", "dateTo", "min_moves", "max_moves", "gameOrder", "dateFilter",
  "openingMode", "catalogQuery", "catalogOrder", "catalogPage", "planMode"];
history.scrollRestoration = "manual";

function snapshot(depth) {
  return {
    chess: true, depth, filters: Object.fromEntries(filters.map(key => [key, state[key]])),
    game: state.game?.id, step: state.step, reviewPly: state.reviewPly, orientation: state.orientation,
    example: state.exercise?.key, solved: Boolean(state.exercise?.solved), revealed: Boolean(state.exercise?.revealed),
    exerciseCursor: state.exercise?.cursor, theory: state.theory && {
      request: state.theory.request, path: state.theory.path, cursor: state.theory.cursor, orientation: state.theory.orientation,
      current: state.theory.current,
    }, scroll: window.scrollY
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
  const section = state.game ? "game-" + state.game.id : state.exercise ? "exercise" : state.theory ? "theory" :
    inOpeningCatalog() ? "opening-catalog" : state.view;
  const hash = section === "overview" ? "" : "#" + section;
  history[push ? "pushState" : "replaceState"](current, "", location.pathname + (state.game ? "?game=" + state.game.id : "") + hash);
}

async function arriveAt(view, push = true) {
  Object.assign(state, {view, game: null, exercise: null, theory: null, variation: null, reviewPly: null,
    opening: null, eco: null, openingFamily: null, offset: 0, lines: [], branchChoice: null});
  if (view === "openings" && !state.profileId) state.openingMode = "catalog";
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
  Object.assign(state, {profileId: id, data: null, plan: null, games: null, game: null, exercise: null, theory: null,
    variation: null, reviewPly: null, offset: 0, opening: null, eco: null, color: "all", result: "all", brilliant: "false",
    lesson: null, view: "overview", ratingSpeed: "", openingFamily: null, expandedOpenings: [], lines: [], branchChoice: null,
    dateFrom: "", dateTo: "", min_moves: "", max_moves: "", gameOrder: "date-desc", dateFilter: false});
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
  if (game.profile_id && game.profile_id !== state.profileId) {
    Object.assign(state, {profileId: game.profile_id, data: null, plan: null, games: null});
  }
  Object.assign(state, {game, exercise: null, theory: null, orientation: orientation ?? game.color, variation: null, reviewPly, view: "games",
    lines: [], branchChoice: null,
    step: Math.max(0, Math.min(step, game.positions.length - 1))});
  if (push) saveHistory(true);
  render();
  if (push) window.scrollTo(0, 0);
  if (["queued", "running"].includes(game.analysis_state)) state.poll = setTimeout(() => refresh({poll: true}), 4000);
}

async function openExample(value, exercise, {push = true, solved = false, revealed = false, exerciseCursor} = {}) {
  const [id, ply, kind, theme] = value.split(":");
  if (!exercise) return openGame(Number(id), {step: Number(ply) - 1, reviewPly: Number(ply), push});
  clearTimeout(state.poll);
  const generation = ++state.generation;
  const game = await api("/games/" + id);
  if (generation !== state.generation) return;
  const detail = game.analysis?.observations.find(item => item.ply === Number(ply));
  const evidence = detail?.evidence.find(item => item.kind === kind && item.theme === theme && item.line?.length);
  if (!evidence) throw new Error("Эта позиция больше недоступна.");
  const root = evidence.step ?? (kind === "allowed" ? Number(ply) : Number(ply) - 1);
  const cursor = Math.max(-root, Math.min(exerciseCursor ?? (solved ? 1 : 0), solved ? evidence.line.length : 0));
  state.theory = null;
  state.exercise = {key: value, game_id: game.id, ply: Number(ply), kind, fen: evidence.fen, line: evidence.line, solved, revealed,
    root, cursor, positions: game.positions, gameScores: game.analysis?.scores};
  state.game = null;
  state.variation = null;
  if (solved) loadLineScores(state.exercise, game.id, Number(ply), kind === "allowed" ? "response" : "best");
  state.view = "plan";
  state.planMode = "games";
  if (push) saveHistory(true);
  render();
  if (push) window.scrollTo(0, 0);
}

function canRestore(saved) {
  return saved?.chess && (state.profiles.some(profile => profile.id === saved.filters.profileId) ||
    (saved.filters.profileId == null && ["openings", "plan"].includes(saved.filters.view)));
}

async function restore(saved) {
  if (!canRestore(saved)) return;
  const changed = saved.filters.profileId !== state.profileId;
  clearTimeout(state.poll);
  ++state.generation;
  Object.assign(state, saved.filters, {game: null, exercise: null, theory: null, variation: null, reviewPly: null});
  if (changed) Object.assign(state, {data: null, games: null, plan: null});
  if (saved.theory) await openTheory(saved.theory.request, {...saved.theory, push: false});
  else if (saved.game) await openGame(saved.game, {...saved, push: false});
  else if (saved.example) await openExample(saved.example, true, {...saved, push: false});
  else {
    render();
    await refresh();
  }
  window.scrollTo(0, saved.scroll ?? 0);
}

async function openTheory(request, {path, cursor, current, orientation, push = true} = {}) {
  clearTimeout(state.poll);
  const generation = ++state.generation;
  const query = new URLSearchParams({family: request.family, period: state.period, speed: state.speed, color: request.color ?? state.color});
  if (request.variation) query.set("variation", request.variation);
  if (request.eco) query.set("eco", request.eco);
  const prefix = state.profileId ? "/profiles/" + state.profileId : "";
  const data = await api(prefix + "/opening-study?" + query);
  if (generation !== state.generation) return;
  const chosen = current === undefined ? data.selected : current;
  const line = path ?? data.lines[chosen]?.moves ?? [];
  const study = {request, data, path: line, cursor: 0, current: chosen,
    orientation: orientation ?? request.orientation ?? (state.color === "black" ? "black" : "white")};
  Object.assign(state, {theory: study, view: "openings", game: null, exercise: null, variation: null, branchChoice: null});
  saveHistory(push);
  render();
  if (push) window.scrollTo(0, 0);
  await goTheory(line, cursor ?? line.length);
}

async function goTheory(path, cursor) {
  const study = state.theory;
  if (!study) return;
  const token = Symbol();
  Object.assign(study, {requestToken: token, loading: true, promotion: null});
  const active = () => state.theory === study && study.requestToken === token;
  const payload = {family: study.data.family, moves: path.slice(0, cursor)};
  let position, retries = 0, checks = 0;
  render();
  async function fetchPosition() {
    if (!active()) return;
    try {
      const update = await api("/opening-position", {...payload, poll: pendingAnalysis(position?.status)});
      if (!active()) return;
      const first = !position;
      const changed = first || position.status !== update.status || position.analysis?.preview !== update.analysis?.preview;
      position = {...position, ...update};
      Object.assign(study, {position, engine: position.analysis, path, cursor, loading: false});
      if (first) saveHistory();
      if (changed) render();
      if (pendingAnalysis(position.status)) {
        const interval = position.analysis?.preview ? 1200 : Math.min(350 + checks++ * 150, 1000);
        setTimeout(fetchPosition, interval);
      } else if (position.status === "busy" && retries++ < 4) {
        setTimeout(fetchPosition, 1200);
      }
    } catch (error) {
      if (active()) {
        study.loading = false;
        alertMessage(error.message);
        render();
      }
    }
  }
  return fetchPosition();
}

function navigateTheory(direction) {
  const study = state.theory;
  if (!study || study.loading) return;
  const cursor = {first: 0, previous: study.cursor - 1, next: study.cursor + 1, last: study.path.length}[direction];
  if (cursor !== study.cursor && cursor >= 0 && cursor <= study.path.length) return goTheory(study.path, cursor);
}

function chooseTheoryLine(index) {
  const study = state.theory;
  const line = study?.data.lines[index];
  if (!line) return;
  Object.assign(study, {current: index, trap: null, comparison: null, compareError: null, comparing: false});
  return goTheory(line.moves, line.moves.length);
}

function followTheory(moves, cursor = 1) {
  const study = state.theory;
  const start = study.path.slice(0, study.cursor);
  const path = [...start, ...moves];
  const next = study.data.lines.findIndex(line => line.moves.length === start.length + cursor &&
    line.moves.every((move, i) => path[i] === move));
  if (next >= 0) study.current = next;
  else if (!study.data.lines[study.current]?.moves.every((move, i) => i >= path.length || path[i] === move)) study.current = null;
  return goTheory(path, start.length + cursor);
}

async function tryTheoryMove(uci) {
  const study = state.theory;
  if (!study || !study.position || study.loading) return;
  const legal = study.position.legal;
  if (legal.includes(uci)) return followTheory([uci]);
  const promotions = legal.filter(move => move.length === 5 && move.slice(0, 4) === uci);
  if (promotions.length) {
    study.promotion = {
      moves: promotions,
      choose: move => tryTheoryMove(move).catch(error => alertMessage(error.message)),
      cancel: () => { study.promotion = null; render(); },
    };
    render();
  } else {
    alertMessage("Этот ход невозможен в текущей позиции.");
  }
}

function compareTheory(study, trap) {
  const active = () => state.theory === study && study.trap === trap;
  let status, retries = 0;
  const payload = {family: study.data.family, moves: trap.moves, compare: trap.bad};
  async function check() {
    if (!active()) return;
    try {
      const data = await api("/opening-position", {...payload, poll: pendingAnalysis(status)});
      if (!active()) return;
      status = data.status;
      if (data.analysis?.comparison) {
        study.comparison = {...data.analysis.comparison, best: data.analysis.score,
          alternative: data.analysis.candidates[0]?.line.map(move => move.uci)};
      } else if (pendingAnalysis(status) || (status === "busy" && retries++ < 4)) {
        setTimeout(check, status === "busy" ? 1200 : 650);
        return;
      } else {
        study.compareError = "Оценка альтернативы пока недоступна.";
      }
    } catch {
      if (!active()) return;
      study.compareError = "Не удалось получить оценки Stockfish.";
    }
    study.comparing = false;
    render();
  }
  check();
}

function selectTheoryTrap(value) {
  const study = state.theory;
  let trap;
  let comparison = null;
  if (value.startsWith("engine:")) {
    const item = study.engine?.mistakes[Number(value.slice(7))];
    if (!item) return;
    const alternative = study.engine.candidates[0]?.line.map(move => move.uci) ?? [];
    trap = {...item, title: "В этой позиции", source: "engine", moves: study.path.slice(0, study.cursor),
      reply: item.line.map(move => move.uci), good: alternative};
    comparison = {best: study.engine.score, score: item.score, loss: item.loss, alternative};
  } else {
    const item = study.data.mistakes[Number(value)];
    if (item) trap = {...item};
  }
  if (!trap) return;
  Object.assign(study, {trap, current: null, comparison, comparing: !comparison, compareError: null});
  if (!comparison) compareTheory(study, trap);
  $("content").scrollIntoView?.({block: "start"});
  return goTheory([...trap.moves, ...trap.reply], trap.moves.length);
}

function selectStep(step) {
  if (!state.game?.positions.length) return;
  const next = Math.max(0, Math.min(step, state.game.positions.length - 1));
  if (next === state.step && !state.variation && !state.branchChoice) return;
  if (state.reviewPly !== next && state.reviewPly !== next + 1) state.reviewPly = null;
  Object.assign(state, {step: next, variation: null, branchChoice: null});
  saveHistory();
  render();
}

const lineScores = new Map();

function loadLineScores(owner, gameId, ply, kind) {
  const path = "/games/" + gameId + "/lines/" + ply + "/" + kind;
  const active = () => state.exercise === owner || state.variation === owner;
  const update = () => {
    if (active() && $("position-eval")) $("position-eval").innerHTML = positionBar();
  };
  owner.scores = lineScores.get(path);
  if (owner.scores) return update();
  owner.scorePending = true;
  async function poll() {
    if (!active()) return;
    try {
      const data = await api(path, {});
      if (data.scores) {
        lineScores.set(path, data.scores);
        owner.scores = data.scores;
      }
      if (["queued", "running"].includes(data.status)) {
        if (active()) setTimeout(poll, 2500);
      } else {
        owner.scorePending = false;
      }
    } catch {
      owner.scorePending = false;
    }
    update();
  }
  poll();
}

function exitVariation() {
  if (!state.variation) return;
  const {root, ply, fork} = state.variation;
  Object.assign(state, {step: fork ?? root, reviewPly: ply, variation: null, branchChoice: null});
  saveHistory();
  render();
}

function showVariation(key, index = -1, ply) {
  const obs = ply === undefined ? observation() : state.game.analysis?.observations.find(move => move.ply === ply);
  if (!obs) return;
  if (key === "played") {
    selectStep(obs.ply + Math.max(0, index));
    return;
  }
  const branch = reviewLines(obs).find(item => item.key === key);
  if (!branch) return;
  const active = state.variation;
  const same = active?.key === key && active?.ply === obs.ply;
  if (!same) {
    state.lines = [...state.lines.filter(item => item.key !== key || item.ply !== obs.ply), branch];
  }
  Object.assign(state, {reviewPly: obs.ply, step: branch.root, variation: same ? active : branch,
    variationStep: Math.max(-1, Math.min(index, branch.line.length - 1)), branchChoice: null});
  if (!same) loadLineScores(branch, state.game.id, obs.ply, key);
  render();
}

function continuationChoices() {
  const root = state.step;
  const move = state.game.positions[root + 1];
  if (!move) return null;
  const nearby = (state.game.analysis?.observations ?? []).filter(obs => obs.ply >= root - 6 && obs.ply <= root + 1);
  const options = [{label: "Ход партии", san: move.san}];
  const seen = new Set([move.uci]);
  for (const branch of nearby.flatMap(reviewLines)) {
    if (branch.fork !== root) continue;
    const first = branch.line[branch.firstDifference];
    if (seen.has(first.uci)) continue;
    options.push({...branch, san: first.san});
    seen.add(first.uci);
  }
  return options.length > 1 ? {root, index: 0, options} : null;
}

function chooseContinuation(index) {
  const choice = state.branchChoice;
  const option = choice?.options[index];
  if (!option) return;
  if (option.key) showVariation(option.key, option.firstDifference, option.ply);
  else selectStep(choice.root + 1);
}

function exerciseStep(cursor) {
  const e = state.exercise;
  if (e.animating) return;
  const next = Math.max(-e.root, Math.min(cursor, e.solved ? e.line.length : 0));
  if (next === e.cursor) return;
  e.cursor = next;
  e.promotion = null;
  saveHistory();
  render();
}

function navigateReview(direction) {
  const e = state.exercise;
  if (e) {
    exerciseStep({first: -e.root, previous: e.cursor - 1, next: e.cursor + 1, last: e.line.length}[direction]);
    return;
  }
  if (!state.game?.positions.length) return;
  if (state.branchChoice && direction === "next") return chooseContinuation(state.branchChoice.index);
  if (state.branchChoice && direction === "previous") {
    state.branchChoice = null;
    render();
    return;
  }
  if (state.variation) {
    if (direction === "first" || (direction === "previous" && state.variationStep <= Math.max(0, state.variation.firstDifference))) return exitVariation();
    const last = state.variation.line.length - 1;
    state.variationStep = direction === "last" ? last :
      direction === "previous" ? state.variationStep - 1 : Math.min(last, state.variationStep + 1);
    render();
    return;
  }
  if (direction === "first") selectStep(0);
  if (direction === "last") selectStep(state.game.positions.length - 1);
  if (direction === "previous") selectStep(state.step - 1);
  if (direction === "next") {
    state.branchChoice = continuationChoices();
    if (state.branchChoice) render();
    else selectStep(state.step + 1);
  }
}

async function attempt(move, revealed = false) {
  const e = state.exercise;
  if (!e || e.solved || e.animating || e.cursor !== 0) return;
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
  const targetSide = pieceColor(e.fen, to);
  const fileDistance = Math.abs(from.charCodeAt(0) - to.charCodeAt(0));
  const pawnStep = fileDistance === 0 ? !targetSide : fileDistance === 1 && targetSide && targetSide !== activeSide;
  if (move.length === 4 && ((piece === "P" && from[1] === "7" && to[1] === "8") ||
      (piece === "p" && from[1] === "2" && to[1] === "1")) && pawnStep) {
    e.promotion = {
      moves: ["q", "n", "r", "b"].map(kind => move + kind),
      choose: uci => { e.promotion = null; render(); attempt(uci); },
      cancel: () => { e.promotion = null; render(); },
    };
    render();
    return;
  }
  const correct = move === e.line[0].uci;
  if (!correct) feedback.textContent = "Ход не подходит. Попробуй другой вариант.";
  e.animating = true;
  const host = $("board");
  await window.ChessPieces.animate(host, from, to, {returnToStart: !correct});
  e.animating = false;
  if (state.exercise === e && correct) {
    Object.assign(e, {solved: true, revealed, cursor: 1});
    loadLineScores(e, e.game_id, e.ply, e.kind === "allowed" ? "response" : "best");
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
  "plan-mode": mode => {
    if (state.view === "plan" && state.planMode === mode) return;
    state.planMode = mode;
    return arriveAt("plan");
  },
  period: async period => {
    Object.assign(state, {period, offset: 0});
    if (state.view === "games") Object.assign(state, {dateFrom: "", dateTo: ""});
    saveHistory();
    await refresh();
  },
  chart: value => { state.chart = value; saveHistory(); render(); },
  opening: async index => {
    const opening = state.data.openings[Number(index)];
    Object.assign(state, {view: "games", opening: opening.name, eco: opening.eco, openingFamily: null, offset: 0});
    saveHistory(true);
    await refresh();
  },
  "openings-mode": value => {
    if (state.openingMode === value) return;
    state.openingMode = value;
    saveHistory(true);
    render();
    if (inOpeningCatalog()) return loadOpeningCatalog();
    if (state.profileId && !state.data) return refresh();
  },
  "catalog-reload": () => loadOpeningCatalog(true),
  "catalog-study": value => openTheory(JSON.parse(value)),
  "catalog-page": value => {
    state.catalogPage = Number(value);
    $("catalog-search").scrollIntoView?.({block: "nearest"});
    saveHistory();
    updateCatalogResults();
  },
  "theory-family": family => openTheory({family}),
  "theory-variant": index => {
    const row = state.data.openings[Number(index)];
    return openTheory({family: row.family ?? row.name, variation: row.name, eco: row.eco});
  },
  "theory-game": () => {
    const game = state.game;
    const played = state.step > 0 && state.step <= 24 ? game.positions.slice(1, state.step + 1).map(move => move.uci) : undefined;
    return openTheory({family: game.opening_family, variation: game.opening, eco: game.eco, orientation: game.color}, {path: played});
  },
  "theory-step": cursor => goTheory(state.theory.path, Number(cursor)),
  "theory-rotate": () => {
    const current = state.theory;
    current.orientation = current.orientation === "black" ? "white" : "black";
    saveHistory();
    render();
  },
  "theory-book": value => {
    const study = state.theory;
    const option = matchingOpeningMoves(study).find(move => move.uci === value);
    if (option?.index !== undefined) {
      study.current = option.index;
      return goTheory(study.data.lines[option.index].moves, study.cursor + 1);
    }
    return tryTheoryMove(value);
  },
  "theory-engine": index => {
    const branch = state.theory.engine?.candidates[Number(index)];
    if (branch) return followTheory(branch.line.map(move => move.uci));
  },
  "theory-errors": () => $("theory-mistakes").scrollIntoView({block: "start"}),
  "theory-trap": selectTheoryTrap,
  "theory-trap-line": kind => {
    const {trap, comparison} = state.theory;
    const moves = kind === "good" ? (trap.good?.length ? trap.good : comparison?.alternative ?? []) : trap.reply;
    return goTheory([...trap.moves, ...moves], trap.moves.length + (kind === "root" ? 0 : 1));
  },
  "opening-family": async family => {
    Object.assign(state, {view: "games", opening: null, eco: null, openingFamily: family, offset: 0});
    saveHistory(true);
    await refresh();
  },
  "opening-sort": key => { state.openingSort = nextOpeningSort(state.openingSort, key); saveHistory(); render(); },
  "opening-toggle": key => {
    state.expandedOpenings = state.expandedOpenings.includes(key) ?
      state.expandedOpenings.filter(name => name !== key) : [...state.expandedOpenings, key];
    saveHistory();
    render();
  },
  "clear-opening": async () => {
    Object.assign(state, {opening: null, eco: null, openingFamily: null, offset: 0});
    saveHistory();
    await refresh();
  },
  "archive-date": () => { state.dateFilter = !state.dateFilter; saveHistory(); render(); },
  "clear-dates": async () => {
    Object.assign(state, {dateFrom: "", dateTo: "", offset: 0});
    saveHistory();
    await refresh();
  },
  "archive-order": async () => {
    const orders = {"moves-desc": "moves-asc", "moves-asc": "date-desc"};
    Object.assign(state, {gameOrder: orders[state.gameOrder] ?? "moves-desc", offset: 0});
    saveHistory();
    await refresh();
  },
  page: async value => { state.offset = Math.max(0, state.offset + Number(value)); saveHistory(); await refresh(); },
  game: id => openGame(Number(id)),
  step: value => selectStep(Number(value)),
  "review-nav": direction => state.theory ? navigateTheory(direction) : navigateReview(direction),
  rotate: () => { state.orientation = state.orientation === "white" ? "black" : "white"; saveHistory(); render(); },
  retry: async id => { await api("/games/" + id + "/retry", {}); await openGame(Number(id), {step: state.step, push: false}); },
  back: () => {
    if (history.state?.depth > 0) return history.back();
    return arriveAt(state.theory ? "openings" : state.exercise ? "plan" : "games", false).then(() => saveHistory());
  },
  lesson: value => { state.lesson = value; saveHistory(); render(); },
  example: value => openExample(value, false),
  exercise: value => openExample(value, true),
  "exercise-review": id => openGame(Number(id), {step: state.exercise.ply - 1, reviewPly: state.exercise.ply}),
  hint: () => {
    const e = state.exercise;
    if (e.animating || e.solved) return;
    const reveal = e.hinted;
    Object.assign(e, {cursor: 0, hinted: true, promotion: null});
    render();
    if (reveal) return attempt(e.line[0].uci, true);
  },
  "exercise-step": value => exerciseStep(Number(value)),
  variation: key => showVariation(key),
  "variation-move": value => {
    const [key, index] = value.split(":");
    showVariation(key, Number(index));
  },
  "variation-back": exitVariation,
  "line-move": value => {
    const [ply, key, index] = value.split(":");
    showVariation(key, Number(index), Number(ply));
  },
  "choose-line": value => chooseContinuation(Number(value)),
};

document.addEventListener("click", async event => {
  const courseControl = event.target.closest("[data-course]");
  if (inCourse() && courseControl) {
    course.action(courseControl.dataset.course, courseControl.dataset.value);
    return;
  }
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  if (trigger.matches("a") && ((event.button ?? 0) !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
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
  if (inCourse() && event.target.matches("[data-course-variant]")) {
    course.action("variant", event.target.value);
    return;
  }
  if (event.target.id === "catalog-order") {
    state.catalogOrder = event.target.value;
    state.catalogPage = 0;
    saveHistory();
    updateCatalogResults();
    return;
  }
  if (event.target.dataset.theoryLine !== undefined && event.target.value !== "") {
    chooseTheoryLine(Number(event.target.value)).catch(error => alertMessage(error.message));
    return;
  }
  const filter = event.target.dataset.filter;
  if (!filter) return;
  if (event.target.validity && !event.target.validity.valid) return event.target.reportValidity();
  const proposed = {...state, [filter]: event.target.value};
  if (proposed.dateFrom && proposed.dateTo && proposed.dateFrom > proposed.dateTo) {
    alertMessage("Дата начала позже даты окончания.");
    event.target.value = state[filter];
    return;
  }
  if (proposed.min_moves !== "" && proposed.max_moves !== "" && Number(proposed.min_moves) > Number(proposed.max_moves)) {
    alertMessage("Минимум ходов больше максимума.");
    event.target.value = state[filter];
    return;
  }
  alertMessage();
  state[filter] = proposed[filter];
  state.offset = 0;
  saveHistory();
  refresh();
});

document.addEventListener("input", event => {
  if (event.target.id !== "catalog-search") return;
  state.catalogQuery = event.target.value;
  state.catalogPage = 0;
  saveHistory();
  updateCatalogResults();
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
  if ($("profile-dialog").open || event.altKey || event.metaKey || event.ctrlKey ||
      event.target.closest?.("input, select, textarea, [contenteditable]")) return;
  if (inCourse() && $("endgame-content")?.querySelector("[data-endgame-board]") && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault();
    course.go(course.cursor() + (event.key === "ArrowLeft" ? -1 : 1));
    return;
  }
  if (!state.game && !state.exercise && !state.theory) return;
  if (state.branchChoice && ["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(event.key)) {
    if (event.key === "Enter" && event.target.closest?.("button")) return;
    event.preventDefault();
    const choice = state.branchChoice;
    if (event.key === "Enter") return chooseContinuation(choice.index);
    if (event.key === "Escape") state.branchChoice = null;
    else choice.index = (choice.index + (event.key === "ArrowUp" ? -1 : 1) + choice.options.length) % choice.options.length;
    render();
    return;
  }
  const direction = {ArrowLeft: "previous", ArrowRight: "next"}[event.key];
  if (direction) {
    event.preventDefault();
    if (state.theory) navigateTheory(direction);
    else navigateReview(direction);
  }
});
document.addEventListener("pointerover", event => {
  const hit = event.target.closest("[data-eval-label]");
  if (!hit) return;
  const tip = hit.closest(".eval-chart").querySelector(".eval-tip");
  tip.textContent = hit.dataset.evalLabel;
  tip.hidden = false;
  const chartWidth = tip.parentElement.clientWidth;
  const halfTip = Math.min(tip.offsetWidth, chartWidth) / 2;
  const center = chartWidth * Number(hit.dataset.evalPosition) / 100;
  tip.style.left = Math.max(halfTip, Math.min(center, chartWidth - halfTip)) + "px";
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
  const linkedGame = new URLSearchParams(location.search).get("game");
  if (linkedGame && /^\d+$/.test(linkedGame) && Number(linkedGame) !== saved?.game) {
    state.profileId = profile?.id;
    await openGame(Number(linkedGame), {push: false});
    saveHistory();
    await syncProfile();
  } else if (canRestore(saved)) {
    await restore(saved);
    await syncProfile();
  } else if (location.hash === "#opening-catalog") {
    state.profileId = profile?.id ?? null;
    state.openingMode = "catalog";
    await arriveAt("openings", false);
    saveHistory();
  } else if (location.hash === "#plan") {
    state.profileId = profile?.id ?? null;
    await arriveAt("plan", false);
    saveHistory();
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
