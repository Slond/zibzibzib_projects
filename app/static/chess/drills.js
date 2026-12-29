import {drawBoard, updateReviewBoard} from "./board.js?v=10";
import {notation} from "./review.js?v=3";

const byId = id => document.getElementById(id);
const board = byId("drill-board");
const form = byId("drill-answer");
const masterForm = byId("drill-master-form");
const feedback = byId("drill-feedback");
const modes = Array.from(document.querySelectorAll("[data-mode]"));
const initialFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const details = {
  master: ["Угадай ход гроссмейстера", "Выбери партию из базы или загрузи свой PGN. Тьютор сыграет ходы партии до остановки, затем сравнит твой ход с ходом из партии и вариантами Stockfish."],
  evaluation: ["Оценка позиции", "Оцени позицию с точки зрения белых и чёрных. После ответа можно посмотреть варианты за сторону, которая ходит."],
  tactics: ["Есть ли здесь тактика?", "Определи, что нужно сделать в позиции, и выбери ход на доске."],
};
const bands = ["Выиграно у чёрных", "Лучше у чёрных", "Равенство", "Лучше у белых", "Выиграно у белых"];
const intents = {attack: "Использовать тактику", defense: "Защититься от угрозы", quiet: "Улучшить позицию"};
const qualities = {strong: "Сильный ход", playable: "Играбельный ход", missed: "Есть вариант сильнее"};
const pieces = {p: "пешка", n: "конь", b: "слон", r: "ладья", q: "ферзь", k: "король"};
const html = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);

let mode = "master";
let session;
let busy = false;
let draft = "";
let promotion;
let ply = 0;
let branch = null;
let branchPly = 0;
let playing = false;
let playback = 0;
let branches = [];
const seen = [];

function csrf() {
  const token = document.cookie.split("; ").find(item => item.startsWith("csrf_token="));
  return token ? {"X-CSRF-Token": decodeURIComponent(token.slice("csrf_token=".length))} : {};
}

async function api(path, payload) {
  const response = await fetch("/chess/api/drills" + path, {
    method: "POST",
    headers: {Accept: "application/json", "Content-Type": "application/json", ...csrf()},
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data.detail === "string" ? data.detail : "Не удалось выполнить запрос.");
  }
  return data;
}

function showError(message = "") {
  const error = byId("drill-error");
  error.textContent = message;
  error.hidden = !message;
}

function rootPly() {
  return session?.ply ?? 0;
}

function atQuestion() {
  return Boolean(session && !session.done && !session.feedback && branch === null && ply === rootPly());
}

function canPlay() {
  return mode !== "evaluation" && atQuestion() && !busy && !playing;
}

function pieceOn(square) {
  const fen = session?.fen ?? initialFen;
  const flattened = fen.split(" ")[0].replaceAll("/", "").replace(/[1-8]/g, digit => ".".repeat(Number(digit)));
  return flattened[(8 - Number(square[1])) * 8 + "abcdefgh".indexOf(square[0])];
}

function playable(square) {
  if (!canPlay() || promotion) return false;
  const piece = pieceOn(square);
  const white = session.fen.split(" ")[1] === "w";
  return piece && piece !== "." && (piece === piece.toUpperCase()) === white;
}

function selectDraft(uci) {
  draft = uci;
  promotion = null;
  showError();
  renderBoard();
  renderAnswer();
}

function chooseMove(from, to) {
  if (!playable(from) || from === to) return;
  const uci = from + to;
  const piece = pieceOn(from);
  if ((piece === "P" && to[1] === "8") || (piece === "p" && to[1] === "1")) {
    promotion = {moves: ["q", "n", "r", "b"].map(type => uci + type), choose: selectDraft,
      cancel: () => { promotion = null; renderBoard(); renderAnswer(); }};
    renderBoard();
    renderAnswer();
    return;
  }
  selectDraft(uci);
}

function selectedPosition() {
  const root = {fen: session?.fen ?? initialFen};
  if (branch !== null) return branches[branch].steps[branchPly - 1] ?? root;
  return session?.positions?.[ply] ?? root;
}

function renderBoard() {
  const position = selectedPosition();
  const orientation = session?.fen.split(" ")[1] === "b" ? "black" : "white";
  const options = {
    orientation, highlight: atQuestion() && draft ? draft : position.uci,
    playable, move: chooseMove, promotion,
  };
  if (!updateReviewBoard(board, position.fen, options)) {
    board.chessboard?.destroy();
    board.chessboard = null;
    drawBoard(board, position.fen, options);
  }
  const navigate = byId("drill-navigation");
  navigate.hidden = !session || (mode !== "master" && branch === null);
  const cursor = branch === null ? ply : branchPly;
  const last = branch === null ? (session?.positions?.length ?? 1) - 1 : branches[branch].steps.length;
  navigate.querySelector('[data-nav="first"]').disabled = cursor === 0;
  navigate.querySelector('[data-nav="previous"]').disabled = cursor === 0;
  navigate.querySelector('[data-nav="next"]').disabled = cursor === last;
  navigate.querySelector('[data-nav="last"]').disabled = cursor === last;
  navigate.querySelector('[data-nav="position"]').disabled = branch === null && cursor === rootPly() && !playing;
}

function formValue(name) {
  return form.querySelector('input[name="' + name + '"]:checked')?.value;
}

function renderAnswer() {
  form.hidden = !session || Boolean(session.done || session.feedback);
  byId("drill-bands").hidden = mode !== "evaluation";
  byId("drill-intents").hidden = mode !== "tactics";
  byId("drill-reasoning").hidden = mode !== "evaluation";
  const active = atQuestion() && !playing;
  const valid = mode === "evaluation" ? formValue("band") !== undefined
    : Boolean(draft) && (mode !== "tactics" || Boolean(formValue("intent")));
  byId("drill-check").disabled = !active || !valid || busy || Boolean(promotion);
  let status = "";
  if (busy) status = session ? "Stockfish считает…" : "Загружаем позицию…";
  else if (playing) status = "Воспроизводим партию…";
  else if (session?.done) status = "Партия завершена.";
  else if (session && !session.feedback) {
    const turn = session.fen.split(" ")[1] === "w" ? "Ход белых" : "Ход чёрных";
    const piece = promotion ? "Выбери фигуру для превращения." : draft
      ? "Твой ход «" + draft.slice(0, 2) + "–" + draft.slice(2, 4) + (draft[4] ? "=" + pieces[draft[4]] : "") + "»."
      : "";
    status = active ? [turn + ".", piece].filter(Boolean).join(" ") : "Вернись к позиции задачи, чтобы ответить.";
  }
  byId("drill-status").textContent = status;
}

function evalText(value) {
  if (value.mate !== null) {
    if (value.mate === 0) return "Мат";
    return (value.mate > 0 ? "+" : "−") + "М" + Math.abs(value.mate);
  }
  const score = value.cp / 100;
  return (score > 0 ? "+" : "") + score.toLocaleString("ru", {minimumFractionDigits: 2, maximumFractionDigits: 2});
}

function moveRow(label, item, index) {
  const score = item.score ? '<span aria-label="Оценка за белых">' + evalText(item.score) + "</span>" : "";
  return '<button type="button" class="button outline drill-branch" data-branch="' + index +
    '" aria-pressed="false"><span>' + html(label) + "</span>" + score +
    "<small>" + item.steps.map(step => html(step.san)).join(" ") + "</small></button>";
}

function explanation(points) {
  const material = points.material === 0 ? "Материал поровну." :
    "Перевес по материалу у " + (points.material > 0 ? "белых" : "чёрных") + " (≈" + Math.abs(points.material) + " пеш.).";
  const idea = {
    capture: "Проверь взятие на " + points.to + " и ответ соперника.",
    check: "Посмотри, к чему ведёт шах с поля " + points.to + ".",
    castle: "Сравни безопасность короля до и после рокировки.",
    promotion: "Проверь, можно ли остановить превращение пешки.",
    placement: "Сравни, что контролирует фигура на " + points.from + " и после перевода на " + points.to + ".",
  };
  return material + " " + (points.check ? "Сторона хода под шахом. " : "") + idea[points.idea];
}

function renderFeedback() {
  const result = session?.feedback;
  feedback.hidden = !result;
  branches = [];
  if (!result) {
    feedback.replaceChildren();
    return;
  }
  const rows = [];
  const add = (label, item) => {
    if (!item) return;
    rows.push(moveRow(label, item, branches.length));
    branches.push(item);
  };
  let overview = "";
  if (mode === "master") {
    overview = '<h3>' + qualities[result.quality] + '</h3><p>' +
      (result.matched ? "Ты сыграл ход из партии." : "В партии был сыгран другой ход.") + "</p>";
    add("Твой ход", result.played);
    add("Ход из партии", result.master);
  } else if (mode === "evaluation") {
    const correct = result.answer_band === result.band;
    overview = "<h3>" + (correct ? "Оценка совпала" : result.near ? "Пограничная оценка" : "Оценка отличается") +
      "</h3><p>Твой ответ — <strong>" + bands[result.answer_band + 2] + "</strong>. По Stockfish — <strong>" +
      bands[result.band + 2] + "</strong>.</p><p>" + html(explanation(result.points)) + "</p>" +
      '<p class="sub">Ориентиры по модулю оценки за белых — до 0,45 равенство, от 0,45 перевес, от 1,80 решающий перевес.</p>';
  } else {
    const correct = result.answer_intent === result.intent;
    overview = "<h3>" + (correct ? "Характер позиции определён верно" : "Здесь требуется другой подход") +
      "</h3><p>Ответ — <strong>" + intents[result.intent] + "</strong>. " + qualities[result.quality] + ".</p>";
    add("Твой ход", result.played);
    if (result.solution) add("Решение задачи", {steps: result.solution});
  }
  result.alternatives.forEach((option, index) => add("Stockfish · вариант " + (index + 1), option));
  feedback.innerHTML = overview + (result.note ? "<p>Твоё обоснование — " + html(result.note) + "</p>" : "") +
    '<div class="drill-branches">' + rows.join("") + "</div>" +
    (result.source ? '<p class="drill-source">Источник · ' + html(result.source) + "</p>" : "");
}

function renderNotation() {
  const element = byId("drill-notation");
  element.hidden = !session?.positions?.length;
  if (element.hidden) return;
  element.innerHTML = notation(session.positions, [], branch === null ? ply : -1, html);
  highlightNotation();
}

function highlightNotation() {
  const list = byId("drill-notation");
  list.querySelector('[aria-current="step"]')?.setAttribute("aria-current", "false");
  if (branch !== null) return;
  const current = list.querySelector('[data-value="' + ply + '"]');
  if (!current) return;
  current.setAttribute("aria-current", "step");
  const scroll = current.closest(".notation-scroll");
  const item = current.getBoundingClientRect();
  const frame = scroll.getBoundingClientRect();
  if (item.top < frame.top) scroll.scrollTop -= frame.top - item.top;
  if (item.bottom > frame.bottom) scroll.scrollTop += item.bottom - frame.bottom;
}

function renderControls() {
  const [title, prompt] = details[mode];
  byId("drill-title").textContent = title;
  byId("drill-instructions").textContent = session ? "" : prompt;
  byId("drill-instructions").hidden = Boolean(session);
  masterForm.hidden = mode !== "master" || Boolean(session);
  masterForm.querySelectorAll("button").forEach(button => button.disabled = busy);
  byId("drill-random").hidden = mode === "master" || Boolean(session);
  byId("drill-random").disabled = busy;
  for (const tab of modes) {
    tab.disabled = busy;
    tab.setAttribute("aria-pressed", String(tab.dataset.mode === mode));
  }
  const info = byId("drill-info");
  info.hidden = mode !== "master" || !session;
  if (!info.hidden) {
    const count = session.done ? "" : " · Позиция " + (session.round + 1) + " из " + session.count;
    info.textContent = session.white + " — " + session.black + (session.event !== "?" ? " · " + session.event : "") + count;
  }
  const next = byId("drill-continue");
  next.hidden = !session?.feedback;
  next.disabled = busy;
  next.textContent = mode === "master" ? "Продолжить партию" : "Следующая позиция";
  const reset = byId("drill-reset");
  reset.hidden = mode !== "master" || !session;
  reset.disabled = busy;
  renderAnswer();
}

function stopPlayback() {
  playing = false;
  playback++;
}

function updateCursor() {
  renderBoard();
  renderAnswer();
  highlightNotation();
  for (const row of feedback.querySelectorAll("[data-branch]")) {
    row.setAttribute("aria-pressed", String(Number(row.dataset.branch) === branch));
  }
}

function navigate(direction) {
  if (!session) return;
  stopPlayback();
  promotion = null;
  if (direction === "position") {
    branch = null;
    ply = rootPly();
  } else {
    const cursor = branch === null ? ply : branchPly;
    const last = branch === null ? (session.positions?.length ?? 1) - 1 : branches[branch].steps.length;
    const to = {first: 0, previous: cursor - 1, next: cursor + 1, last}[direction];
    if (branch === null) ply = Math.max(0, Math.min(to, last));
    else branchPly = Math.max(0, Math.min(to, last));
  }
  updateCursor();
}

async function playTo(stop) {
  if (ply >= stop || window.ChessPieces.reducedMotion()) {
    ply = stop;
    updateCursor();
    return;
  }
  const generation = ++playback;
  playing = true;
  updateCursor();
  while (ply < stop) {
    await new Promise(resolve => setTimeout(resolve, 260));
    if (generation !== playback) return;
    ply++;
    updateCursor();
  }
  playing = false;
  updateCursor();
}

function setSession(value, from = null) {
  stopPlayback();
  session = value;
  draft = "";
  promotion = null;
  branch = null;
  form.reset();
  byId("drill-reasoning").open = false;
  ply = from ?? rootPly();
  renderControls();
  renderFeedback();
  renderNotation();
  if (session && from !== null) playTo(rootPly());
  else updateCursor();
}

async function start(payload) {
  if (busy) return;
  busy = true;
  showError();
  renderControls();
  try {
    const result = await api("", payload);
    const from = result.mode === "master" ? 0 : null;
    if (result.mode !== "master") {
      seen.push(result.fen);
      if (seen.length > 30) seen.shift();
    }
    setSession(result, from);
  } catch (error) {
    showError(error.message);
  } finally {
    busy = false;
    renderControls();
    renderBoard();
  }
}

async function submit(event) {
  event.preventDefault();
  if (busy || !atQuestion() || byId("drill-check").disabled) return;
  const selectedBand = formValue("band");
  const payload = {
    round: session.round, move: draft || null, intent: formValue("intent") ?? null,
    band: selectedBand === undefined ? null : Number(selectedBand), note: byId("drill-note").value,
  };
  showError();
  busy = true;
  renderControls();
  try {
    setSession(await api("/" + session.id + "/answer", payload));
  } catch (error) {
    showError(error.message);
  } finally {
    busy = false;
    renderControls();
    renderBoard();
  }
}

async function advance() {
  if (busy || !session?.feedback) return;
  if (mode !== "master") {
    await start({mode, seen});
    return;
  }
  busy = true;
  showError();
  renderControls();
  try {
    const result = await api("/" + session.id + "/next", {round: session.round});
    setSession(result, session.ply);
  } catch (error) {
    showError(error.message);
  } finally {
    busy = false;
    renderControls();
    renderBoard();
  }
}

for (const tab of modes) {
  tab.addEventListener("click", () => {
    if (mode === tab.dataset.mode || busy) return;
    mode = tab.dataset.mode;
    showError();
    setSession(null);
    if (mode !== "master") start({mode, seen});
  });
}

const gameList = byId("game-list");
const gameQuery = byId("game-query");
let searchTimer;
let searchVersion = 0;
function refreshGames() {
  const version = ++searchVersion;
  clearTimeout(searchTimer);
  gameList.replaceChildren(new Option("Ищу партии…", ""));
  searchTimer = setTimeout(async () => {
    try {
      const response = await fetch("/chess/api/drills/games?q=" + encodeURIComponent(gameQuery.value));
      if (!response.ok) throw new Error();
      const games = await response.json();
      if (version !== searchVersion) return;
      gameList.replaceChildren(...games.map(game => new Option(game.label, game.id)));
      if (!games.length) gameList.add(new Option("Партий не найдено", ""));
    } catch {
      if (version === searchVersion) gameList.replaceChildren(new Option("Ошибка загрузки базы", ""));
    }
  }, 300);
}
gameQuery.addEventListener("input", refreshGames);
refreshGames();

function playGame(id) {
  if (!busy && !session && id !== "") {
    start({mode: "master", game_id: Number(id), side: byId("drill-side").value});
  }
}
masterForm.addEventListener("submit", event => {
  event.preventDefault();
  playGame(gameList.value);
});
byId("game-shuffle").addEventListener("click", () => playGame(0));
byId("upload-game").addEventListener("click", async () => {
  const file = byId("drill-pgn").files[0];
  if (!file || busy) return;
  if (file.size > 720_000) {
    showError("Файл слишком большой. Загрузи PGN одной партии.");
    return;
  }
  try {
    const bytes = await file.arrayBuffer();
    if (mode !== "master" || session || busy) return;
    let pgn;
    try { pgn = new TextDecoder("utf-8", {fatal: true}).decode(bytes); }
    catch { pgn = new TextDecoder("windows-1251").decode(bytes); }
    await start({mode: "master", pgn, side: byId("drill-side").value});
  } catch {
    showError("Не удалось открыть файл PGN.");
  }
});
form.addEventListener("change", renderAnswer);
form.addEventListener("submit", submit);
byId("drill-random").addEventListener("click", () => start({mode, seen}));
byId("drill-continue").addEventListener("click", advance);
byId("drill-reset").addEventListener("click", () => { showError(); setSession(null); });
byId("drill-navigation").addEventListener("click", event => {
  const action = event.target.closest("[data-nav]")?.dataset.nav;
  if (action) navigate(action);
});
byId("drill-notation").addEventListener("click", event => {
  const move = event.target.closest("[data-action=step]");
  if (!move) return;
  stopPlayback();
  promotion = null;
  branch = null;
  ply = Number(move.dataset.value);
  updateCursor();
});
feedback.addEventListener("click", event => {
  const button = event.target.closest("[data-branch]");
  if (!button) return;
  branch = Number(button.dataset.branch);
  branchPly = 1;
  updateCursor();
});
document.addEventListener("keydown", event => {
  if (!session || (mode !== "master" && branch === null) || promotion ||
      event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.("input, select, textarea")) return;
  const action = {ArrowLeft: "previous", ArrowRight: "next", Home: "first", End: "last"}[event.key];
  if (action) {
    event.preventDefault();
    navigate(action);
  }
});

setSession(null);
