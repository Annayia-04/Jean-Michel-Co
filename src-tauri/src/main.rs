// Point d'entrée de la coque : aucune console en release sous Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    jean_michel_lib::run()
}
