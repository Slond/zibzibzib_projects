const columns = ["name", "total", "win", "draw", "loss", "percent"];

export function nextOpeningSort(current, key) {
  if (!columns.includes(key)) return current;
  if (current?.key !== key) return {key, direction: key === "name" ? 1 : -1};
  const initial = key === "name" ? 1 : -1;
  return current.direction === initial ? {key, direction: -initial} : null;
}

export function openingGroups(openings, color) {
  const grouped = new Map();
  for (const [index, item] of openings.entries()) {
    const slice = color === "all" ? item.results : item.colors[color];
    if (!slice) continue;
    const family = item.family ?? item.name;
    const key = family.toLowerCase();
    if (!grouped.has(key)) grouped.set(key, {name: family, slice: {}, variants: []});
    const group = grouped.get(key);
    group.variants.push({...item, name: item.name, index, slice});
    for (const [result, count] of Object.entries(slice)) {
      group.slice[result] = (group.slice[result] ?? 0) + count;
    }
  }
  return [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function openingValue(row, key) {
  const {win = 0, draw = 0, loss = 0} = row.slice;
  if (key === "total") return Object.values(row.slice).reduce((a, b) => a + b, 0);
  if (key === "percent") return win + draw + loss ? win / (win + draw + loss) : -1;
  return row.slice[key] ?? 0;
}

export function orderedOpenings(rows, sort) {
  if (!sort) return rows;
  return [...rows].sort((a, b) => {
    const compare = sort.key === "name" ? a.name.localeCompare(b.name) : openingValue(a, sort.key) - openingValue(b, sort.key);
    return compare * sort.direction || a.name.localeCompare(b.name);
  });
}

export function localBoundary(date, nextDay = false) {
  if (!date) return null;
  const result = new Date(date + "T00:00:00");
  if (nextDay) result.setDate(result.getDate() + 1);
  return result.toISOString();
}

export function archiveBounds(state) {
  const query = new URLSearchParams({period: state.dateFrom || state.dateTo ? "all" : state.period, speed: state.speed});
  const start = localBoundary(state.dateFrom), end = localBoundary(state.dateTo, true);
  if (start) query.set("start", start);
  if (end) query.set("end", end);
  if (state.min_moves !== "") query.set("min_moves", state.min_moves);
  if (state.max_moves !== "") query.set("max_moves", state.max_moves);
  return query;
}
