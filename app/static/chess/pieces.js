/* Original vector pieces for the standalone preview and dependency-free board. */
(() => {
  "use strict";
  const outlines = {
    p: '<circle cx="22.5" cy="12" r="5.5"/><path d="M18 18h9c0 6 2 10 5 13H13c3-3 5-7 5-13Z"/>',
    n: '<path d="M13 31c1-5 4-8 10-13l-6 3-5-2 4-6 6-3 1-5 4 5c7 3 9 10 8 21ZM18 15h1"/>',
    b: '<path d="M22.5 5c-1 3-8 8-8 14 0 4 3 6 5 7l-3 5h12l-3-5c2-1 5-3 5-7 0-3-2-6-4-8l-5 6"/>',
    r: '<path d="M12 8h5v4h3V8h5v4h3V8h5v10l-4 4 1 9H15l1-9-4-4ZM16 22h13"/>',
    q: '<path d="m10 14 6 17h13l6-17-8 7-4.5-12L18 21Z"/><circle cx="9" cy="12" r="2"/><circle cx="22.5" cy="7" r="2"/><circle cx="36" cy="12" r="2"/>',
    k: '<path d="M22.5 5v11m-4.5-7h9M17 31l-3-7c-4-9 6-12 8.5-5 2.5-7 12.5-4 8.5 5l-3 7Z"/>'
  };
  const names = {p:"пешка",n:"конь",b:"слон",r:"ладья",q:"ферзь",k:"король"};
  function markup(piece) {
    const kind = piece.toLowerCase();
    const light = piece !== kind;
    if (!Object.hasOwn(outlines, kind)) return "";
    const colors = light ? ["#fffbed", "#303b2c"] : ["#314136", "#10261a"];
    return '<svg class="chess-piece" viewBox="0 0 45 45" aria-hidden="true" focusable="false" fill="' +
      colors[0] + '" stroke="' + colors[1] + '" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round">' +
      outlines[kind] + '<path d="M13 31h19l2 5v3H11v-3Z"/><path d="M11 36h23"/>' +
      (light ? "" : '<path stroke="#779185" d="M15 34h15"/>') + '</svg>';
  }

  function reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  async function animate(host, from, to, {returnToStart = false} = {}) {
    if (!host?.isConnected || from === to || reducedMotion() || typeof Element.prototype.animate !== "function") return;
    const selector = /^[a-h][1-8]$/;
    if (!selector.test(from) || !selector.test(to)) return;
    const native = host.chessboard?.context;
    const find = square => native
      ? native.querySelector('rect[data-square="' + square + '"]')
      : host.querySelector('[data-square="' + square + '"], [data-action="square"][data-key="' + square + '"]');
    const source = find(from);
    const destination = find(to);
    const piece = native
      ? native.querySelector('g[data-piece][data-square="' + from + '"]')
      : source?.querySelector(".chess-piece");
    if (!piece || !destination) return;
    const bounds = host.getBoundingClientRect();
    const start = source.getBoundingClientRect();
    const finish = destination.getBoundingClientRect();
    if (!start.width || !finish.width) return;
    const ghost = document.createElement("div");
    ghost.className = "moving-piece";
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.left = start.left - bounds.left + "px";
    ghost.style.top = start.top - bounds.top + "px";
    ghost.style.width = start.width + "px";
    ghost.style.height = start.height + "px";
    if (native) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const use = document.createElementNS(svg.namespaceURI, "use");
      svg.setAttribute("viewBox", "0 0 40 40");
      svg.classList.add("chess-piece", "native-piece");
      use.setAttribute("href", "#" + piece.getAttribute("data-piece"));
      svg.append(use);
      ghost.append(svg);
    } else {
      ghost.append(piece.cloneNode(true));
    }
    const origin = "translate(0px, 0px)";
    const target = "translate(" + (finish.left - start.left) + "px, " + (finish.top - start.top) + "px)";
    const frames = returnToStart
      ? [{transform: origin}, {transform: target, offset: .43}, {transform: target, offset: .57}, {transform: origin}]
      : [{transform: origin}, {transform: target}];
    const visibility = piece.style.visibility;
    piece.style.visibility = "hidden";
    host.append(ghost);
    try {
      await ghost.animate(frames, {
        duration: returnToStart ? 540 : 220, easing: "ease-in-out", fill: "forwards"
      }).finished;
    } catch {
      // A profile change or navigation can remove the board during a transition.
    } finally {
      ghost.remove();
      piece.style.visibility = visibility;
    }
  }
  window.ChessPieces = {
    markup, animate, reducedMotion,
    name(piece) {
      return piece && names[piece.toLowerCase()] ? names[piece.toLowerCase()] + (piece === piece.toLowerCase() ? " чёрных" : " белых") : "";
    }
  };
})();
