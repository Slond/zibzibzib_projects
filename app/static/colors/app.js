const byId = id => document.getElementById(id);

function element(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  if (content !== undefined) node.textContent = content;
  if (tag === 'button') node.type = 'button';
  return node;
}

function colorValue(color, format) {
  const rgb = color.hex.slice(1).match(/../g).map(channel => Number.parseInt(channel, 16));
  switch (format) {
    case 'hex': return color.hex;
    case 'cmyk': return `CMYK(${color.cmyk.join(', ')})`;
    case 'vec3': {
      const channels = rgb.map(channel => {
        const normalized = Number((channel / 255).toFixed(3));
        return Number.isInteger(normalized) ? normalized.toFixed(1) : String(normalized);
      });
      return `vec3(${channels.join(', ')})`;
    }
    default: return `RGB(${rgb.join(', ')})`;
  }
}

function paint(color, className) {
  const swatch = element('span', className);
  swatch.style.backgroundColor = color.hex;
  swatch.setAttribute('aria-hidden', 'true');
  return swatch;
}

const numberLabel = id => `#${String(id).padStart(3, '0')}`;

function start(colors) {
  const byHex = new Map(colors.map(color => [color.hex, color]));
  const palettes = new Map();
  for (const color of colors) {
    for (const id of color.combinations) {
      if (!palettes.has(id)) palettes.set(id, []);
      palettes.get(id).push(color);
    }
  }
  const allIds = [...palettes.keys()].sort((a, b) => a - b);
  const countFilter = byId('count-filter');
  const format = byId('format');
  const previous = byId('previous');
  const next = byId('next');
  const random = byId('random');
  const openJump = byId('open-jump');
  const relatedDialog = byId('related-dialog');
  const indexDialog = byId('index-dialog');
  const jumpDialog = byId('jump-dialog');
  const jumpNumber = byId('jump-number');
  const jumpError = byId('jump-error');
  const search = byId('index-search');
  const indexResults = byId('index-results');
  let matchingIds = allIds;
  let activeId = allIds[0];
  let activeColor = '';
  let relatedColor;
  let indexMode = 'palettes';
  let toastTimeout;

  function updateLocation(mode) {
    const url = new URL(location.href);
    if (activeColor) url.searchParams.set('color', activeColor.slice(1));
    else url.searchParams.delete('color');
    if (countFilter.value) url.searchParams.set('size', countFilter.value);
    else url.searchParams.delete('size');
    url.hash = activeId ? `combination-${activeId}` : '';
    if (url.href === location.href) return;
    if (mode === 'push') history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }

  function filterPalettes(preferredId, mode) {
    const ids = byHex.get(activeColor)?.combinations ?? allIds;
    matchingIds = ids.filter(id => !countFilter.value || palettes.get(id).length === Number(countFilter.value));
    showPalette(matchingIds.includes(preferredId) ? preferredId : matchingIds[0], mode);
  }

  function restoreLocation() {
    const {searchParams, hash} = new URL(location.href);
    const color = `#${searchParams.get('color')?.toLowerCase()}`;
    activeColor = byHex.has(color) ? color : '';
    countFilter.value = searchParams.get('size') ?? '';
    if (countFilter.selectedIndex < 0) countFilter.value = '';
    filterPalettes(Number(hash.match(/^#combination-(\d+)$/)?.[1]));
  }

  function showPalette(id, mode) {
    activeId = id;
    renderPalette();
    if (mode) updateLocation(mode);
  }

  function jumpTo(id) {
    const colorsInPalette = palettes.get(id);
    if (countFilter.value && Number(countFilter.value) !== colorsInPalette.length) countFilter.value = '';
    if (activeColor && !colorsInPalette.some(color => color.hex === activeColor)) activeColor = '';
    filterPalettes(id, 'push');
    openJump.focus();
  }

  function applyColor(color) {
    activeColor = color;
    filterPalettes(activeId, 'push');
    if (indexDialog.open) indexDialog.close();
    if (relatedDialog.open) relatedDialog.close();
    byId('color-filter').focus();
  }

  function notify(message) {
    const toast = byId('toast');
    clearTimeout(toastTimeout);
    toast.textContent = message;
    toastTimeout = setTimeout(() => { toast.textContent = ''; }, 2500);
  }

  async function copyColor(value) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const field = element('textarea', 'clipboard-fallback');
      const focused = document.activeElement;
      field.value = value;
      field.readOnly = true;
      document.body.append(field);
      field.select();
      let copied;
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        field.remove();
        focused?.focus();
      }
      if (!copied) {
        notify(`Буфер обмена недоступен. Значение: ${value}`);
        return;
      }
    }
    notify(`Скопировано: ${value}`);
  }

  function renderPalette() {
    const color = byHex.get(activeColor);
    byId('filter-name').textContent = color?.name ?? 'Все цвета';
    byId('filter-dot').style.background = color?.hex ?? '';
    byId('color-filter').setAttribute('aria-label', `Фильтр по цвету. ${color?.name ?? 'Все цвета'}`);
    byId('clear-color').hidden = !color;

    const position = matchingIds.indexOf(activeId);
    previous.disabled = position <= 0;
    next.disabled = position < 0 || position >= matchingIds.length - 1;
    random.disabled = matchingIds.length < 2;
    byId('palette-content').hidden = position < 0;
    byId('empty-palette').hidden = position >= 0;
    byId('palette-number').textContent = activeId ? numberLabel(activeId) : '—';
    openJump.setAttribute('aria-label', activeId ? `Перейти по номеру. Комбинация ${activeId}` : 'Перейти к комбинации по номеру');
    byId('palette-position').textContent = matchingIds.length === allIds.length
      ? `/ ${allIds.length}`
      : activeId ? `${position + 1} из ${matchingIds.length}` : '';
    if (!activeId) {
      byId('palette-announcement').textContent = 'Нет комбинаций для выбранных фильтров';
      return;
    }

    const palette = palettes.get(activeId);
    const swatches = byId('palette-swatches');
    const entries = byId('color-entries');
    entries.style.setProperty('--swatch-count', palette.length);
    byId('palette-announcement').textContent = `Комбинация ${activeId}. ${palette.map(item => item.name).join(', ')}`;

    swatches.replaceChildren(...palette.map(item => paint(item, 'swatch')));
    entries.replaceChildren(...palette.map(item => {
      const entry = element('li', 'color-entry');
      const heading = element('div', 'color-heading');
      const name = element('span', 'color-name', item.name);
      name.lang = 'en';
      heading.append(paint(item, 'color-dot'), name);
      const value = colorValue(item, format.value);
      const copy = element('button', 'copy-color');
      copy.append(element('code', '', value), element('span', 'copy-icon'));
      copy.setAttribute('aria-label', `Скопировать ${item.name}, ${value}`);
      copy.title = 'Скопировать значение';
      copy.addEventListener('click', () => copyColor(value));
      entry.append(heading, copy);

      const relatedCount = item.combinations.length - 1;
      if (relatedCount) {
        const related = element('button', 'related-link', `Связанные · ${relatedCount}`);
        related.setAttribute('aria-label', `Связанные комбинации для ${item.name} (${relatedCount})`);
        related.setAttribute('aria-haspopup', 'dialog');
        related.addEventListener('click', () => showRelated(item));
        entry.append(related);
      }
      return entry;
    }));
  }

  function paletteGrid(ids, emptyMessage) {
    if (!ids.length) return element('p', 'notice', emptyMessage);
    const grid = element('div', 'palette-grid');
    for (const id of ids) {
      const palette = palettes.get(id);
      const option = element('button', 'palette-option');
      option.dataset.palette = id;
      option.setAttribute('aria-label', `Комбинация ${id}. ${palette.map(color => color.name).join(', ')}`);
      if (id === activeId) option.setAttribute('aria-current', 'true');
      const strip = element('span', 'mini-strip');
      strip.append(...palette.map(color => paint(color, 'swatch')));
      option.append(strip, element('span', 'option-number', numberLabel(id)));
      grid.append(option);
    }
    return grid;
  }

  function renderIndex() {
    const query = search.value.trim().toLowerCase();
    const numeric = query.match(/^#?(\d{1,3})$/);
    const matchesColor = color => color.name.toLowerCase().includes(query) || color.hex.includes(query);
    for (const control of indexDialog.querySelectorAll('[data-index]')) {
      control.setAttribute('aria-pressed', String(control.dataset.index === indexMode));
    }

    if (indexMode === 'palettes') {
      search.placeholder = 'Номер, название или HEX';
      const ids = matchingIds.filter(id => !query || (numeric ? id === Number(numeric[1]) : palettes.get(id).some(matchesColor)));
      indexResults.replaceChildren(paletteGrid(ids, 'Комбинации не найдены.'));
    } else {
      search.placeholder = 'Название цвета или HEX';
      const grid = element('div', 'color-index');
      if (!query) {
        const all = element('button', 'color-option', 'Все цвета');
        all.dataset.color = '';
        if (!activeColor) all.setAttribute('aria-current', 'true');
        grid.append(all);
      }
      for (const color of colors.filter(matchesColor)) {
        const option = element('button', 'color-option');
        option.dataset.color = color.hex;
        if (color.hex === activeColor) option.setAttribute('aria-current', 'true');
        const label = element('span', 'index-color-name', color.name);
        label.lang = 'en';
        option.append(paint(color, 'color-dot'), label, element('small', 'option-number', color.combinations.length));
        grid.append(option);
      }
      indexResults.replaceChildren(grid.childElementCount ? grid : element('p', 'notice', 'Цвета не найдены.'));
    }
    indexResults.scrollTop = 0;
  }

  function openIndex(mode) {
    indexMode = mode;
    search.value = '';
    renderIndex();
    indexDialog.showModal();
  }

  function showRelated(color) {
    relatedColor = color;
    byId('related-name').textContent = color.name;
    byId('related-dot').style.background = color.hex;
    const ids = color.combinations.filter(id => id !== activeId);
    const results = byId('related-results');
    results.replaceChildren(paletteGrid(ids, 'Связанных комбинаций нет.'));
    relatedDialog.showModal();
    results.scrollTop = 0;
  }

  function step(direction) {
    const id = matchingIds[matchingIds.indexOf(activeId) + direction];
    if (activeId && id !== undefined) showPalette(id, 'replace');
  }

  byId('load-status').hidden = true;
  byId('library').hidden = false;
  byId('jump-label').textContent = `Номер от ${allIds[0]} до ${allIds.at(-1)}`;
  restoreLocation();

  addEventListener('popstate', restoreLocation);
  countFilter.addEventListener('change', () => filterPalettes(activeId, 'push'));
  format.addEventListener('change', renderPalette);
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  random.addEventListener('click', () => {
    const choices = matchingIds.filter(id => id !== activeId);
    if (choices.length) showPalette(choices[Math.floor(Math.random() * choices.length)], 'push');
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
    if (document.querySelector('dialog[open]') || event.target.closest('input, select, textarea, [contenteditable]')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });

  byId('open-index').addEventListener('click', () => openIndex('palettes'));
  byId('color-filter').addEventListener('click', () => openIndex('colors'));
  byId('clear-color').addEventListener('click', () => applyColor(''));
  byId('clear-filters').addEventListener('click', () => {
    countFilter.value = '';
    applyColor('');
  });
  indexDialog.addEventListener('click', event => {
    const mode = event.target.closest('[data-index]')?.dataset.index;
    const color = event.target.closest('[data-color]')?.dataset.color;
    if (color !== undefined) applyColor(color);
    if (mode && mode !== indexMode) {
      indexMode = mode;
      search.value = '';
      renderIndex();
    }
  });
  search.addEventListener('input', renderIndex);
  byId('filter-related-color').addEventListener('click', () => applyColor(relatedColor.hex));
  for (const dialog of [indexDialog, relatedDialog]) {
    dialog.addEventListener('click', event => {
      const id = Number(event.target.closest('[data-palette]')?.dataset.palette);
      if (!palettes.has(id)) return;
      dialog.close();
      jumpTo(id);
    });
  }

  openJump.addEventListener('click', () => {
    jumpNumber.value = activeId ?? '';
    jumpError.hidden = true;
    jumpNumber.removeAttribute('aria-invalid');
    jumpDialog.showModal();
    jumpNumber.focus();
    jumpNumber.select();
  });
  byId('jump-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = jumpNumber.value.trim();
    const id = Number(input);
    if (!/^\d{1,3}$/.test(input) || !palettes.has(id)) {
      jumpError.textContent = `Введите целый номер от ${allIds[0]} до ${allIds.at(-1)}.`;
      jumpError.hidden = false;
      jumpNumber.setAttribute('aria-invalid', 'true');
      jumpNumber.focus();
      return;
    }
    jumpDialog.close();
    jumpTo(id);
  });
}

for (const button of document.querySelectorAll('[data-open]')) {
  button.addEventListener('click', () => byId(button.dataset.open).showModal());
}
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

byId('load-status').hidden = false;
try {
  const response = await fetch(byId('color-library').dataset.catalog);
  if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`);
  start(await response.json());
} catch (error) {
  byId('load-status').hidden = false;
  byId('load-status').textContent = 'Не удалось загрузить каталог. Обновите страницу.';
  byId('library').hidden = true;
  console.error(error);
}
