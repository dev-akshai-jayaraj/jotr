//! Spell checking with the checker built into Windows. It works offline and uses the
//! languages installed in Windows, so nothing the user types leaves the computer.
//!
//! Ignored words are Jotr's own (see `ignored_words`): the Windows "add to dictionary"
//! list is never changed, because other apps use it too.

use serde::Serialize;

use crate::error::{AppError, AppResult};

/// A possible mistake. Positions are UTF-16 units, the same as JavaScript strings.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub start: u32,
    pub length: u32,
    /// Set only when Windows is sure enough to correct the word by itself.
    pub replacement: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpellStatus {
    /// Language tags Windows can check, e.g. "en-GB".
    pub languages: Vec<String>,
    /// The one in use, or None when spell checking isn't available.
    pub language: Option<String>,
}

/// Picks the checker for `wanted` ("auto" = the Windows region). Falls back to the same
/// language in another region (en-IN → en-US), and only "auto" falls back to English.
pub fn choose_language(wanted: &str, system: &str, available: &[String]) -> Option<String> {
    let auto = wanted == "auto";
    let tag = if auto { system } else { wanted };
    let find = |t: &str| available.iter().find(|a| a.eq_ignore_ascii_case(t)).cloned();
    let base = tag.split('-').next().unwrap_or_default().to_ascii_lowercase();
    let same_language = || available.iter().find(|a| a.to_ascii_lowercase().split('-').next() == Some(base.as_str())).cloned();

    find(tag)
        .or_else(|| if base == "en" { find("en-US") } else { None })
        .or_else(|| if base.is_empty() { None } else { same_language() })
        .or_else(|| if auto { find("en-US") } else { None })
}

fn unavailable<T>() -> AppResult<T> {
    Err(AppError::Other("Spell checking isn't available on this computer.".into()))
}

#[cfg(windows)]
mod worker {
    use std::sync::mpsc::{channel, Sender};
    use std::sync::{Mutex, OnceLock};

    use windows::core::{Result, HSTRING, PWSTR};
    use windows::Win32::Foundation::S_OK;
    use windows::Win32::Globalization::{
        GetUserDefaultLocaleName, ISpellChecker, ISpellCheckerFactory, SpellCheckerFactory, CORRECTIVE_ACTION_DELETE,
        CORRECTIVE_ACTION_NONE, CORRECTIVE_ACTION_REPLACE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, IEnumString, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
    };

    use super::{choose_language, Issue, SpellStatus};

    /// Suggestions offered for one word.
    const MAX_SUGGESTIONS: usize = 6;

    /// Copies a string allocated by Windows and frees it.
    unsafe fn take(s: PWSTR) -> String {
        if s.is_null() {
            return String::new();
        }
        let text = s.to_string().unwrap_or_default();
        CoTaskMemFree(Some(s.0 as *const _));
        text
    }

    unsafe fn strings(list: IEnumString, max: usize) -> Vec<String> {
        let mut out = Vec::new();
        while out.len() < max {
            let mut item = [PWSTR::null()];
            if list.Next(&mut item, None) != S_OK {
                break;
            }
            out.push(take(item[0]));
        }
        out
    }

    pub struct Checker {
        factory: ISpellCheckerFactory,
        current: Option<(String, ISpellChecker)>,
    }

    impl Checker {
        fn new() -> Result<Self> {
            unsafe {
                // This thread belongs to the checker, so COM stays initialised for its lifetime.
                CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
                Ok(Self { factory: CoCreateInstance(&SpellCheckerFactory, None, CLSCTX_INPROC_SERVER)?, current: None })
            }
        }

        pub fn status(&self, wanted: &str) -> Result<SpellStatus> {
            unsafe {
                let mut languages = strings(self.factory.SupportedLanguages()?, 500);
                languages.sort();
                let mut name = [0u16; 85]; // LOCALE_NAME_MAX_LENGTH
                let len = GetUserDefaultLocaleName(&mut name).max(1) as usize - 1;
                let language = choose_language(wanted, &String::from_utf16_lossy(&name[..len]), &languages);
                Ok(SpellStatus { languages, language })
            }
        }

        fn checker(&mut self, wanted: &str) -> Result<Option<ISpellChecker>> {
            if let Some((key, checker)) = &self.current {
                if key == wanted {
                    return Ok(Some(checker.clone()));
                }
            }
            let Some(language) = self.status(wanted)?.language else { return Ok(None) };
            let checker = unsafe { self.factory.CreateSpellChecker(&HSTRING::from(language))? };
            self.current = Some((wanted.to_string(), checker.clone()));
            Ok(Some(checker))
        }

        pub fn check(&mut self, wanted: &str, texts: &[String]) -> Result<Option<Vec<Vec<Issue>>>> {
            let Some(checker) = self.checker(wanted)? else { return Ok(None) };
            let mut out = Vec::with_capacity(texts.len());
            for text in texts {
                let mut issues = Vec::new();
                unsafe {
                    let errors = checker.Check(&HSTRING::from(text.as_str()))?;
                    let mut next = None;
                    while errors.Next(&mut next) == S_OK {
                        let Some(error) = next.take() else { break };
                        let action = error.CorrectiveAction()?;
                        // "Delete" marks a repeated word, which isn't a spelling mistake.
                        if action == CORRECTIVE_ACTION_NONE || action == CORRECTIVE_ACTION_DELETE {
                            continue;
                        }
                        let replacement = if action == CORRECTIVE_ACTION_REPLACE { Some(take(error.Replacement()?)) } else { None };
                        issues.push(Issue {
                            start: error.StartIndex()?,
                            length: error.Length()?,
                            replacement: replacement.filter(|r| !r.is_empty()),
                        });
                    }
                }
                out.push(issues);
            }
            Ok(Some(out))
        }

        pub fn suggest(&mut self, wanted: &str, word: &str) -> Result<Option<Vec<String>>> {
            let Some(checker) = self.checker(wanted)? else { return Ok(None) };
            let mut list = unsafe { strings(checker.Suggest(&HSTRING::from(word))?, MAX_SUGGESTIONS) };
            list.retain(|s| s != word);
            Ok(Some(list))
        }
    }

    type Job = Box<dyn FnOnce(&mut Checker) + Send>;

    /// Runs `work` on the one thread that owns the Windows spell checker.
    /// None if the checker can't be used. Blocks, so never call it on the UI thread.
    pub fn run<T: Send + 'static>(work: impl FnOnce(&mut Checker) -> Result<T> + Send + 'static) -> Option<T> {
        static JOBS: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();
        let jobs = JOBS.get_or_init(|| {
            let (tx, rx) = channel::<Job>();
            std::thread::spawn(move || match Checker::new() {
                Ok(mut checker) => rx.into_iter().for_each(|job| job(&mut checker)),
                // Dropping `rx` makes every request fail, which is reported as "not available".
                Err(e) => log::warn!("Windows spell checking is not available: {e}"),
            });
            Mutex::new(tx)
        });

        let (reply, result) = channel();
        jobs.lock()
            .ok()?
            .send(Box::new(move |checker| {
                let _ = reply.send(work(checker));
            }))
            .ok()?;
        match result.recv().ok()? {
            Ok(value) => Some(value),
            Err(e) => {
                log::warn!("Spell check failed: {e}");
                None
            }
        }
    }
}

#[cfg(windows)]
pub fn status(language: String) -> SpellStatus {
    worker::run(move |c| c.status(&language)).unwrap_or(SpellStatus { languages: Vec::new(), language: None })
}

#[cfg(windows)]
pub fn check(language: String, texts: Vec<String>) -> AppResult<Vec<Vec<Issue>>> {
    worker::run(move |c| c.check(&language, &texts)).flatten().map_or_else(unavailable, Ok)
}

#[cfg(windows)]
pub fn suggest(language: String, word: String) -> AppResult<Vec<String>> {
    worker::run(move |c| c.suggest(&language, &word)).flatten().map_or_else(unavailable, Ok)
}

#[cfg(not(windows))]
pub fn status(_language: String) -> SpellStatus {
    SpellStatus { languages: Vec::new(), language: None }
}

#[cfg(not(windows))]
pub fn check(_language: String, _texts: Vec<String>) -> AppResult<Vec<Vec<Issue>>> {
    unavailable()
}

#[cfg(not(windows))]
pub fn suggest(_language: String, _word: String) -> AppResult<Vec<String>> {
    unavailable()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chooses_a_language() {
        let available: Vec<String> = ["de-DE", "en-GB", "en-US", "fr-CA"].map(String::from).to_vec();
        let pick = |wanted, system| choose_language(wanted, system, &available);
        assert_eq!(pick("auto", "en-GB").as_deref(), Some("en-GB"));
        assert_eq!(pick("auto", "en-IN").as_deref(), Some("en-US"));
        assert_eq!(pick("auto", "fr-FR").as_deref(), Some("fr-CA"));
        assert_eq!(pick("auto", "ml-IN").as_deref(), Some("en-US"));
        assert_eq!(pick("auto", "").as_deref(), Some("en-US"));
        assert_eq!(pick("DE-de", "en-GB").as_deref(), Some("de-DE"));
        // A language the user picked is never silently swapped for English.
        assert_eq!(pick("ml-IN", "en-GB"), None);
        assert_eq!(choose_language("auto", "en-US", &[]), None);
    }

    /// Uses the real Windows checker; skipped where English isn't installed.
    #[cfg(windows)]
    #[test]
    fn checks_with_windows() {
        let lang = || "en-US".to_string();
        if status(lang()).language.as_deref() != Some("en-US") {
            eprintln!("skipped: en-US spell checking isn't installed");
            return;
        }
        // The emoji is two UTF-16 units, so "wrold" starts at 9.
        let found = check(lang(), vec!["😀 hello wrold".into(), "All fine here.".into(), "the the".into()]).unwrap();
        println!("issues: {found:?}");
        assert_eq!((found[0][0].start, found[0][0].length), (9, 5));
        assert!(found[1].is_empty());
        assert!(found[2].is_empty(), "repeated words aren't spelling mistakes");

        let suggestions = suggest(lang(), "wrold".into()).unwrap();
        println!("suggestions: {suggestions:?}");
        assert!(suggestions.iter().any(|s| s == "world"));

        let auto = check(lang(), vec!["teh recieve adn dont becuase Jotr xyzzq".into()]).unwrap();
        println!("auto-correct candidates: {auto:?}");
    }
}
