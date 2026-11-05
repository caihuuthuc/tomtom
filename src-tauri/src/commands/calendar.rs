use crate::date::{self, SolarDate};
use crate::lunar::{self, LunarDate};

#[tauri::command]
pub fn get_current_solar() -> SolarDate {
    date::get_current_solar_date()
}

#[tauri::command]
pub fn get_current_lunar() -> Result<LunarDate, String> {
    let solar = date::get_current_solar_date();

    lunar::convert_solar_to_lunar(
        solar.day, solar.month, solar.year
    )
    .map_err(|e| e.message)
}