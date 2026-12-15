import test from "node:test";
import assert from "node:assert/strict";
import { deliverableProgress, projectProgress } from "../project-progress.mjs";

const item = (total, done) => ({ activities: Array.from({ length: total }, (_, i) => ({ done: i < done })) });

test("proyecto vacio y entregable sin actividades valen cero", () => {
  assert.equal(projectProgress([]), 0);
  assert.equal(projectProgress([item(0, 0)]), 0);
});

test("el avance parcial cuenta aunque ningun entregable este completado", () => {
  assert.equal(projectProgress([item(4, 1), item(4, 3)]), 50);
});

test("todos los entregables pesan igual, independientemente de su cantidad de actividades", () => {
  assert.equal(projectProgress([item(10, 1), item(2, 1), item(0, 0)]), 20);
});

test("promedia los porcentajes mostrados y redondea el resultado", () => {
  assert.equal(deliverableProgress(item(3, 1)).percent, 33);
  assert.equal(projectProgress([item(3, 1), item(3, 2)]), 50);
  assert.equal(projectProgress([item(3, 1), item(0, 0)]), 17);
});

test("proyecto totalmente completado llega a cien", () => {
  assert.equal(projectProgress([item(2, 2), item(10, 10)]), 100);
});
