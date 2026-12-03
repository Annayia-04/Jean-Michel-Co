// Coque Tauri v2 de Jean Michel.
//
// Le bureau n'est pas un serveur de fichiers : l'application est un serveur Node local (nitro),
// et la fenêtre charge `http://127.0.0.1:<port>`. C'est la seule façon de faire fonctionner les
// 83 fonctions serveur de TanStack Start, les cookies de session et les routes `/api/*` : elles
// partent toutes sur l'origine de la page.
//
// Ce que fait ce fichier, dans l'ordre :
//   1. tire un port libre sur la boucle locale ;
//   2. prépare le secret de session (créé une fois, rangé dans le dossier de configuration) ;
//   3. démarre le serveur Node embarqué (sidecar) avec ses variables d'environnement ;
//   4. attend qu'il écoute, puis ouvre la fenêtre dessus ;
//   5. enregistre le raccourci clavier global Ctrl+Alt+J, qui ramène la fenêtre sur l'assistant ;
//   6. à la fermeture, tue l'arbre de processus (le serveur et ses enfants).

use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Variables du système transmises au serveur Node : ce dont Node, Windows et le moteur local
/// (pilotes de carte graphique) ont besoin pour fonctionner, et rien de ce qui règle l'application.
const VARIABLES_SYSTEME: &[&str] = &[
    // Windows
    "SystemRoot",
    "SystemDrive",
    "windir",
    "ComSpec",
    "PATH",
    "PATHEXT",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "USERNAME",
    "USERDOMAIN",
    "HOMEDRIVE",
    "HOMEPATH",
    "LOCALAPPDATA",
    "APPDATA",
    "ProgramData",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "CommonProgramFiles",
    "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE",
    "OS",
    // macOS et Linux
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "TZ",
    // Carte graphique (moteur local)
    "CUDA_PATH",
    "CUDA_VISIBLE_DEVICES",
    "HIP_VISIBLE_DEVICES",
];

/// Le serveur Node : gardé ici pour pouvoir l'arrêter proprement.
struct ServeurLocal(Mutex<Option<Child>>);

fn port_libre() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|ecoute| ecoute.local_addr())
        .map(|adresse| adresse.port())
        .unwrap_or(47615)
}

/// Secret de signature des sessions : créé au premier lancement, relu ensuite. Il doit survivre
/// aux mises à jour, sinon toutes les sessions tombent à chaque installation.
fn secret_de_session(dossier: &Path) -> std::io::Result<String> {
    let fichier = dossier.join("secret-session.txt");
    if let Ok(existant) = std::fs::read_to_string(&fichier) {
        let propre = existant.trim().to_string();
        if propre.len() >= 32 {
            return Ok(propre);
        }
    }
    let secret = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    std::fs::create_dir_all(dossier)?;
    let mut sortie = std::fs::File::create(&fichier)?;
    sortie.write_all(secret.as_bytes())?;
    Ok(secret)
}

/// Le binaire Node : Tauri le recopie à côté de l'exécutable de l'application.
fn binaire_node() -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    let dossier = exe.parent().map(Path::to_path_buf).unwrap_or_default();
    let nom = if cfg!(windows) { "node.exe" } else { "node" };
    dossier.join(nom)
}

/// Attend que le serveur écoute. 60 essais de 500 ms : le premier démarrage ouvre la base
/// embarquée et applique les migrations, ce qui prend quelques secondes.
fn attendre_serveur(port: u16) -> bool {
    for _ in 0..60 {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    false
}

/// Arrête le serveur et **ses enfants** : `CHILDID` seul laisserait tourner le processus Node
/// intermédiaire, qui garde la base ouverte.
fn arreter_serveur(child: Child) {
    let pid = child.id();
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
    }
    #[cfg(not(windows))]
    {
        let mut enfant = child;
        let _ = enfant.kill();
        let _ = enfant.wait();
    }
    let _ = pid;
}

/// Raccourci global : la fenêtre revient au premier plan, sur l'écran de l'assistant.
/// Ctrl+Alt+J (« J » comme Jean Michel) plutôt que Ctrl+Espace, déjà pris par Windows pour
/// changer de langue de clavier. Si la page est déjà l'assistant, on ne la recharge pas : une
/// conversation en cours n'est pas perdue.
fn ouvrir_assistant(app: &AppHandle) {
    if let Some(fenetre) = app.get_webview_window("principale") {
        let _ = fenetre.unminimize();
        let _ = fenetre.show();
        let _ = fenetre.set_focus();
        let _ = fenetre.eval(
            "if (location.pathname !== '/assistant') location.assign('/assistant'); else document.getElementById('assistant-demande')?.focus();",
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let port = port_libre();

            // Le serveur compilé et son dossier de données. `bundle.resources` copie `.output`
            // tel quel sous `server/` : l'entrée est donc `server/server/index.mjs`, et le
            // répertoire de travail `server/` — c'est là que nitro cherche `public/` et ses
            // fichiers d'exécution.
            let ressources = app.path().resource_dir()?;
            let racine = ressources.join("server");
            let serveur = racine.join("server").join("index.mjs");
            let donnees = app.path().app_data_dir()?;
            std::fs::create_dir_all(&donnees)?;
            let configuration = app.path().app_config_dir()?;
            let secret = secret_de_session(&configuration)?;
            // Jeton du poste, tiré au hasard à chaque lancement et jamais écrit sur le disque :
            // le serveur refuse toute requête qui ne porte pas le cookie correspondant
            // (src/server/garde-poste.ts). Seule la fenêtre de l'application le reçoit.
            let jeton = format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            );

            // Un fichier absent veut dire « build incomplet » : mieux vaut le dire que d'afficher
            // une fenêtre blanche.
            if !serveur.exists() {
                return Err(format!(
                    "Serveur embarqué introuvable : {}. Réinstallez l'application.",
                    serveur.display()
                )
                .into());
            }

            // Environnement vidé (décision A3) : une variable du poste (DATABASE_URL, VERCEL,
            // OPENAI_API_KEY, TABLE_CORRESPONDANCE_PATH…) ne doit jamais changer le comportement
            // du serveur. Seules les variables système de la liste blanche sont transmises.
            let mut commande = Command::new(binaire_node());
            commande.env_clear();
            for nom in VARIABLES_SYSTEME {
                if let Some(valeur) = std::env::var_os(nom) {
                    commande.env(nom, valeur);
                }
            }
            let enfant = commande
                .arg(&serveur)
                .env("NODE_ENV", "production")
                // Signale au serveur qu'il tourne dans la coque : boucle locale, mono-utilisateur.
                .env("JM_BUREAU", "1")
                .env("HOST", "127.0.0.1")
                .env("PORT", port.to_string())
                .env("BETTER_AUTH_URL", format!("http://127.0.0.1:{port}"))
                .env("BETTER_AUTH_SECRET", secret)
                .env("JM_JETON_POSTE", &jeton)
                .env("OREEGAMI_DATA_DIR", &donnees)
                .current_dir(&racine)
                .spawn()
                .map_err(|erreur| format!("Démarrage du serveur local impossible : {erreur}"))?;

            app.manage(ServeurLocal(Mutex::new(Some(enfant))));

            if !attendre_serveur(port) {
                return Err("Le serveur local n'a pas répondu dans les 30 secondes.".into());
            }

            // Première page : l'entrée du poste pose le cookie du jeton puis redirige vers « / ».
            let url: tauri::Url =
                format!("http://127.0.0.1:{port}/__jm/entree?jeton={jeton}").parse()?;
            WebviewWindowBuilder::new(app, "principale", WebviewUrl::External(url))
                .title("Jean Michel")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 700.0)
                .resizable(true)
                .build()?;

            // Un raccourci déjà pris par un autre logiciel ne doit pas empêcher l'application de
            // démarrer : on le signale dans la console et on continue sans.
            let raccourci = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyJ);
            if let Err(erreur) = app.global_shortcut().on_shortcut(raccourci, |app, _, evenement| {
                if evenement.state() == ShortcutState::Pressed {
                    ouvrir_assistant(app);
                }
            }) {
                eprintln!("Raccourci Ctrl+Alt+J indisponible : {erreur}");
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Configuration Tauri invalide")
        .run(|application, evenement| {
            if matches!(evenement, RunEvent::ExitRequested { .. }) {
                if let Some(etat) = application.try_state::<ServeurLocal>() {
                    if let Ok(mut garde) = etat.0.lock() {
                        if let Some(enfant) = garde.take() {
                            arreter_serveur(enfant);
                        }
                    }
                }
            }
        });
}
