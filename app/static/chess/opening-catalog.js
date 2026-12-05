const pageSize = 20;
const collator = new Intl.Collator("ru", {sensitivity: "base"});
const sorts = [
  ["name", "По алфавиту А–Я"],
  ["name-desc", "По алфавиту Я–А"],
  ["eco", "По коду ECO"],
  ["lines", "По числу вариантов"],
];

function words(value) {
  return value.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function searchOpenings(families, query, order) {
  const terms = words(query);
  const matching = families.flatMap(family => {
    const names = words(family.name + " " + family.label).join(" ");
    const variations = family.variations.filter(line => {
      const search = names + " " + words(line.name + " " + line.eco).join(" ");
      return terms.every(term => search.includes(term));
    });
    return variations.length ? [{...family, matches: variations}] : [];
  });
  const byName = (a, b) => collator.compare(a.label, b.label) || collator.compare(a.name, b.name);
  return matching.sort((a, b) => {
    if (order === "name-desc") return byName(b, a);
    if (order === "eco") return collator.compare(a.matches[0].eco, b.matches[0].eco) || byName(a, b);
    if (order === "lines") return b.matches.length - a.matches.length || byName(a, b);
    return byName(a, b);
  });
}

export function catalogResults(data, {catalogQuery, catalogOrder, catalogPage}, {html, button}) {
  const matches = searchOpenings(data.families, catalogQuery, catalogOrder);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.min(catalogPage, pages - 1);
  if (!matches.length) return '<p class="empty">По этому запросу дебютов нет.</p>';
  const cards = matches.slice(page * pageSize, (page + 1) * pageSize).map(family => {
    const choices = family.matches;
    const narrowed = choices.length !== family.variations.length;
    const open = Boolean(words(catalogQuery).length && (narrowed || matches.length <= 3));
    const codes = [...new Set(choices.map(line => line.eco))];
    const code = codes.length > 3 ? codes[0] + "–" + codes.at(-1) : codes.join(", ");
    const label = family.label === family.name ? "" : '<span class="catalog-native sub">' + html(family.name) + "</span>";
    const familyAction = button("Разобрать", "catalog-study", JSON.stringify({family: family.name}), "button outline");
    const lines = choices.map(line => '<li><span class="catalog-eco">' + html(line.eco) + '</span><span>' +
      html(line.name) + "</span>" + button("Разобрать", "catalog-study",
      JSON.stringify({family: family.name, variation: line.name, eco: line.eco}), "button text") + "</li>").join("");
    return '<article class="catalog-family"><div class="catalog-family-main"><div><h3>' + html(family.label) +
      "</h3>" + label + '</div><span class="catalog-eco">' + html(code) + "</span>" + familyAction +
      "</div><details" + (open ? " open" : "") + "><summary>" + (narrowed ? "Найдено вариантов" : "Варианты") +
      " · " + choices.length + '</summary><ul class="catalog-lines">' + lines + "</ul></details></article>";
  }).join("");
  return '<p class="sub catalog-count" role="status">Дебютов в списке · ' + matches.length +
    '</p><div class="catalog-list">' + cards + "</div>" +
    (pages > 1 ? '<div class="catalog-pages" aria-label="Страницы каталога">' +
      (page > 0 ? button("Назад", "catalog-page", page - 1, "button outline") : "") +
      '<span class="sub">Страница ' + (page + 1) + " из " + pages + "</span>" +
      (page < pages - 1 ? button("Дальше", "catalog-page", page + 1, "button outline") : "") + "</div>" : "");
}

export function openingCatalogView(data, error, state, helpers) {
  const {html, button} = helpers;
  if (!data) {
    return '<section class="panel"><p role="status">' +
      html(error || "Загружаем каталог…") + "</p>" +
      (error ? button("Повторить", "catalog-reload", "", "button outline") : "") + "</section>";
  }
  const status = data.complete ? "" : '<div class="status catalog-status"><span>Пока доступны встроенные линии. Полный каталог загружается на сервере.</span>' +
    button("Проверить загрузку", "catalog-reload", "", "button text") + "</div>";
  return '<section class="panel catalog-panel">' + status + '<div class="catalog-toolbar">' +
    '<label class="catalog-search">Поиск <input class="control" type="search" id="catalog-search" maxlength="100" ' +
    'placeholder="Каро–Канн, Najdorf или B12" value="' + html(state.catalogQuery) + '"></label>' +
    '<label>Сортировка <select class="control" id="catalog-order">' + sorts.map(([value, label]) =>
      '<option value="' + value + '"' + (state.catalogOrder === value ? " selected" : "") + ">" + label + "</option>"
    ).join("") + '</select></label></div><div id="catalog-results">' + catalogResults(data, state, helpers) + "</div></section>";
}
