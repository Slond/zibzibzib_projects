const files = "abcdefgh";
const promotionPieces = {q: "Ферзь", n: "Конь", r: "Ладья", b: "Слон"};
let cmLoad;
const vendor = new URL("./vendor/cm-chessboard/", import.meta.url).href;
if (document.body.dataset.cmBoard === "true") {
  cmLoad = Promise.all([
    import("./vendor/cm-chessboard/src/Chessboard.js"),
    import("./vendor/cm-chessboard/src/extensions/markers/Markers.js"),
    import("./vendor/cm-chessboard/src/extensions/arrows/Arrows.js")
  ]).catch(() => null);
}

function squareNames(fen) {
  const expanded = fen.split(" ")[0].replaceAll("/", "").replace(/[1-8]/g, digit => ".".repeat(Number(digit)));
  return Array.from(expanded, (piece, i) => ({piece, name: files[i % 8] + (8 - Math.floor(i / 8))}));
}

function showBadge(host, orientation, square, symbol) {
  host.querySelector(".board-grade")?.remove();
  if (!symbol || !square) return;
  const file = files.indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  const badge = document.createElement("span");
  badge.className = "board-grade";
  badge.textContent = symbol;
  badge.dataset.symbol = symbol;
  badge.setAttribute("aria-hidden", "true");
  badge.style.left = ((orientation === "black" ? 7 - file : file) + .9) * 12.5 + "%";
  badge.style.top = ((orientation === "black" ? rank : 7 - rank) + .12) * 12.5 + "%";
  host.append(badge);
}

function markPromotionOrigin(host, square) {
  host.querySelectorAll(".promotion-origin").forEach(piece => piece.classList.remove("promotion-origin"));
  if (square) {
    const source = '[data-square="' + square + '"]';
    host.querySelectorAll(".tile-square" + source + " .chess-piece, g[data-piece]" + source)
      .forEach(piece => piece.classList.add("promotion-origin"));
  }
}

function showPromotion(host, fen, orientation, promotion) {
  const previous = host.querySelector(".board-promotion");
  if (!previous && !promotion) return;
  const key = promotion?.moves.join(" ");
  if (key && previous?.dataset.moves === key) {
    if (!previous.contains(document.activeElement)) previous.querySelector("button").focus({preventScroll: true});
    return;
  }
  previous?.remove();
  markPromotionOrigin(host);
  if (!key) return;

  const [first] = promotion.moves;
  const from = first.slice(0, 2);
  const to = first.slice(2, 4);
  const file = files.indexOf(to[0]);
  const top = to[1] === (orientation === "white" ? "8" : "1");
  const white = fen.split(" ")[1] === "w";
  const layer = document.createElement("div");
  layer.className = "board-promotion";
  layer.dataset.moves = key;
  layer.dataset.from = from;
  const panel = document.createElement("div");
  panel.className = "promotion-panel " + (top ? "promotion-top" : "promotion-bottom");
  panel.style.left = (orientation === "white" ? file : 7 - file) * 12.5 + "%";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Превращение пешки на " + to);
  layer.append(panel);
  host.append(layer);
  markPromotionOrigin(host, from);

  function close(callback) {
    if (!layer.isConnected) return;
    showPromotion(host, fen, orientation);
    host.tabIndex = -1;
    host.focus({preventScroll: true});
    callback();
  }

  function option(label, markup, select, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = markup;
    button.addEventListener("click", () => close(select));
    panel.append(button);
  }

  for (const [kind, name] of Object.entries(promotionPieces)) {
    const uci = promotion.moves.find(move => move[4] === kind);
    if (!uci) continue;
    const icon = cmLoad ?
      '<svg class="chess-piece" viewBox="0 0 40 40" aria-hidden="true"><use href="' +
      vendor + 'assets/pieces/standard.svg#' + (white ? "w" : "b") + kind + '"></use></svg>' :
      window.ChessPieces.markup(white ? kind.toUpperCase() : kind);
    option(name, icon, () => promotion.choose(uci), "promotion-piece");
  }
  option("Отменить превращение", '<span aria-hidden="true">×</span>', promotion.cancel, "promotion-cancel");
  layer.addEventListener("click", event => {
    if (event.target === layer) close(promotion.cancel);
  });
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(promotion.cancel);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const buttons = [...panel.querySelectorAll("button")];
      const direction = (event.key === "ArrowDown" ? 1 : -1) * (top ? 1 : -1);
      buttons[(buttons.indexOf(event.target) + direction + buttons.length) % buttons.length].focus();
    }
  });
  panel.querySelector("button").focus({preventScroll: true});
}

export function drawBoard(host, fen, {orientation = "white", highlight = "", arrow = "", warningArrow = "", badge, hint, playable, move, promotion} = {}) {
  const squares = squareNames(fen);
  if (orientation === "black") squares.reverse();
  const keyboardBoard = document.createElement("div");
  keyboardBoard.className = "tile-board";
  keyboardBoard.setAttribute("aria-label", "Шахматная доска");
  let origin = null;
  for (const [index, {piece, name}] of squares.entries()) {
    const rank = Math.floor(index / 8);
    const file = index % 8;
    const cell = document.createElement(playable ? "button" : "div");
    cell.className = "tile-square" + ((rank + file) % 2 ? " dark" : "");
    if (highlight?.slice(0, 2) === name) cell.classList.add("move-from");
    if (highlight?.slice(2, 4) === name) cell.classList.add("move-to");
    if (hint === name) cell.classList.add("hint-square");
    if (playable) {
      cell.type = "button";
      cell.dataset.square = name;
      cell.setAttribute("aria-label", [name, window.ChessPieces.name(piece)].filter(Boolean).join(", "));
      cell.addEventListener("click", () => {
        if (origin === name) {
          cell.classList.remove("selected");
          origin = null;
        } else if (origin === null) {
          if (!playable(name)) return;
          origin = name;
          cell.classList.add("selected");
        } else {
          move(origin, name);
          keyboardBoard.querySelector(".selected")?.classList.remove("selected");
          origin = null;
        }
      });
    }
    cell.innerHTML = (file === 0 ? '<span class="coord" aria-hidden="true">' + name[1] + "</span>" : "") +
      (rank === 7 ? '<span class="coord file" aria-hidden="true">' + name[0] + "</span>" : "") +
      window.ChessPieces.markup(piece);
    keyboardBoard.append(cell);
  }
  host.replaceChildren(keyboardBoard);
  for (const [uci, kind] of [[warningArrow, "danger"], [arrow, "success"]]) {
    if (!uci) continue;
    const coords = square => {
      const i = squares.findIndex(item => item.name === square);
      return [i % 8 + .5, Math.floor(i / 8) + .5];
    };
    const [x1, y1] = coords(uci.slice(0, 2));
    const [x2, y2] = coords(uci.slice(2, 4));
    const tipId = "fallback-arrow-tip-" + kind;
    keyboardBoard.insertAdjacentHTML("beforeend", '<svg class="board-arrow board-arrow-' + kind + '" viewBox="0 0 8 8" aria-hidden="true">' +
      '<defs><marker id="' + tipId + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto">' +
      '<path d="M 0 0 L 10 5 L 0 10 Z" fill="currentColor"/></marker></defs>' +
      '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 +
      '" stroke="currentColor" stroke-width=".16" marker-end="url(#' + tipId + ')"/></svg>');
  }
  showBadge(host, orientation, highlight?.slice(2, 4), badge);
  showPromotion(host, fen, orientation, promotion);
  if (!cmLoad) return;
  cmLoad.then(modules => {
    if (!modules || !host.isConnected || !host.contains(keyboardBoard)) return;
    const [cm, {Markers, MARKER_TYPE}, {Arrows, ARROW_TYPE}] = modules;
    const siteBoard = document.createElement("div");
    siteBoard.className = "cm-holder";
    siteBoard.setAttribute("role", "img");
    siteBoard.setAttribute("aria-label", "Шахматная доска");
    host.append(siteBoard);
    let board;
    try {
      board = new cm.Chessboard(siteBoard, {
        position: fen,
        orientation: orientation === "black" ? cm.COLOR.black : cm.COLOR.white,
        assetsUrl: vendor + "assets/",
        style: {cssClass: "green", animationDuration: window.ChessPieces.reducedMotion() ? 0 : 250,
          pieces: {file: "pieces/standard.svg", tileSize: 40}},
        extensions: [{class: Markers}, {class: Arrows}]
      });
      host.showMove = (uci, arrow, badge, warningArrow, hint) => {
        board.removeMarkers();
        board.removeArrows();
        showBadge(host, orientation, uci?.slice(2, 4), badge);
        if (uci) {
          board.addMarker({...MARKER_TYPE.square, class: "move-from"}, uci.slice(0, 2));
          board.addMarker({...MARKER_TYPE.square, class: "move-to"}, uci.slice(2, 4));
        }
        if (hint) board.addMarker({...MARKER_TYPE.square, class: "hint-square"}, hint);
        if (warningArrow) board.addArrow(ARROW_TYPE.danger, warningArrow.slice(0, 2), warningArrow.slice(2, 4));
        if (arrow) board.addArrow(ARROW_TYPE.success, arrow.slice(0, 2), arrow.slice(2, 4));
      };
      host.showMove(highlight, arrow, badge, warningArrow, hint);
      host.dataset.fen = fen;
      host.dataset.orientation = orientation;
      if (playable) {
        board.enableMoveInput(event => {
          if (event.type === cm.INPUT_EVENT_TYPE.moveInputStarted) return playable(event.squareFrom);
          if (event.type === cm.INPUT_EVENT_TYPE.validateMoveInput) {
            // The caller applies the full FEN after move validation, including castling or promotion.
            setTimeout(() => move(event.squareFrom, event.squareTo), 0);
            return false;
          }
        });
      }
      keyboardBoard.hidden = true;
      host.chessboard = board;
      const promoting = host.querySelector(".board-promotion");
      if (promoting) markPromotionOrigin(host, promoting.dataset.from);
    } catch (error) {
      board?.destroy();
      siteBoard.remove();
      console.warn("Chessboard fallback", error);
    }
  });
}

export function updateReviewBoard(host, fen, options) {
  if (!host?.chessboard || host.dataset.orientation !== options.orientation) return false;
  host.showMove(options.highlight, options.arrow, options.badge, options.warningArrow, options.hint);
  if (host.dataset.fen !== fen) {
    host.dataset.fen = fen;
    host.chessboard.setPosition(fen, !window.ChessPieces.reducedMotion());
  }
  showPromotion(host, fen, options.orientation, options.promotion);
  return true;
}
