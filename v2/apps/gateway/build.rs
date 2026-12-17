fn main() {
    let dist = "../../ui/admin/dist";
    println!("cargo:rerun-if-changed={dist}");
    assert!(
        std::path::Path::new(dist).join("index.html").is_file(),
        "Missing admin bundle. Run npm ci and npm run build in v2/ui/admin before Cargo."
    );
}
