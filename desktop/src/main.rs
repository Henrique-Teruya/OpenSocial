#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::ffi::OsStr;
use tauri::{
    menu::{Menu, MenuItem},
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_autostart::ManagerExt;

fn run(args: &[&str]) -> Result<serde_json::Value, String> {
    let mut cmd = opensocial_desktop::launcher()?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let out = cmd.args(args).output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_owned());
    }
    serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
}

fn trusted(window: &WebviewWindow) -> Result<(), String> {
    let url = window.url().map_err(|e| e.to_string())?;
    if window.label() == "settings"
        && (url.scheme() == "tauri" && url.host_str() == Some("localhost")
            || ["http", "https"].contains(&url.scheme())
                && url.host_str() == Some("tauri.localhost"))
    {
        Ok(())
    } else {
        Err("Acesso restrito às configurações locais.".into())
    }
}

#[tauri::command]
async fn profile_info(window: WebviewWindow, app: AppHandle) -> Result<serde_json::Value, String> {
    trusted(&window)?;
    let mut info = tauri::async_runtime::spawn_blocking(|| run(&["service", "status"]))
        .await
        .map_err(|e| e.to_string())??;
    info["autostart"] =
        serde_json::json!(app.autolaunch().is_enabled().map_err(|e| e.to_string())?);
    Ok(info)
}

#[tauri::command]
fn set_autostart(window: WebviewWindow, app: AppHandle, enabled: bool) -> Result<(), String> {
    trusted(&window)?;
    let manager = app.autolaunch();
    if enabled {
        manager.enable()
    } else {
        manager.disable()
    }
    .map_err(|e| e.to_string())
}

fn workspace(app: &AppHandle, origin: &str) -> Result<(), String> {
    if let Some(old) = app.get_webview_window("workspace") {
        if old
            .url()
            .map_err(|e| e.to_string())?
            .origin()
            .ascii_serialization()
            == origin
        {
            old.show().map_err(|e| e.to_string())?;
            return old.set_focus().map_err(|e| e.to_string());
        }
        old.destroy().map_err(|e| e.to_string())?;
    }
    let url: tauri::Url = format!("{origin}/estudio")
        .parse()
        .map_err(|_| "URL inválida.")?;
    let allowed = url.origin();
    let win = WebviewWindowBuilder::new(app, "workspace", WebviewUrl::External(url))
        .title("OpenSocial")
        .inner_size(1180., 800.)
        .min_inner_size(640., 440.)
        .on_new_window(|url, _| {
            if ["https", "http"].contains(&url.scheme()) {
                let _ = open::that_detached(url.as_str());
            }
            tauri::webview::NewWindowResponse::Deny
        })
        .on_navigation(move |dest| {
            if dest.origin() == allowed {
                return true;
            }
            if ["https", "http"].contains(&dest.scheme()) {
                let _ = open::that_detached(dest.as_str());
            }
            false
        })
        .build()
        .map_err(|e| e.to_string())?;
    win.set_focus().map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_profile(
    window: WebviewWindow,
    app: AppHandle,
    remote: Option<String>,
) -> Result<(), String> {
    trusted(&window)?;
    let data = tauri::async_runtime::spawn_blocking(move || {
        if let Some(url) = remote {
            run(&["profile", "use", &url])?;
        } else {
            run(&["profile", "local"])?;
        }
        run(&["service", "start"])
    })
    .await
    .map_err(|e| e.to_string())??;
    workspace(&app, data["origin"].as_str().ok_or("Instalação inválida.")?)?;
    window.hide().map_err(|e| e.to_string())
}

fn settings(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|a| a == "--quit") {
                app.exit(0);
            } else {
                settings(app);
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--background"])
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            profile_info,
            set_autostart,
            open_profile
        ])
        .setup(|app| {
            if std::env::args_os().any(|a| a == OsStr::new("--quit")) {
                app.handle().exit(0);
                return Ok(());
            }
            let show = MenuItem::with_id(app, "show", "Abrir OpenSocial", true, None::<&str>)?;
            let config =
                MenuItem::with_id(app, "settings", "Instalação e serviço…", true, None::<&str>)?;
            let quit = MenuItem::with_id(
                app,
                "quit",
                "Encerrar aplicativo e serviço",
                true,
                None::<&str>,
            )?;
            let menu = Menu::with_items(app, &[&show, &config, &quit])?;
            tauri::tray::TrayIconBuilder::new()
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/icon.png"
                ))?)
                .tooltip("OpenSocial")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("workspace") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        } else {
                            settings(app)
                        }
                    }
                    "settings" => settings(app),
                    "quit" => {
                        let _ = run(&["service", "stop"]);
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;
            let background = std::env::args_os().any(|a| a == OsStr::new("--background"));
            WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
                .title("OpenSocial · Instalação")
                .inner_size(550., 540.)
                .visible(!background)
                .build()?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let selected = run(&["profile", "show"])
                    .ok()
                    .and_then(|v| v["selected"].as_bool())
                    .unwrap_or(false);
                if background || selected {
                    if let Ok(info) = run(&["service", "start"]) {
                        if !background {
                            if let Some(origin) = info["origin"].as_str() {
                                if workspace(&handle, origin).is_ok() {
                                    if let Some(w) = handle.get_webview_window("settings") {
                                        let _ = w.hide();
                                    }
                                }
                            }
                        }
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        });
    builder
        .run(tauri::generate_context!())
        .expect("Falha ao abrir o OpenSocial");
}
