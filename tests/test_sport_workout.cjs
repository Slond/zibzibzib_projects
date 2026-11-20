const {test} = require('node:test');
const assert = require('node:assert/strict');
const {toKg, fromKg, resizeSets, previousExerciseSets, KG_PER_LB} = require('../app/static/sport/workout-model.js');

function workout() {
  const plan = {title: 'Workout', exercises: [{id: 'press', sets: 3, reps: '10', rest: 90}]};
  return {status: 'started', plan, originalPlan: structuredClone(plan), weightUnits: {press: 'lbs'},
    sets: {press: [{weight: '45.359237', reps: '10', done: true}, {weight: '0', reps: '12', done: true}, {weight: '', reps: '', done: false}]}};
}

test('pounds convert to bounded, canonical kilograms, including fractional and zero weights', () => {
  assert.equal(toKg('100', 'lbs'), '45.359237');
  assert.equal(toKg('2.5', 'lbs'), '1.133981');
  assert.equal(toKg('.5', 'lbs'), '0.226796');
  assert.equal(toKg('0', 'lbs'), '0');
  assert.equal(toKg('', 'lbs'), '');
  assert.equal(toKg('2000', 'kg'), '2000');
  for (const value of ['-1', 'NaN', 'Infinity', '1e2', '4409.246']) assert.throws(() => toKg(value, 'lbs'));
  assert.throws(() => toKg('2000.1', 'kg'));
  assert.throws(() => toKg('10', 'stone'));
  assert.equal(KG_PER_LB, 0.45359237);
});

test('display switching never modifies confirmed canonical results', () => {
  const session = workout(), before = structuredClone(session);
  for (let n = 0; n < 100; n++) {
    assert.equal(fromKg(session.sets.press[0].weight, 'lbs'), '100.0');
    assert.equal(fromKg(session.sets.press[0].weight, 'kg'), '45.4');
  }
  assert.deepEqual(session, before);
  assert.equal(fromKg('', 'lbs'), '');
  assert.equal(fromKg('0', 'lbs'), '0.0');
});

test('decimal entry accepts comma and dot, rounds to tenths and retains the unit while typing', () => {
  for (const value of ['12.5', '12,5', ' 12,5 ']) assert.equal(toKg(value, 'kg'), '12.5');
  assert.equal(toKg('12,56', 'kg'), '12.6');
  assert.equal(toKg('2.55', 'kg'), '2.6');
  assert.equal(toKg('1.05', 'kg'), '1.1');
  assert.equal(toKg('12,', 'kg'), '12');
  assert.equal(fromKg(toKg('12,56', 'kg'), 'kg'), '12.6');
  assert.equal(fromKg(toKg('100,26', 'lbs'), 'lbs'), '100.3');
  assert.equal(fromKg('2.55', 'kg'), '2.6');
  assert.throws(() => toKg('12,3,4', 'kg'));
});

test('the latest workout with confirmed sets keeps the original positions and weights', () => {
  const older = workout();
  const latest = workout();
  latest.status = 'partial';
  latest.sets.press = [
    {weight: '22.5', reps: '8', done: true},
    {weight: '25', reps: '10', done: false},
    {weight: '30', reps: '6', done: true},
  ];
  const sessions = {
    '2026-11-17': latest,
    '2026-11-16': older,
    '2026-11-19': {...workout(), status: 'moved'},
    '2026-11-18': {...workout(), status: 'planned', sets: {press: [{weight: '40', reps: '8', done: false}]}},
    '2026-11-20': workout(),
  };
  const previous = previousExerciseSets(sessions, '2026-11-20', 'press');
  assert.deepEqual(previous, latest.sets.press);
  assert.deepEqual(previous.map(set => set.done ? set.weight : null), ['22.5', null, '30']);
  assert.deepEqual(previousExerciseSets(sessions, '2026-11-16', 'press'), []);
  assert.deepEqual(previousExerciseSets(sessions, '2026-11-20', 'row'), []);
});

test('adding/removing sets changes this session and retains completed results and original plan', () => {
  const session = workout(), before = structuredClone(session);
  assert.equal(resizeSets(session, 'press', 1), true);
  assert.equal(session.plan.exercises[0].sets, 4);
  assert.equal(session.sets.press.length, 4);
  assert.deepEqual(session.sets.press.slice(0, 3), before.sets.press);
  assert.deepEqual(session.sets.press[3], {weight: '', reps: '', done: false});
  assert.equal(session.manual, true);
  assert.equal(resizeSets(session, 'press', -1), true);
  assert.deepEqual(session.sets, before.sets);
  assert.deepEqual(session.originalPlan, before.originalPlan);
  assert.deepEqual(session.weightUnits, before.weightUnits);
});

test('set boundaries and closed workouts cannot be changed', () => {
  const session = workout();
  while (session.sets.press.length < 12) assert.equal(resizeSets(session, 'press', 1), true);
  assert.equal(resizeSets(session, 'press', 1), false);
  while (session.sets.press.length > 1) assert.equal(resizeSets(session, 'press', -1), true);
  assert.equal(resizeSets(session, 'press', -1), false);
  assert.deepEqual(session.sets.press[0], {weight: '45.359237', reps: '10', done: true});
  for (const status of ['done', 'partial', 'skipped', 'moved']) {
    session.status = status;
    const before = structuredClone(session);
    assert.equal(resizeSets(session, 'press', 1), false);
    assert.deepEqual(session, before);
  }
});
