import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENE_COLORS, assignSceneColors, nextSceneColor } from '../src/shared/scene-colors';
import { createProject, projectSchema } from '../src/shared/project';

test('muted rainbow supplies a unique color for every supported scene', () => {
  assert.equal(SCENE_COLORS.length, 100);
  assert.equal(new Set(SCENE_COLORS).size, 100);
  for (const color of SCENE_COLORS) {
    assert.match(color, /^#[a-f0-9]{6}$/);
    const rgb = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
    assert.ok(Math.max(...rgb) - Math.min(...rgb) < 70);
  }
  assert.equal(nextSceneColor([SCENE_COLORS[0], SCENE_COLORS[2]]), SCENE_COLORS[1]);
  assert.throws(() => nextSceneColor(SCENE_COLORS), /in use/);
});

test('legacy scenes acquire deterministic colors without replacing reserved colors', () => {
  const scenes = [{}, { color: SCENE_COLORS[0] }, {}];
  const result = assignSceneColors(scenes);
  assert.deepEqual(result.map(scene => scene.color), [SCENE_COLORS[1], SCENE_COLORS[0], SCENE_COLORS[2]]);
  assert.deepEqual(assignSceneColors(result), result);
  assert.deepEqual(scenes[0], {});
  const project = createProject('Legacy');
  const legacy = JSON.parse(JSON.stringify(project));
  delete legacy.plugins[0].color;
  assert.equal(projectSchema.parse(legacy).plugins[0].color, SCENE_COLORS[0]);
});

test('project validation rejects duplicate colors and invalid active scene references', () => {
  const project = createProject('Validation');
  const second = { ...project.plugins[0], id: crypto.randomUUID() };
  assert.equal(projectSchema.safeParse({ ...project, plugins: [...project.plugins, second] }).success, false);
  assert.equal(projectSchema.safeParse({ ...project, plugins: [{ ...second, color: 'red' }], activePluginId: second.id }).success, false);
  assert.equal(projectSchema.safeParse({ ...project, plugins: [] }).success, false);
  assert.equal(projectSchema.safeParse({ ...project, activePluginId: null }).success, false);
  assert.deepEqual(projectSchema.parse({ ...project, plugins: [], cuts: [], activePluginId: null, initialSceneId: null }).plugins, []);
});
