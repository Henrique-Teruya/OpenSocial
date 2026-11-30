use std::{env, process::ExitCode};

#[cfg(windows)]
fn prevent_extra_stdio_inheritance() {
    use std::{ffi::c_void, io, os::windows::io::AsRawHandle};

    const HANDLE_FLAG_INHERIT: u32 = 1;
    #[link(name = "kernel32")]
    extern "system" {
        fn SetHandleInformation(handle: *mut c_void, mask: u32, flags: u32) -> i32;
    }

    // Command duplicates the standard handles for Node. Avoid passing additional
    // copies that Node cannot see and the detached supervisor would keep open.
    let handles = [
        io::stdin().as_raw_handle(),
        io::stdout().as_raw_handle(),
        io::stderr().as_raw_handle(),
    ];
    for handle in handles {
        if !handle.is_null() && handle as isize != -1 {
            // A console handle may reject this flag. Command can still duplicate it.
            unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0) };
        }
    }
}

fn main() -> ExitCode {
    #[cfg(windows)]
    prevent_extra_stdio_inheritance();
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
