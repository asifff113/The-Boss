// Builds tinyasr-worker.exe from the vendored Rust crate and copies it (plus
// LICENSE) into vendor/tinyasr/<platform>-<arch>/.
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { programs } = require("../app/tinyasr");

const crate = path.join(__dirname, "../packaging/tinyasr-worker");
const license = path.join(crate, "tinyasr/LICENSE");

function hashTree(dir, hash) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "target") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) hashTree(full, hash);
    else {
      hash.update(path.relative(crate, full));
      hash.update(fs.readFileSync(full));
    }
  }
}

function build({ platform = process.platform, arch = process.arch } = {}) {
  if (platform !== "win32" || arch !== "x64") return null;
  const outDir = path.join(__dirname, "../vendor/tinyasr", `win-${arch}`);
  const exe = programs(platform, arch)[0];
  const output = path.join(outDir, exe);
  const stamp = path.join(outDir, ".build");
  const hash = createHash("sha256");
  hashTree(crate, hash);
  hash.update(fs.readFileSync(__filename));
  const id = hash.digest("hex");
  if (
    fs.existsSync(output) &&
    fs.existsSync(path.join(outDir, "LICENSE")) &&
    fs.existsSync(stamp) &&
    fs.readFileSync(stamp, "utf8") === id
  )
    return output;
  const res = spawnSync(
    "cargo",
    [
      "build",
      "--release",
      "--offline",
      "--manifest-path",
      path.join(crate, "Cargo.toml"),
    ],
    { encoding: "utf8", windowsHide: true },
  );
  if (res.error || res.status !== 0)
    throw Error(
      "Couldn’t build tinyasr-worker. " +
        (res.error?.message || res.stderr || res.stdout),
    );
  const built = path.join(crate, "target/release", exe);
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(built, output);
  fs.copyFileSync(license, path.join(outDir, "LICENSE"));
  fs.writeFileSync(stamp, id);
  return output;
}

module.exports = { build };
if (require.main === module) {
  const output = build();
  console.log(
    output ? "Built " + output : "TinyASR worker is for Windows x64 only.",
  );
}
