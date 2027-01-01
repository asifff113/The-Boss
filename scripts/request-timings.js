const { createInterface } = require("node:readline");
const { type, phases, outcomes } = require("../app/request-timings");

function summarize(rows) {
  const summary = {};
  for (const outcome of outcomes) {
    const group = rows.filter(
      (row) =>
        row?.type === type &&
        row.outcome === outcome &&
        Number.isFinite(row.totalMs) &&
        row.totalMs >= 0,
    );
    if (!group.length) continue;
    const stats = { samples: group.length };
    for (const phase of [...phases, "totalMs"]) {
      const times = group
        .map((row) => {
          const time = row[phase];
          return time <= row.totalMs ? time : undefined;
        })
        .filter((time) => Number.isFinite(time) && time >= 0)
        .sort((a, b) => a - b);
      if (!times.length) continue;
      stats[phase] = {
        samples: times.length,
        p50: times[Math.ceil(times.length * 0.5) - 1],
        p95: times[Math.ceil(times.length * 0.95) - 1],
      };
    }
    summary[outcome] = stats;
  }
  return summary;
}

async function main() {
  const rows = [];
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    try {
      const row = JSON.parse(line);
      if (row?.type === type) rows.push(row);
    } catch {
      // The same terminal can have Electron logs and build messages.
    }
  }
  console.log(JSON.stringify(summarize(rows), null, 2));
}

if (require.main === module) void main();
module.exports = { summarize };
