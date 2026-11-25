fn main() {
    // Re-embed the app/window icons whenever they change (e.g. after `tauri icon`).
    // Without this, a rebuild can keep the previously embedded icon.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
