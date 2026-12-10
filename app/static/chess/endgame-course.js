import {drawBoard, updateReviewBoard} from "./board.js?v=10";

const modes = [["main", "Теория"], ["contrast", "Варианты"], ["practice", "Практика"]];
const symbols = ["♚", "♟", "♜", "♞", "♛"];

export function endgameCourse({api, html, isActive, refreshView}) {
  let catalog;
  let catalogRequest;
  let pending;
  let failed;
  let finalPosition;
  let lesson;
  let error = "";
  let chapter = "";
  let variant = 0;
  let mode = "main";
  let ply = 0;
  let hint = false;
  let busy = false;
  let result = "";
  let usedSolution = false;
  let feedback = "";
  let promotion = null;
  let progress = {};
  let resume;
  let version = 0;
  let host;
  let hostKey;

  function controls(label, action, value = "", style = "button outline", attrs = "") {
    return '<button type="button" class="' + style + '" data-course="' + action + '" data-value="' +
      html(value) + '" ' + attrs + ">" + html(label) + "</button>";
  }

  function repaint() {
    if (isActive()) refreshView();
  }

  function remember() {
    try {
      localStorage.setItem("chess-endgames-" + catalog.learner, JSON.stringify({progress, resume}));
    } catch {}
  }

  function loadCatalog() {
    if (catalogRequest || catalog) return;
    error = "";
    catalogRequest = api("/endgames").then(data => {
      catalog = data;
      try {
        const saved = JSON.parse(localStorage.getItem("chess-endgames-" + data.learner));
        progress = saved?.progress ?? {};
        resume = saved?.resume;
      } catch {}
    }).catch(err => { error = err.message; }).finally(() => {
      catalogRequest = null;
      repaint();
    });
  }

  function reset(nextMode) {
    version++;
    mode = nextMode;
    ply = 0;
    hint = false;
    busy = false;
    result = "";
    usedSolution = false;
    finalPosition = null;
    feedback = "";
    promotion = null;
  }

  async function open(id, position = 0, nextMode = "main", step = 0) {
    const scrollToLesson = !lesson || lesson.id !== id;
    reset(nextMode);
    const request = version;
    pending = {id, position, nextMode, step};
    failed = null;
    error = "";
    repaint();
    try {
      const data = await api("/endgames/" + encodeURIComponent(id) + "?variant=" + position);
      if (request !== version) return;
      lesson = data;
      variant = position;
      ply = nextMode === "practice" ? 0 : Math.min(step, line().length - 1);
      saveStep();
    } catch (err) {
      if (request === version) {
        failed = pending;
        error = err.message;
      }
    } finally {
      if (request === version) {
        pending = null;
        repaint();
        if (scrollToLesson && isActive() && !error) document.querySelector(".endgame-player")?.scrollIntoView({block: "start"});
      }
    }
  }

  function saveStep() {
    resume = {id: lesson.id, variant, mode, ply};
    remember();
  }

  function catalogView() {
    const all = catalog.chapters.flatMap(group => group.lessons);
    const count = all.filter(item => progress[item.id]?.includes(0)).length;
    const last = all.find(item => item.id === resume?.id);
    const section = catalog.chapters.find(group => group.id === chapter);
    const next = all.find(item => !progress[item.id]?.includes(0)) ?? all[0];
    const hero = '<section class="endgame-hero"><div><h2>Как играть окончания</h2>' +
      '<p>От мата ладьёй и пешечных гонок до защиты Филидора. Разбери идею на доске, проверь ответ соперника и сыграй сам.</p>' +
      '<div class="toolbar">' +
      controls(last ? "Продолжить · " + last.title : "Начать курс", last ? "resume" : "open", next.id, "button light") +
      '</div></div><div class="endgame-progress"><strong>' + count + ' / ' + all.length + '</strong><span>Уроков в практике</span>' +
      '<progress value="' + count + '" max="' + all.length + '" aria-label="Пройдено уроков"></progress></div></section>';
    const chapters = '<div class="endgame-chapters" aria-label="Главы курса">' + catalog.chapters.map((group, index) =>
      '<button class="endgame-chapter" type="button" data-course="chapter" data-value="' + group.id + '" aria-pressed="' + (chapter === group.id) + '">' +
      '<span class="endgame-symbol" aria-hidden="true">' + symbols[index % symbols.length] + '</span><strong>' + html(group.title) +
      '</strong><span>' + html(group.description) + '</span><small>' + group.lessons.filter(item => progress[item.id]?.includes(0)).length +
      ' / ' + group.lessons.length + '</small></button>').join("") + '</div>';
    const groups = section ? [section] : catalog.chapters;
    return hero + chapters + groups.map(group => '<section class="panel endgame-index"><h3>' + html(group.title) +
      '</h3><ol>' + group.lessons.map(item => '<li><button type="button" data-course="open" data-value="' + item.id +
        '"><span><strong>' + html(item.title) + '</strong><small>' + html(item.goal) + '</small></span><span>' +
        (progress[item.id]?.includes(0) ? "Пройдено ✓" : "Начать ›") + '</span></button></li>').join("") + '</ol></section>').join("");
  }

  function line() {
    return mode === "contrast" ? lesson.contrast : lesson.main;
  }

  function moveList(entries) {
    return '<div class="endgame-notation" aria-label="Ходы линии">' + entries.map((entry, index) =>
      controls(index ? entry.san : "Старт", "step", index, "chip",
        'aria-current="' + (ply === index ? "step" : "false") + '"')).join("") + '</div>';
  }

  function practiceHint(next) {
    const from = next.uci.slice(0, 2);
    const to = next.uci.slice(2, 4);
    const explanation = variant === 0 && ply === 0 ? lesson.hint : next.comment;
    return next.san + " (" + from + " → " + to + "). " + explanation;
  }

  function playerView() {
    const entries = line();
    const entry = finalPosition ?? entries[ply];
    const side = entry.fen.split(" ")[1] === "b" ? "Ход чёрных" : "Ход белых";
    const finished = ply === entries.length - 1;
    const comparing = mode === "contrast" && ply >= lesson.split;
    const phase = mode === "practice" ? (result ? "Готово" : busy ? "Ответ соперника" : "Твой ход") :
      comparing ? "Что меняется" : ply ? "Зачем этот ход" : "План игры";
    const boardControls = mode === "practice" ? "" : moveList(entries) +
      '<div class="endgame-navigation">' +
      controls("‹ Назад", "previous", "", "button outline", ply <= 0 ? "disabled" : "") +
      '<span>Ход ' + ply + ' из ' + (entries.length - 1) + '</span>' +
      controls("Дальше ›", "next", "", "button", finished ? "disabled" : "") + '</div>';
    const practice = '<p>' + html(lesson.goal) + '</p><p class="endgame-feedback" role="status">' +
      html(promotion ? "Выбери фигуру на доске." : feedback || (result ? "Ты прошёл учебную линию." :
        hint ? practiceHint(entries[ply + 1]) : "Сыграй на доске. Ответ соперника появится автоматически.")) + '</p>' +
      '<div class="toolbar">' +
      (!result ? controls(hint ? "Показать ход" : "Подсказка", "hint", "", "button outline", busy || promotion ? "disabled" : "") : "") +
      (result ? controls("Ещё раз", "mode", "practice") : "") +
      (result && variant === 0 ? controls("Зеркальная позиция", "variant", "1") : "") +
      (result && lesson.next ? controls("Следующий урок ›", "open", lesson.next, "button") : "") +
      '</div>';
    const fork = ply === lesson.split - 1 ? '<div class="endgame-fork" aria-label="Варианты хода">' +
      controls("Основная линия · " + lesson.main[lesson.split].san, "branch", "main", "button outline") +
      controls("Для сравнения · " + lesson.contrast[lesson.split].san, "branch", "contrast", "button outline") + '</div>' : "";
    const studyText = !ply ?
      '<p>' + html(variant === 0 ? lesson.rule : lesson.goal) + '</p>' +
        (variant === 0 ? '<details><summary>Как работает приём</summary><p>' + html(lesson.explanation) + '</p></details>' : "") :
      '<p class="endgame-move-explanation"><strong>' + html(entry.san) + '</strong><span>' +
        html(entry.uci.slice(0, 2) + " → " + entry.uci.slice(2, 4)) + '</span></p><p>' + html(entry.comment) + '</p>' +
        (variant === 0 && comparing && !entry.explained ? '<p>' + html(lesson.correction) + '</p>' : "");
    const study = studyText +
      (entry.outcome ? '<p class="endgame-outcome">' + html(entry.outcome) + '</p>' : "") + fork +
      '<div class="toolbar">' +
      (mode === "main" ? controls("Сравнить варианты", "mode", "contrast") : controls("Вернуться к теории", "mode", "main")) +
      controls("Попробовать самому", "mode", "practice", "button") + '</div>';
    const variants = '<label class="endgame-variant">Позиция<select class="control" data-course-variant>' +
      catalog.variants.map((label, index) => '<option value="' + index + '"' + (variant === index ? " selected" : "") +
        '>' + html(label) + '</option>').join("") + '</select></label>';
    return '<section class="endgame-player"><header class="endgame-lesson-head"><div>' +
      controls("‹ К программе", "catalog", "", "button text") + '<p>' + html(lesson.chapter) + '</p><h2>' + html(lesson.title) +
      '</h2></div>' + variants + '</header><div class="endgame-modes" aria-label="Этап урока">' +
      modes.map(([key, label]) => controls(label, "mode", key, "tab", 'aria-pressed="' + (mode === key) + '"')).join("") +
      '</div><div class="endgame-layout"><div class="endgame-board-column"><div class="endgame-board-head"><strong>' + side +
      '</strong><span>' + html(variant === 0 ? "Учебная позиция" : catalog.variants[variant]) + '</span></div>' +
      '<div class="board-spot" data-endgame-board></div>' + boardControls +
      '</div><aside class="endgame-explanation"><h3>' + phase + '</h3>' + (mode === "practice" ? practice : study) +
      '</aside></div></section>';
  }

  function render(container) {
    if (!catalog && !error) loadCatalog();
    const previousHost = host;
    host = null;
    if (error || pending || !catalog || !lesson) {
      previousHost?.chessboard?.destroy();
      container.innerHTML = error ? '<section class="panel"><p role="alert">' + html(error) + '</p>' +
        controls("Повторить", "retry") + (catalog ? controls("К программе", "catalog") : "") + '</section>' :
        pending || !catalog ? '<p class="empty" role="status">Загружаем ' + (pending ? "урок" : "курс") + '…</p>' : catalogView();
      return;
    }
    const savedFocus = container.contains(document.activeElement) ? document.activeElement?.dataset.course : null;
    const savedValue = document.activeElement?.dataset.value;
    container.innerHTML = playerView();
    host = container.querySelector("[data-endgame-board]");
    const key = lesson.id + ":" + variant;
    const entries = line();
    const entry = finalPosition ?? entries[ply];
    const next = entries[ply + 1];
    const options = {orientation: lesson.orientation, highlight: entry.uci,
      arrow: (mode === "main" || mode === "practice" && hint) ? next?.uci : "",
      warningArrow: mode === "contrast" && ply === lesson.split - 1 ? next?.uci : "",
      playable: square => mode === "practice" && !result && !busy && !promotion &&
        Boolean(lesson.main[ply] && Object.keys(lesson.main[ply].legal).some(uci => uci.startsWith(square))),
      promotion,
      move};
    if (previousHost?.chessboard && key === hostKey) {
      host.replaceWith(previousHost);
      host = previousHost;
      updateReviewBoard(host, entry.fen, options);
    } else {
      previousHost?.chessboard?.destroy();
      drawBoard(host, entry.fen, options);
    }
    hostKey = key;
    if (savedFocus) {
      const replacement = [...container.querySelectorAll("[data-course]")].find(item =>
        !item.disabled && item.dataset.course === savedFocus && item.dataset.value === savedValue);
      replacement?.focus({preventScroll: true});
    }
  }

  function finish(text) {
    result = "done";
    feedback = usedSolution ? text + " Повтори упражнение самостоятельно, чтобы зачесть урок." : text;
    if (!usedSolution) progress[lesson.id] = [...new Set([...(progress[lesson.id] ?? []), variant])];
    saveStep();
    repaint();
  }

  async function attempt(uci) {
    if (mode !== "practice" || result || busy) return;
    promotion = null;
    const entries = lesson.main;
    const current = entries[ply];
    const after = current.legal[uci];
    if (!after) {
      feedback = "Эта фигура не может пойти на выбранное поле.";
      repaint();
      return;
    }
    const next = entries[ply + 1];
    const request = version;
    if (uci !== next?.uci) {
      if (after.outcome === "Мат" && entries.at(-1).outcome === "Мат") {
        finalPosition = {uci, ...after};
        ply = entries.length - 1;
        finish("Верно. " + after.san + " ставит мат.");
        return;
      }
      busy = true;
      await window.ChessPieces.animate(host, uci.slice(0, 2), uci.slice(2, 4), {returnToStart: true});
      if (request !== version) return;
      busy = false;
      const comparison = lesson.contrast[lesson.split];
      feedback = after.san + ". " + (ply === lesson.split - 1 && uci === comparison?.uci && variant === 0 ?
        lesson.correction : after.outcome || "Попробуй применить приём из урока. Можно взять подсказку.");
      repaint();
      return;
    }
    hint = false;
    feedback = next.san + " · " + next.comment;
    ply++;
    if (ply === entries.length - 1) {
      finish(next.san + " · " + (next.outcome || "Учебная линия пройдена."));
      return;
    }
    busy = true;
    repaint();
    await new Promise(resolve => setTimeout(resolve, window.ChessPieces.reducedMotion() ? 0 : 380));
    if (request !== version) return;
    busy = false;
    ply++;
    if (ply === entries.length - 1) finish(entries[ply].san + " · Учебная линия пройдена.");
    else {
      feedback = "Ответ соперника — " + entries[ply].san + ". " + entries[ply].comment;
      repaint();
    }
  }

  function move(from, to) {
    if (mode !== "practice" || busy || result || promotion) return;
    const uci = from + to;
    const matching = Object.keys(lesson.main[ply].legal).filter(candidate => candidate.startsWith(uci));
    if (matching.length > 1) {
      promotion = {moves: matching, choose: attempt, cancel: () => { promotion = null; repaint(); }};
      repaint();
    } else {
      attempt(matching[0] ?? uci);
    }
  }

  function go(step) {
    if (!lesson || mode === "practice" || pending) return;
    ply = Math.max(0, Math.min(step, line().length - 1));
    saveStep();
    repaint();
  }

  function release() {
    host?.chessboard?.destroy();
    host = null;
    promotion = null;
  }

  function action(key, value) {
    if (key === "catalog") {
      reset("main");
      pending = null;
      error = "";
      lesson = null;
      repaint();
    } else if (key === "chapter") {
      chapter = chapter === value ? "" : value;
      repaint();
      if (chapter) document.querySelector(".endgame-index")?.scrollIntoView({block: "start"});
    } else if (key === "open") {
      open(value);
    } else if (key === "resume" && resume) {
      open(resume.id, resume.variant, resume.mode, resume.ply);
    } else if (key === "retry") {
      if (pending) return;
      if (failed) open(failed.id, failed.position, failed.nextMode, failed.step);
      else {
        error = "";
        loadCatalog();
        repaint();
      }
    } else if ((key === "mode" || key === "branch") && lesson) {
      reset(value);
      if (key === "branch") ply = lesson.split;
      else if (value === "contrast") ply = lesson.split - 1;
      saveStep();
      repaint();
    } else if (key === "variant" && lesson) {
      open(lesson.id, Number(value), mode);
    } else if (key === "previous" || key === "next" || key === "step") {
      go(key === "step" ? Number(value) : ply + (key === "previous" ? -1 : 1));
    } else if (key === "hint" && !busy && !result && !promotion) {
      if (hint) {
        const next = lesson.main[ply + 1];
        usedSolution = true;
        attempt(next.uci);
        return;
      } else {
        feedback = "";
        hint = true;
      }
      repaint();
    }
  }

  return {render, release, action, go, cursor: () => ply};
}
