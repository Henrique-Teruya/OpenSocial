use std::{env, process::ExitCode};

fn main() -> ExitCode {
    let result = opensocial_desktop::launcher().and_then(|mut cmd| {
        cmd.args(env::args_os().skip(1));
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            Err::<u8, String>(cmd.exec().to_string())
        }
        #[cfg(not(unix))]
        {
            cmd.status()
                .map(|s| s.code().unwrap_or(1) as u8)
                .map_err(|e| e.to_string())
        }
    });
    match result {
        Ok(code) => ExitCode::from(code),
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}
