mod date;
mod lunar;
mod commands;

use std::env;
use dotenv::dotenv;
use commands::calendar::{
    get_current_solar,
    get_current_lunar
};

use crate::commands::postgres::{
    Database,
    get_upcoming_events_handler
};

use crate::commands::slideshow::{
    get_slideshow_images
};

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            const DATABASE_URL_KEY: &'static str ="DATABASE_URL";
            dotenv().ok();
            if let Err(_) = env::var(DATABASE_URL_KEY) {
                eprintln!("DATABASE_URL is not set in the environment or .env file");
            }

            let database_url = env::var(DATABASE_URL_KEY)
                .expect("Enviroment variable DATABASE_URL is not defined in .env");

            let pool = tauri::async_runtime::block_on(async {
                Database::connect(database_url.clone()).await.expect("Unable connect to PostgreSQL!")
            });

            println!("Connected to PostgreSQL!");

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                Database::start_global_db_listener(database_url.clone(), app_handle).await;
            });

            app.manage(pool);

            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_current_solar,
            get_current_lunar,
            get_upcoming_events_handler,
            get_slideshow_images
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}