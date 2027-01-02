// A loopback-only trial. Public traffic still uses the server's guarded reader.
use spider::website::Website;
use std::time::Duration;

#[tokio::main]
async fn main() {
    let port: u16 = std::env::args()
        .nth(1)
        .expect("fixture port")
        .parse()
        .unwrap();
    let url = format!("http://127.0.0.1:{port}/");
    let mut site = Website::new(&url)
        .with_depth(2)
        .with_limit(5)
        .with_concurrency_limit(Some(2))
        .with_respect_robots_txt(true)
        .with_request_timeout(Some(Duration::from_secs(4)))
        .build()
        .unwrap();
    site.scrape().await;
    let pages: Vec<_> = site
        .get_pages()
        .into_iter()
        .flatten()
        .filter(|page| page.get_url().starts_with(&url))
        .map(|page| (page.get_url(), page.get_html()))
        .collect();
    println!("{}", serde_json::to_string(&pages).unwrap());
}
