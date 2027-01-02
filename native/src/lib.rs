use dom_smoothie::Readability;
#[cfg(not(target_arch = "wasm32"))]
use napi_derive::napi;

#[cfg_attr(not(target_arch = "wasm32"), napi)]
pub fn article(html: String) -> String {
    if html.len() > 4_194_304 {
        return String::new();
    }
    let Ok(mut reader) = Readability::new(html, None, None) else {
        return String::new();
    };
    reader
        .parse()
        .map(|a| a.text_content.to_string())
        .unwrap_or_default()
}

// The transport resolves and validates URLs. This function receives only bounded
// public result metadata and returns indices into the caller's original array.
#[cfg_attr(not(target_arch = "wasm32"), napi)]
pub fn rank(query: String, rows: String) -> Vec<u32> {
    use std::collections::HashSet;
    let Ok(records) = serde_json::from_str::<Vec<[String; 3]>>(&rows) else {
        return vec![];
    };
    let normalized = query.to_lowercase();
    let terms: HashSet<&str> = normalized
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| s.len() > 1)
        .collect();
    let mut scored: Vec<_> = records
        .iter()
        .enumerate()
        .map(|(i, [url, title, body])| {
            let score = |s: &str| {
                s.to_lowercase()
                    .split(|c: char| !c.is_alphanumeric())
                    .filter(|w| terms.contains(w))
                    .collect::<HashSet<_>>()
                    .len()
            };
            let exact =
                !normalized.trim().is_empty() && title.to_lowercase().contains(normalized.trim());
            let path = url
                .split(['?', '#'])
                .next()
                .unwrap_or_default()
                .split('/')
                .skip(3)
                .collect::<Vec<_>>()
                .join(" ");
            (
                i,
                6 * score(title) + 2 * score(body) + score(&path) + 3 * usize::from(exact),
            )
        })
        .collect();
    scored.sort_by_key(|&(_, score)| std::cmp::Reverse(score));
    let mut seen = HashSet::new();
    scored
        .into_iter()
        .filter_map(|(i, _)| seen.insert(&records[i][0]).then_some(i as u32))
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn boosts_phrases_and_path_terms_but_ignores_url_parameters() {
        assert_eq!(rank("wind solar".into(),r#"[["https://a.net/t?wind=solar","solar wind",""],["https://b.net/solar","solar wind",""],["https://c.net/t","wind solar",""]]"#.into()),vec![2,1,0]);
    }
    #[test]
    fn ranks_and_deduplicates() {
        assert_eq!(
            rank(
                "solar wind".into(),
                r#"[["a","wind",""],["b","solar wind",""],["b","solar",""]]"#.into()
            ),
            vec![1, 0]
        );
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::cell::RefCell;
    thread_local! {static BUFFER:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};}
    #[no_mangle]
    pub extern "C" fn reserve(n: usize) -> *mut u8 {
        BUFFER.with_borrow_mut(|b| {
            b.resize(n.min(4194304), 0);
            b.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn extract() -> usize {
        BUFFER.with_borrow_mut(|b| {
            *b = super::article(String::from_utf8_lossy(b).into_owned()).into_bytes();
            b.len()
        })
    }
    #[no_mangle]
    pub extern "C" fn result() -> *const u8 {
        BUFFER.with_borrow(|b| b.as_ptr())
    }
}
