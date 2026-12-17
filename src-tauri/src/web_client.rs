//! The HTTP client of the widgets that read a public service (weather,
//! lyrics): one for the whole app, which says nothing about the user or the PC.

use std::sync::OnceLock;
use std::time::Duration;

use serde::de::DeserializeOwned;

const TIMEOUT: Duration = Duration::from_secs(12);

pub fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    let built = CLIENT.get_or_init(|| {
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            // Fails only if the updater installed the same one meanwhile.
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        reqwest::Client::builder().timeout(TIMEOUT).build().map_err(|error| error.to_string())
    });
    built.as_ref().map_err(Clone::clone)
}

/// Without the address: it holds the place, or the song.
fn described(error: reqwest::Error) -> String {
    error.without_url().to_string()
}

pub async fn read_json<T: DeserializeOwned>(request: reqwest::RequestBuilder) -> Result<T, String> {
    let answer = request.send().await.and_then(reqwest::Response::error_for_status).map_err(described)?;
    answer.json().await.map_err(described)
}

/// Same, for a service that answers 404 when it has nothing.
pub async fn find_json<T: DeserializeOwned>(request: reqwest::RequestBuilder) -> Result<Option<T>, String> {
    let answer = request.send().await.map_err(described)?;
    if answer.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    answer.error_for_status().map_err(described)?.json().await.map(Some).map_err(described)
}
