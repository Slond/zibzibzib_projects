import {drawBoard, updateReviewBoard} from "./board.js?v=10";
import {notation} from "./review.js?v=3";

const byId = id => document.getElementById(id);
const form = byId("puzzle-form");
const board = byId("puzzle-board");
const coach = byId("puzzle-coach");
const reviewDialog = byId("puzzle-review");
const reviewBoard = byId("puzzle-review-board");
const reviewMoves = byId("puzzle-review-moves");
const formatter = new Intl.NumberFormat("ru-RU");
const initial = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const text = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[char]);
const delay = () => new Promise(resolve => setTimeout(resolve, window.ChessPieces.reducedMotion() ? 0 : 320));
let session;
let puzzle;
let lastSeries = [];
let index = 0;
let results = [];
let entry;
let step;
let busy = false;
let helped = false;
let hint = "";
let promotion;
let feedback = "";
let complete = false;
let over = false;
let hasSourceGame = false;
let startRequest;
let rating;
let change = "";
let review;
let reviewStep;
let reviewRequest;

async function request(path, body, signal) {
  const options = {headers: {Accept: "application/json"}, signal};
  if (body !== undefined) {
    options.method = "POST";
    options.headers["Content-Type"] = "application/json";
    const token = document.cookie.split("; ").find(item => item.startsWith("csrf_token="));
    if (token) options.headers["X-CSRF-Token"] = decodeURIComponent(token.split("=").slice(1).join("="));
    options.body = JSON.stringify(body);
  }
  const response = await fetch("/chess/api/puzzles" + path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Не удалось загрузить задачу.");
  return data;
}

function showError(error) {
  byId("puzzle-error").textContent = error?.message || "";
  byId("puzzle-error").hidden = !error;
}

function button(label, action, secondary = true, disabled = false) {
  return '<button type="button" class="button' + (secondary ? ' outline' : '') + '" data-puzzle="' + action + '"' +
    (disabled ? " disabled" : "") + ">" + text(label) + "</button>";
}

function renderRating() {
  if (!rating) return;
  byId("puzzle-rating-value").textContent = formatter.format(rating.rating);
  const remaining = rating.target - rating.calibration;
  byId("puzzle-calibration-progress").textContent = remaining
    ? "Калибровка · " + rating.calibration + " из " + rating.target : "Калибровка завершена";
  byId("puzzle-calibrate").hidden = !remaining;
}

function renderCoach() {
  if (!session || !puzzle) {
    coach.innerHTML = '<h2>' + (busy ? "Загружаем серию" : "Начни с любой темы") + '</h2><p>Выбери сложность и число задач. Ответ соперника появится на доске автоматически.</p>';
    return;
  }
  const solved = results.filter(value => value === "clean" || value === "assisted").length;
  const firstTry = results.filter(value => value === "clean").length;
  const track = '<ol class="puzzle-track" aria-label="Прогресс серии">' + session.ids.map((_, i) =>
    '<li' + (!over && i === index ? ' aria-current="step"' : "") + ' data-result="' + (results[i] || "") + '" aria-label="' +
    (i + 1) + ": " + ({clean:"решена с первой попытки", assisted:"решена с подсказкой или после ошибки", missed:"пропущена"}[results[i]] ?? "ожидает решения") +
    '"></li>').join("") + '</ol>';
  if (over) {
    coach.innerHTML = '<h2>Серия завершена</h2>' + track + '<p>Решено <strong>' + solved + ' из ' + session.ids.length +
      '</strong>. С первой попытки — <strong>' + firstTry + '</strong>.</p><div class="puzzle-actions">' +
      button("Новая серия", "restart", false) + "</div>";
    return;
  }
  const title = complete ? "Задача " + (index + 1) + " завершена" : puzzle.orientation === "white" ? "Ход белых" : "Ход чёрных";
  coach.innerHTML = '<div class="puzzle-meta"><span>Задача ' + (index + 1) + ' из ' + session.ids.length +
    '</span><span>Сложность ' + puzzle.rating + '</span></div>' + track + '<h2>' + title + '</h2><p class="puzzle-feedback" role="status">' +
    text(promotion ? "Выбери фигуру на доске." : feedback || "Найди сильнейший ход.") + "</p>" +
    (change ? '<p class="puzzle-rating-change">' + text(change) + '</p>' : '') +
    (complete ? '<div class="puzzle-meta">' + puzzle.topics.map(topic => '<span>' + text(topic) + '</span>').join("") + '</div>' : '') +
    '<div class="puzzle-actions">' +
    (complete ? button(index === session.ids.length - 1 ? "Результат серии" : "Следующая задача", "next", false) +
      (hasSourceGame ? button("Разобрать партию", "review") : "") :
      button(hint ? "Сыграть следующий ход" : "Подсказка", "hint", true, busy || Boolean(promotion)) +
      button("Показать решение", "reveal", true, busy || Boolean(promotion)) + button("Пропустить", "skip", true, busy || Boolean(promotion))) +
    "</div>";
}

function piece(square) {
  const parts = (entry?.fen || initial).split(" ")[0].replaceAll("/", "").replace(/[1-8]/g, num => ".".repeat(Number(num)));
  return parts[(8 - Number(square[1])) * 8 + "abcdefgh".indexOf(square[0])];
}

const hintPieceNames = {
  p: "пешку",
  n: "коня",
  b: "слона",
  r: "ладью",
  q: "ферзя",
  k: "короля",
};

function playable(square) {
  const symbol = piece(square);
  return Boolean(puzzle && !busy && !promotion && !complete && !over && symbol && symbol !== "." &&
    (symbol === symbol.toUpperCase()) === (puzzle.orientation === "white"));
}

function renderBoard() {
  const fen = entry?.fen ?? initial;
  const options = {orientation: puzzle?.orientation ?? "white", highlight: entry?.uci, hint, promotion, playable, move};
  if (!updateReviewBoard(board, fen, options)) {
    board.chessboard?.destroy();
    board.chessboard = null;
    drawBoard(board, fen, options);
  }
}

function render() {
  renderCoach();
  renderBoard();
}

function move(from, to) {
  if (!playable(from)) return;
  const uci = from + to;
  const symbol = piece(from);
  const captured = piece(to);
  const distance = Math.abs(from.charCodeAt(0) - to.charCodeAt(0));
  const pawnPath = distance === 0 ? captured === "." :
    distance === 1 && captured !== "." && (symbol === symbol.toUpperCase()) !== (captured === captured.toUpperCase());
  if (pawnPath && (symbol === "P" && from[1] === "7" && to[1] === "8" || symbol === "p" && from[1] === "2" && to[1] === "1")) {
    promotion = {moves: ["q", "n", "r", "b"].map(type => uci + type), choose: performMove,
      cancel: () => { promotion = null; render(); }};
    render();
  } else {
    performMove(uci);
  }
}

async function performMove(uci) {
  await perform("move", uci);
}

async function perform(action, uci) {
  if (!puzzle || busy || complete) return;
  const active = session;
  const identity = puzzle.id;
  promotion = null;
  busy = true;
  showError();
  renderCoach();

  try {
    const data = await request("/" + identity + "/action", {step, action, move: uci, attempt: puzzle.attempt});
    if (active !== session || puzzle?.id !== identity) return;
    if (data.profile) {
      rating = data.profile;
      change = data.rated
        ? "Рейтинг " + (data.delta > 0 ? "+" : "") + data.delta : "Повторная задача · рейтинг без изменений";
      renderRating();
    }
    if (action === "skip") {
      feedback = "Задача пропущена.";
      finish("missed", data.game_url);
    } else if (action === "hint" && data.square) {
      helped = true;
      hint = data.square;
      const name = hintPieceNames[piece(hint)?.toLowerCase()];
      feedback = name ? `Посмотри на ${name} на ${hint}.` : `Посмотри на поле ${hint}.`;
    } else if (action === "reveal") {
      hint = "";
      feedback = "Решение · " + data.solution.map(move => move.san).join(" ");
      renderCoach();
      for (const solutionMove of data.solution) {
        entry = solutionMove;
        renderBoard();
        await delay();
        if (active !== session || puzzle?.id !== identity) return;
      }
      finish("missed", data.game_url);
    } else if (data.status === "correct") {
      helped = helped || Boolean(data.shown);
      hint = "";
      entry = data.position;
      feedback = data.done ? (helped ? "Решена с подсказкой или после ошибки." : "Решена с первой попытки.") : "Верно. Ход соперника.";
      render();
      if (data.reply) {
        await delay();
        if (active !== session || puzzle?.id !== identity) return;
        entry = data.reply;
        step++;
        feedback = (data.shown ? "Показан ход " + data.position.san + ". " : "") +
          "Ответ соперника — " + data.reply.san + ". Твой ход.";
      } else {
        finish(helped ? "assisted" : "clean", data.game_url);
      }
    } else {
      if (data.status === "wrong") {
        helped = true;
        await window.ChessPieces.animate(board, uci.slice(0, 2), uci.slice(2, 4), {returnToStart: true});
      }
      if (active !== session || puzzle?.id !== identity) return;
      feedback = data.status === "illegal" ? "Такой ход невозможен." : "Ход легальный, но комбинация не получается. Попробуй ещё.";
    }
  } catch (error) {
    if (active === session) showError(error);
  } finally {
    if (active === session && puzzle?.id === identity) {
      busy = false;
      render();
    }
  }
}

function finish(result, game) {
  results[index] = result;
  complete = true;
  hasSourceGame = Boolean(game);
}

function showReviewStep(ply) {
  const last = review.positions.length - 1;
  reviewStep = Math.max(0, Math.min(ply, last));
  const entry = review.positions[reviewStep];
  const options = {orientation: review.orientation, highlight: entry.uci};
  if (!updateReviewBoard(reviewBoard, entry.fen, options)) {
    drawBoard(reviewBoard, entry.fen, options);
  }

  const previous = reviewMoves.querySelector('[aria-current="step"]');
  previous?.setAttribute("aria-current", "false");
  const current = reviewMoves.querySelector('[data-value="' + reviewStep + '"]');
  if (current) {
    current.setAttribute("aria-current", "step");
    const scroll = current.closest(".notation-scroll");
    const row = current.getBoundingClientRect();
    const viewport = scroll.getBoundingClientRect();
    if (row.top < viewport.top) scroll.scrollTop -= viewport.top - row.top;
    if (row.bottom > viewport.bottom) scroll.scrollTop += row.bottom - viewport.bottom;
  }
  const disabled = {
    first: reviewStep === 0, previous: reviewStep === 0,
    next: reviewStep === last, last: reviewStep === last, puzzle: review.step === null,
  };
  for (const control of reviewDialog.querySelectorAll("[data-review-step]")) {
    control.disabled = disabled[control.dataset.reviewStep];
  }
}

async function loadReview() {
  if (reviewRequest) return;
  const status = byId("puzzle-review-status");
  const body = byId("puzzle-review-body");
  const retry = byId("puzzle-review-retry");
  const controller = new AbortController();
  reviewRequest = controller;
  body.hidden = true;
  if (document.activeElement === retry) reviewDialog.querySelector("[autofocus]").focus();
  retry.hidden = true;
  status.textContent = "Загружаем ходы партии…";
  status.hidden = false;
  try {
    const data = await request("/" + puzzle.id + "/game", undefined, controller.signal);
    if (!reviewDialog.open || reviewRequest !== controller) return;
    review = data;
    const result = review.result === "*" ? "" : " · " + review.result;
    byId("puzzle-review-players").textContent = review.white + " — " + review.black + result;
    reviewMoves.innerHTML = notation(review.positions, [], review.step ?? 0, text);
    body.hidden = false;
    status.hidden = review.step !== null;
    status.textContent = review.step === null ? "Позиция задачи не найдена. Открыто начало партии." : "";
    showReviewStep(review.step ?? 0);
  } catch (error) {
    if (controller.signal.aborted || !reviewDialog.open) return;
    status.textContent = error.message;
    retry.hidden = false;
  } finally {
    if (reviewRequest === controller) reviewRequest = null;
  }
}

function navigateReview(direction) {
  if (!review) return;
  const target = {
    first: 0, previous: reviewStep - 1, next: reviewStep + 1,
    last: review.positions.length - 1, puzzle: review.step,
  }[direction];
  if (target !== null) showReviewStep(target);
}

async function loadPuzzle(current) {
  busy = true;
  complete = false;
  hint = "";
  hasSourceGame = false;
  promotion = null;
  feedback = "";
  helped = false;
  change = "";
  step = 0;
  puzzle = null;
  renderCoach();
  try {
    const item = await request("/" + current.ids[index] + "/start", {});
    if (current !== session) return;
    puzzle = item;
    entry = {fen: item.initial_fen};
    renderBoard();
    await delay();
    if (current !== session) return;
    entry = item.position;
    feedback = "Последний ход соперника — " + entry.san + ". Найди ответ.";
  } catch (error) {
    if (current === session) {
      showError(error);
      session = null;
    }
  } finally {
    if (current === session || !session) {
      busy = false;
      render();
    }
  }
}

async function startSeries(calibration = false) {
  if (startRequest) return;
  showError();
  byId("puzzle-start").disabled = true;
  byId("puzzle-calibrate").disabled = true;
  const fields = new FormData(form);
  const query = {theme: fields.get("theme"), level: fields.get("level"), size: Number(fields.get("size")), exclude: lastSeries};
  startRequest = true;
  try {
    let {ids} = await request("/series", {...query, calibration});
    if (!calibration && ids.length < query.size && lastSeries.length) {
      const extra = await request("/series", {...query, exclude: ids});
      ids = [...ids, ...extra.ids].slice(0, query.size);
    }
    if (!ids.length) throw new Error("В этой теме нет задач такой сложности. Попробуй другой диапазон.");
    lastSeries = [...new Set([...lastSeries, ...ids])].slice(-150);
    index = 0;
    results = [];
    over = false;
    session = {ids};
    if (!calibration && ids.length < query.size) showError("По этим параметрам доступно " + ids.length + " задач.");
    await loadPuzzle(session);
  } catch (error) {
    showError(error);
  } finally {
    startRequest = false;
    byId("puzzle-start").disabled = false;
    byId("puzzle-calibrate").disabled = false;
  }
}

async function initialize() {
  render();
  try {
    const [catalog, initialRating] = await Promise.all([request(""), request("/rating")]);
    rating = initialRating;
    renderRating();
    const theme = byId("puzzle-theme");
    for (const {label, topics} of catalog.groups) {
      if (!topics.length) continue;
      const group = document.createElement("optgroup");
      group.label = label;
      for (const topic of topics) group.append(new Option(topic.label + " · " + formatter.format(topic.count), topic.id));
      theme.append(group);
    }
    const level = byId("puzzle-level");
    level.append(new Option("Мой уровень", "personal"));
    for (const item of catalog.levels) level.append(new Option(item.label, item.id));
    byId("puzzle-total").textContent = formatter.format(catalog.total) + " задач из партий Lichess";
    for (const element of [theme, level, byId("puzzle-start")]) element.disabled = false;
  } catch (error) {
    byId("puzzle-total").textContent = "Каталог задач недоступен";
    showError(error);
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  startSeries();
});
byId("puzzle-calibrate").addEventListener("click", () => startSeries(true));
coach.addEventListener("click", event => {
  const action = event.target.closest("[data-puzzle]")?.dataset.puzzle;
  if (action === "restart") startSeries();
  else if (action === "skip" && puzzle && !busy && !complete) {
    perform("skip");
  } else if (action === "next" && session && complete && !over) {
    if (index + 1 < session.ids.length) {
      index++;
      loadPuzzle(session);
    } else {
      over = true;
      renderCoach();
    }
  } else if (action === "hint" || action === "reveal") {
    perform(action);
  } else if (action === "review" && complete && hasSourceGame) {
    reviewDialog.showModal();
    loadReview();
  }
});

reviewDialog.addEventListener("click", event => {
  const control = event.target.closest("[data-review-step]");
  if (control) navigateReview(control.dataset.reviewStep);
  const move = event.target.closest("[data-action=step]");
  if (move && review) showReviewStep(Number(move.dataset.value));
});
document.addEventListener("keydown", event => {
  const direction = {ArrowLeft: "previous", ArrowRight: "next", Home: "first", End: "last"}[event.key];
  if (!direction || !reviewDialog.open || !review || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  navigateReview(direction);
});
reviewDialog.addEventListener("close", () => {
  reviewRequest?.abort();
  reviewRequest = null;
  review = null;
  reviewBoard.chessboard?.destroy();
  reviewBoard.chessboard = null;
  reviewBoard.replaceChildren();
});
byId("puzzle-review-retry").addEventListener("click", loadReview);

initialize();
