// Turns the vitest JSON report from CI into report.md. OpenRouter writes the prose; a plain table
// is the fallback when the call fails or the model's numbers don't match the input. A flaky LLM
// call never blocks the comment, and it is never trusted to invent counts.
import { readFileSync, writeFileSync } from "node:fs";

// Vitest reports absolute paths on the CI runner: keep them from src/ on.
const firstLine = (text) => (text ?? "").split("\n")[0].replace(/\S*?\/(?=src\/)/g, "");

// ponytail: reads the Jest-compatible shape vitest's json reporter emits (vitest 4). A shape change
// shows up as "parse error" rather than a silent miscount.
function parse(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { status: "did not run" };
  }
  try {
    const data = JSON.parse(text);
    const failedTests = [];
    let start = Infinity;
    let end = -Infinity;
    for (const fileResult of data.testResults ?? []) {
      if (typeof fileResult.startTime === "number") start = Math.min(start, fileResult.startTime);
      if (typeof fileResult.endTime === "number") end = Math.max(end, fileResult.endTime);
      for (const assertion of fileResult.assertionResults ?? []) {
        if (assertion.status === "failed") {
          failedTests.push({
            name: assertion.fullName || assertion.title,
            error: firstLine(assertion.failureMessages?.[0]),
          });
        }
      }
      // A file that fails to load has no assertions, only a message.
      if (fileResult.status === "failed" && !fileResult.assertionResults?.length) {
        failedTests.push({
          name: firstLine(fileResult.name),
          error: firstLine(fileResult.message),
        });
      }
    }
    return {
      status: "ran",
      passed: data.numPassedTests ?? 0,
      // numFailedTests leaves out files that failed to load.
      failed: failedTests.length,
      skipped: (data.numPendingTests ?? 0) + (data.numTodoTests ?? 0),
      durationMs: end >= start ? end - start : null,
      failedTests,
    };
  } catch (err) {
    return { status: "parse error", error: String(err) };
  }
}

const cell = (text) => String(text).replaceAll("|", "\\|");

function plainTable(s) {
  if (s.status !== "ran") return `Test report: ${s.status}.\n`;
  const duration = s.durationMs == null ? "-" : `${(s.durationMs / 1000).toFixed(1)}s`;
  let md = `| Passed | Failed | Skipped | Duration |\n| --- | --- | --- | --- |\n| ${s.passed} | ${s.failed} | ${s.skipped} | ${duration} |\n`;
  if (s.failedTests.length > 0) {
    const rows = s.failedTests.map((t) => `| ${cell(t.name)} | ${cell(t.error)} |`);
    md += `\n**Failed tests**\n\n| Test | Error |\n| --- | --- |\n${rows.join("\n")}\n`;
  }
  return md;
}

async function askOpenRouter(summary) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey || summary.status !== "ran") return null;

  const prompt = `You are formatting CI test results for a GitHub pull request comment.

Given this JSON (exact passed/failed/skipped counts and any failed test names and errors), write:
1. One short sentence summarizing the outcome.
2. A markdown table with columns Passed | Failed | Skipped | Duration.
3. If any tests failed, a second markdown table listing Test | Error for each failed test.

Use ONLY the numbers given below: do not invent, round or recompute any count or duration.

${JSON.stringify(summary, null, 2)}`;

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "deepseek/deepseek-v4.1-flash",
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? null;
}

const summary = parse(process.argv[2] ?? "artifacts/test-results.json");
console.log(JSON.stringify(summary, null, 2));

const llm = await askOpenRouter(summary).catch(() => null);
const countsMatch = (md) =>
  md.includes(String(summary.passed)) && md.includes(String(summary.failed));
writeFileSync("report.md", llm && countsMatch(llm) ? llm : plainTable(summary));
