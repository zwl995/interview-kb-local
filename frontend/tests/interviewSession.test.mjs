import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";

async function loadInterviewSession() {
  const sourcePath = new URL("../src/interviewSession.ts", import.meta.url);
  const source = await readFile(sourcePath, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2020,
      strict: true
    }
  }).outputText;
  const tempDir = join(tmpdir(), "interview-kb-local-tests");
  await mkdir(tempDir, { recursive: true });
  const modulePath = join(tempDir, `interviewSession-${Date.now()}-${Math.random()}.mjs`);
  await writeFile(modulePath, output, "utf8");
  return import(`file:///${modulePath.replaceAll("\\", "/")}`);
}

const sampleQAs = [
  { id: 1, question: "A", difficulty: "简单" },
  { id: 2, question: "B", difficulty: "中等" },
  { id: 3, question: "C", difficulty: "困难" },
  { id: 4, question: "D", difficulty: "中等" }
];

test("sequence mode keeps the filtered question order", async () => {
  const { createInterviewItems } = await loadInterviewSession();

  const items = createInterviewItems(sampleQAs, { mode: "sequence", difficulty: "" });

  assert.deepEqual(items.map((item) => item.id), [1, 2, 3, 4]);
});

test("random mode can filter by difficulty and produces a non-repeating order", async () => {
  const { createInterviewItems } = await loadInterviewSession();

  const items = createInterviewItems(sampleQAs, {
    mode: "random",
    difficulty: "中等",
    random: () => 0
  });

  assert.deepEqual(items.map((item) => item.id).sort(), [2, 4]);
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
});
