# tinyasr-worker

Standalone stdin/stdout worker and benchmark CLI built around
[TinyASR](https://github.com/dkaraush/tinyasr) (Apache-2.0, commit
`caecfc07cc1ebc5cc13337642ae7641c56455a6d`), vendored under `tinyasr/`.

Build:

```powershell
cargo build --release --manifest-path packaging/tinyasr-worker/Cargo.toml
```

Or via TB's helper script:

```powershell
node scripts/tinyasr.js
```

Zero external Rust crates are required.
