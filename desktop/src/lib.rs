use std::{env, path::PathBuf, process::Command};

pub fn launcher() -> Result<Command, String> {
    let exe = env::current_exe().map_err(|e| e.to_string())?;
    // macOS may return the installer symlink in /usr/local/bin instead of the bundle path.
    #[cfg(target_os = "macos")]
    let exe = exe.canonicalize().map_err(|e| e.to_string())?;
    let bin = exe.parent().ok_or("Pasta do executável indisponível.")?;
    let candidates = [
        bin.join("runtime"),
        bin.join("../Resources/runtime"),
        PathBuf::from("/usr/lib/opensocial/runtime"),
    ];
    let root = candidates
        .into_iter()
        .find(|p| p.join("desktop/launch.mjs").is_file())
        .ok_or("Componentes do OpenSocial ausentes. Reinstale o aplicativo.")?;
    let mut cmd = Command::new(root.join(if cfg!(windows) {
        "bin/node.exe"
    } else {
        "bin/node"
    }));
    cmd.arg(root.join("desktop/launch.mjs"));
    // Preserve the caller's directory for relative file and batch paths.
    cmd.env(
        "OPENSOCIAL_CLI_PATH",
        bin.join(if cfg!(windows) {
            "opensocial.exe"
        } else {
            "opensocial"
        }),
    );
    Ok(cmd)
}
