// Ensure the embedded frontend directory exists before `include_dir!` runs.
// Build the webapp first (`cd ../webapp && bun run build`); we create a
// placeholder here so `cargo check` still works standalone.
use std::fs;
use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let dist = manifest_dir.join("..").join("webapp").join("dist");
    if !dist.exists() {
        let _ = fs::create_dir_all(&dist);
        let placeholder = dist.join("index.html");
        if !placeholder.exists() {
            let _ = fs::write(
                &placeholder,
                "<!doctype html><title>texWorks</title><p>Build the webapp: <code>cd ../webapp && bun run build</code></p>",
            );
        }
    }
    println!("cargo:rerun-if-changed={}", dist.display());
}
