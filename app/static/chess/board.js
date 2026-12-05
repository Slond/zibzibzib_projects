const files = "abcdefgh";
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

export function drawBoard(host, fen, {orientation = "white", highlight = "", arrow = false, badge, playable, move} = {}) {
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
  showBadge(host, orientation, highlight?.slice(2, 4), badge);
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
      host.showMove = (uci, arrow, badge) => {
        board.removeMarkers();
        board.removeArrows();
        showBadge(host, orientation, uci?.slice(2, 4), badge);
        if (!uci) return;
        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        board.addMarker({...MARKER_TYPE.square, class: "move-from"}, from);
        board.addMarker({...MARKER_TYPE.square, class: "move-to"}, to);
        if (arrow) board.addArrow(ARROW_TYPE.success, from, to);
      };
      host.showMove(highlight, arrow, badge);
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
    } catch (error) {
      board?.destroy();
      siteBoard.remove();
      console.warn("Chessboard fallback", error);
    }
  });
}

export function updateReviewBoard(host, fen, options) {
  if (!host?.chessboard || host.dataset.orientation !== options.orientation) return false;
  host.showMove(options.highlight, options.arrow, options.badge);
  if (host.dataset.fen !== fen) {
    host.dataset.fen = fen;
    host.chessboard.setPosition(fen, !window.ChessPieces.reducedMotion());
  }
  return true;
}
