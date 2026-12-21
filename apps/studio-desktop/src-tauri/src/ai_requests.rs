//! Scope cancellation to one desktop AI invocation. IDs and signals never
//! enter the provider payload, settings, or project storage.
use crate::{ai::Prepared, ai_error::AiError};
use regex::Regex;
use std::collections::{BTreeMap, VecDeque};
use std::future::{poll_fn, Future};
use std::pin::pin;
use std::sync::{LazyLock, Mutex};
use std::task::Poll;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::{channel, Receiver, Sender};

const MAX_ACTIVE: usize = 32;
const MAX_EARLY: usize = 64;
const EARLY_WINDOW: Duration = Duration::from_secs(30);

#[derive(Default)]
pub struct Requests(Mutex<Registry>);

#[derive(Default)]
struct Registry {
    active: BTreeMap<String, Sender<()>>,
    early: VecDeque<(String, Instant)>,
}

struct Active<'a> {
    requests: &'a Requests,
    id: &'a str,
    cancelled: Receiver<()>,
}

impl Drop for Active<'_> {
    fn drop(&mut self) {
        if let Ok(mut registry) = self.requests.0.lock() {
            registry.active.remove(self.id);
        }
    }
}

fn validate(id: &str) -> Result<(), AiError> {
    // The webview creates a fresh crypto.randomUUID() for each invocation.
    static UUID: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
            .expect("static request ID pattern")
    });
    if id.len() != 36 || !UUID.is_match(id) {
        return Err("invalid".into());
    }
    Ok(())
}

impl Requests {
    pub fn cancel(&self, id: String) -> Result<(), AiError> {
        validate(&id)?;
        let mut registry = self.0.lock().map_err(|_| "settings")?;
        if let Some(sender) = registry.active.get(&id) {
            // A full channel already contains the same stop signal.
            let _ = sender.try_send(());
        } else {
            // IPC can dispatch Stop before polling the original async command.
            // Late and duplicate stops must not grow the registry indefinitely.
            registry.early.retain(|(other, _)| *other != id);
            if registry.early.len() == MAX_EARLY {
                registry.early.pop_front();
            }
            registry.early.push_back((id, Instant::now()));
        }
        Ok(())
    }

    fn register<'a>(&'a self, id: &'a str) -> Result<Active<'a>, AiError> {
        validate(id)?;
        let mut registry = self.0.lock().map_err(|_| "settings")?;
        registry.early.retain(|(_, at)| at.elapsed() < EARLY_WINDOW);
        if let Some(index) = registry.early.iter().position(|(other, _)| other == id) {
            registry.early.remove(index);
            return Err("cancelled".into());
        }
        if registry.active.len() >= MAX_ACTIVE || registry.active.contains_key(id) {
            return Err("invalid".into());
        }
        let (sender, cancelled) = channel(1);
        registry.active.insert(id.to_owned(), sender);
        Ok(Active {
            requests: self,
            id,
            cancelled,
        })
    }

    pub async fn run<T, F: Future<Output = Result<T, AiError>>>(
        &self,
        id: Option<String>,
        prepare: impl FnOnce() -> Result<Prepared, &'static str> + Send + 'static,
        send: impl FnOnce(Prepared) -> F,
    ) -> Result<T, AiError> {
        // Older callers omit the ID. Register before any keyring access.
        let mut active = id.as_deref().map(|id| self.register(id)).transpose()?;
        let mut worker = tokio::task::spawn_blocking(prepare);
        // A running system keyring prompt cannot be interrupted. Discard its
        // result on cancellation so it can never start an HTTP request.
        let prepared = until_cancelled(&mut active, &mut worker)
            .await
            .inspect_err(|_| worker.abort())?
            .map_err(|_| "settings")??;
        until_cancelled(&mut active, send(prepared)).await?
    }
}

// Poll cancellation first, including before the first send. Returning drops
// the entire HTTP future whether it is waiting for headers or a body chunk.
async fn until_cancelled<T>(
    active: &mut Option<Active<'_>>,
    work: impl Future<Output = T>,
) -> Result<T, AiError> {
    let Some(active) = active else {
        return Ok(work.await);
    };
    let mut work = pin!(work);
    poll_fn(|cx| {
        if active.cancelled.poll_recv(cx).is_ready() {
            Poll::Ready(Err("cancelled".into()))
        } else {
            work.as_mut().poll(cx).map(Ok)
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::{self, Provider};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    const FIRST: &str = "01234567-89ab-4cde-8fed-012345678901";
    const SECOND: &str = "01234567-89ab-4cde-bfed-012345678902";
    const TIMEOUT: Duration = Duration::from_secs(8);

    fn run_test(test: impl Future<Output = ()>) {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async { tokio::time::timeout(TIMEOUT, test).await.unwrap() });
    }

    #[test]
    fn stop_is_bounded_and_scoped_to_one_valid_invocation() {
        let requests = Requests::default();
        for bad in [
            "",
            " ",
            "not-an-id",
            &FIRST.replace("-4", "-5"),
            &FIRST.repeat(300),
        ] {
            assert_eq!(requests.cancel(bad.into()), Err("invalid".into()));
            assert!(requests.register(bad).is_err());
        }
        let mut first = requests.register(FIRST).unwrap();
        let mut second = requests.register(SECOND).unwrap();
        assert!(requests.register(FIRST).is_err());
        requests.cancel(FIRST.into()).unwrap();
        requests.cancel(FIRST.into()).unwrap();
        assert!(first.cancelled.try_recv().is_ok());
        assert!(second.cancelled.try_recv().is_err());
        drop((first, second));
        assert!(requests.0.lock().unwrap().active.is_empty());
        for i in 0..MAX_EARLY * 2 {
            requests
                .cancel(format!("00000000-0000-4000-8000-{i:012x}"))
                .unwrap();
        }
        assert_eq!(requests.0.lock().unwrap().early.len(), MAX_EARLY);
    }

    #[test]
    fn early_stop_skips_preparation_and_legacy_calls_still_work() {
        run_test(async {
            let requests = Requests::default();
            requests.cancel(FIRST.into()).unwrap();
            let result = requests
                .run(
                    Some(FIRST.into()),
                    || panic!("unexpected preparation"),
                    ai::send,
                )
                .await;
            assert_eq!(result, Err("cancelled".into()));
            assert!(requests.0.lock().unwrap().early.is_empty());
            for id in [None, Some(SECOND.into())] {
                assert_eq!(
                    requests.run(id, || Err("disabled"), ai::send).await,
                    Err("disabled".into())
                );
            }
            assert!(requests.0.lock().unwrap().active.is_empty());
        });
    }

    #[test]
    fn stop_during_preparation_does_not_wait_for_the_blocking_worker_or_send() {
        run_test(async {
            let requests = Arc::new(Requests::default());
            let owner = requests.clone();
            let (started, ready) = tokio::sync::oneshot::channel();
            let (release, wait) = std::sync::mpsc::channel();
            let operation = tokio::spawn(async move {
                owner
                    .run(
                        Some(FIRST.into()),
                        move || {
                            started.send(()).unwrap();
                            wait.recv_timeout(TIMEOUT).unwrap();
                            Err("settings")
                        },
                        ai::send,
                    )
                    .await
            });
            ready.await.unwrap();
            requests.cancel(FIRST.into()).unwrap();
            assert_eq!(operation.await.unwrap(), Err("cancelled".into()));
            assert!(requests.0.lock().unwrap().active.is_empty());
            release.send(()).unwrap();
        });
    }

    #[derive(Clone, Copy)]
    enum Call {
        Chat,
        Probe,
        Models,
    }

    fn local_request(call: Call, origin: String) -> Result<Prepared, &'static str> {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        match call {
            Call::Models => ai::prepare_models(path, Provider::Ollama, origin, None),
            Call::Probe => ai::prepare_test(
                path,
                Provider::Ollama,
                origin,
                "example".into(),
                None,
                false,
            ),
            Call::Chat => {
                let profile = json!({"provider":"ollama","model":"example","origin":origin});
                let change = json!({"action":"activate","profile":profile});
                ai::settings(path, Some(serde_json::from_value(change).unwrap()))?;
                let request =
                    json!({"profile":profile,"format":"mmd","prompt":"Example","history":[]});
                ai::prepare(path, serde_json::from_value(request).unwrap())
            }
        }
    }

    #[test]
    fn stop_after_preparation_prevents_the_first_http_poll() {
        run_test(async {
            let requests = Requests::default();
            let result: Result<(), AiError> = requests
                .run(
                    Some(FIRST.into()),
                    || local_request(Call::Models, "http://127.0.0.1:11434".into()),
                    |_| {
                        requests.cancel(FIRST.into()).unwrap();
                        async { panic!("unexpected send") }
                    },
                )
                .await;
            assert_eq!(result, Err("cancelled".into()));
            assert!(requests.0.lock().unwrap().active.is_empty());
        });
    }

    #[test]
    fn stop_closes_http_before_headers_and_during_an_incomplete_body() {
        run_test(async {
            for call in [Call::Chat, Call::Probe, Call::Models] {
                let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
                let origin = format!("http://{}", server.local_addr().unwrap());
                let requests = Arc::new(Requests::default());
                let owner = requests.clone();
                let lookup = matches!(call, Call::Models);
                let operation = tokio::spawn(async move {
                    owner
                        .run(
                            Some(FIRST.into()),
                            move || local_request(call, origin),
                            |prepared| async move {
                                if lookup {
                                    ai::models(prepared, false).await.map(|_| ())
                                } else {
                                    ai::send(prepared).await.map(|_| ())
                                }
                            },
                        )
                        .await
                });
                let (mut socket, _) = server.accept().await.unwrap();
                let mut input = Vec::new();
                let header_end = loop {
                    assert!(socket.read_buf(&mut input).await.unwrap() > 0);
                    if let Some(end) = input.windows(4).position(|s| s == b"\r\n\r\n") {
                        break end + 4;
                    }
                };
                let headers = std::str::from_utf8(&input[..header_end])
                    .unwrap()
                    .to_ascii_lowercase();
                let length: usize = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .unwrap_or("0")
                    .parse()
                    .unwrap();
                while input.len() < header_end + length {
                    assert!(socket.read_buf(&mut input).await.unwrap() > 0);
                }
                assert!(!std::str::from_utf8(&input).unwrap().contains(FIRST));
                if lookup {
                    assert!(headers.starts_with("get /api/tags "));
                    socket
                        .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\n{\"models\":[")
                        .await
                        .unwrap();
                    // Allow the client to consume the first bytes without ever
                    // completing the response or closing the server socket.
                    tokio::time::sleep(Duration::from_millis(50)).await;
                } else {
                    assert!(headers.starts_with("post /api/chat "));
                }
                requests.cancel(FIRST.into()).unwrap();
                assert_eq!(operation.await.unwrap(), Err("cancelled".into()));
                assert!(requests.0.lock().unwrap().active.is_empty());
                // Keep the runtime and server alive. Only the client can end this read.
                let mut rest = Vec::new();
                let closed = socket.read_to_end(&mut rest).await;
                assert!(
                    closed.is_ok()
                        || closed.unwrap_err().kind() == std::io::ErrorKind::ConnectionReset
                );
            }
        });
    }
}
