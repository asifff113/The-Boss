#!/usr/bin/env node
// Sanitized command line report for "Check my computer".
//
// It reads a state file that somebody already produced and prints the fixed
// diagnosis. It never touches a device, a permission, a credential store, a
// network socket or a helper binary.
//
//   node scripts/diagnose-install.js --state state.json
//   node scripts/diagnose-install.js --state state.json --json
//
// The live seam is --live. It is off by default and has no implementation, so
// nothing in this repository can probe a real machine from here. A person who
// wants a live report must collect the state themselves and pass it in.

const { readFileSync } = require("node:fs");
const { diagnose } = require("../app/install-diagnosis");

function parse(argv) {
  const options = { state: null, json: false, live: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--live") options.live = true;
    else if (arg === "--state") options.state = argv[++i] ?? null;
    else throw Error("Unknown argument. Use --state <file>, --json or --help.");
  }
  return options;
}

const usage = [
  "Diagnose this installation from a state file you already have.",
  "",
  "  --state <file>  JSON state to report on (required)",
  "  --json          print the raw report instead of lines",
  "  --help          show this text",
  "",
  "This tool reads no device, permission, credential store, network or helper.",
  "A microphone trial is never started here.",
].join("\n");

function lines(report) {
  const out = [
    "Install diagnosis (read-only, no device accessed)",
    "Version: " + (report.appVersion ?? "not reported"),
    "Install: " + (report.installKind ?? "not reported"),
    "",
  ];
  for (const row of report.checks)
    out.push(
      (row.status === "ok" ? "[ok]   " : "[check] ") +
        row.title +
        " - " +
        row.detail,
    );
  out.push("");
  out.push(
    "Microphone trial: not started. Start it yourself from More, then Access.",
  );
  if (report.ignored.length)
    out.push("Ignored fields: " + report.ignored.join(", "));
  return out.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const options = parse(argv);
  if (options.help) {
    process.stdout.write(usage + "\n");
    return 0;
  }
  if (options.live)
    throw Error(
      "Live collection is not implemented. Pass --state <file> with state you collected.",
    );
  if (!options.state) throw Error("Pass --state <file>.");
  const state = JSON.parse(readFileSync(options.state, "utf8"));
  const report = diagnose(state);
  process.stdout.write(
    (options.json ? JSON.stringify(report, null, 2) : lines(report)) + "\n",
  );
  return report.summary.ok ? 0 : 1;
}

if (require.main === module)
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(String(error.message) + "\n");
    process.exitCode = 2;
  }

module.exports = { main, lines, parse };
